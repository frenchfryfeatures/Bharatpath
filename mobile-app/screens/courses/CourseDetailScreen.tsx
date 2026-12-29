import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  CheckCircle,
  PlayCircle,
  Lock,
  Clock,
  BookOpen,
  WarningCircle,
  Play,
  ArrowRight,
  Check,
} from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import { AppAlert } from '@/components/feedback/AppAlert';
import { AssessmentCard } from '@/components/courses/AssessmentCard';
import { AssessmentModal } from '@/screens/courses/AssessmentModal';
import { AssessmentSummary, CourseDetail, CourseLesson } from '@/types/course';
import {
  checkoutCourse,
  coursesErrorMessage,
  formatPriceINR,
  formatTimerSeconds,
  getCourseDetail,
  isSubscriptionRequiredError,
  recordLessonProgress,
} from '@/services/api/courses';
import { PaymentSheet } from '@/screens/subscription/PaymentSheet';
import { CheckoutResponse } from '@/services/api/subscription';

/**
 * BP-06 / BP-07 (2026-12-02): one player page for both kinds of lesson.
 *
 * * An UPLOAD lesson is our own file behind a presigned link; it used to be
 *   handed to the YouTube embed, which could not read it, and the screen fell
 *   back to an unrelated public video. It now plays in a <video> element.
 * * A lesson whose media cannot be read shows an error with Retry -- never a
 *   stand-in video.
 * * Both players post the real playback position, so progress reported to
 *   the server is where the candidate actually is, not the lesson's length.
 */
function extractYouTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(/(?:embed\/|v=|youtu\.be\/|\/v\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}

const PLAYER_STYLE = `
  * { margin: 0; padding: 0; box-sizing: border-box; background-color: #000000; }
  html, body { width: 100%; height: 100%; overflow: hidden; background-color: #000000; }
  #player, iframe, video { width: 100%; height: 100%; border: 0; display: block; }
`;

// Posts {type:'position', t} every few seconds while playing and on pause/end,
// {type:'error'} when the media cannot be played.
const POST_JS = `
  function post(msg) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }
`;

function buildYouTubePlayerHtml(videoId: string, startSeconds: number): string {
  return `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<style>${PLAYER_STYLE}</style>
</head><body>
<div id="player"></div>
<script>
  ${POST_JS}
  var player, timer;
  function report() {
    try { post({ type: 'position', t: player.getCurrentTime() }); } catch (e) {}
  }
  function onYouTubeIframeAPIReady() {
    player = new YT.Player('player', {
      host: 'https://www.youtube-nocookie.com',
      videoId: '${videoId}',
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, modestbranding: 1, fs: 1, start: ${Math.floor(startSeconds)} },
      events: {
        onReady: function () { post({ type: 'ready' }); },
        onError: function () { post({ type: 'error' }); },
        onStateChange: function (e) {
          clearInterval(timer);
          if (e.data === 1) timer = setInterval(report, 5000);
          else report();
        }
      }
    });
  }
  var tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  tag.onerror = function () { post({ type: 'error' }); };
  document.head.appendChild(tag);
</script>
</body></html>`;
}

function buildUploadPlayerHtml(url: string, startSeconds: number): string {
  return `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<style>${PLAYER_STYLE}</style>
</head><body>
<video id="v" controls autoplay playsinline preload="metadata" controlsList="nodownload"></video>
<script>
  ${POST_JS}
  var v = document.getElementById('v');
  var last = 0;
  v.addEventListener('loadedmetadata', function () {
    if (${Math.floor(startSeconds)} > 0 && ${Math.floor(startSeconds)} < v.duration) v.currentTime = ${Math.floor(startSeconds)};
    post({ type: 'ready' });
  });
  v.addEventListener('timeupdate', function () {
    var now = Date.now();
    if (now - last >= 5000) { last = now; post({ type: 'position', t: v.currentTime }); }
  });
  v.addEventListener('pause', function () { post({ type: 'position', t: v.currentTime }); });
  v.addEventListener('ended', function () { post({ type: 'position', t: v.duration }); });
  v.addEventListener('error', function () { post({ type: 'error' }); });
  v.src = ${JSON.stringify("__URL__")};
</script>
</body></html>`.replace('"__URL__"', JSON.stringify(url));
}

/** The player page for a lesson, or null when its media cannot be played. */
function playerHtmlFor(lesson: CourseLesson): { html: string; baseUrl: string } | null {
  const start = lesson.completed ? 0 : lesson.position_seconds || 0;
  if (lesson.media_kind === 'UPLOAD') {
    if (!lesson.media_url || !/^https:\/\//.test(lesson.media_url)) return null;
    return { html: buildUploadPlayerHtml(lesson.media_url, start), baseUrl: 'https://bharatpath.app' };
  }
  const id = extractYouTubeId(lesson.media_url);
  if (!id) return null;
  return { html: buildYouTubePlayerHtml(id, start), baseUrl: 'https://www.youtube-nocookie.com' };
}

/** Pauses either player: a lesson does not talk over the questions of an assessment. */
const PAUSE_PLAYER_JS = `
  try { if (window.player && window.player.pauseVideo) window.player.pauseVideo(); } catch (e) {}
  try { var video = document.getElementById('v'); if (video) video.pause(); } catch (e) {}
  true;
`;

/** How often a playing lesson's position is saved to the server. */
const PROGRESS_REPORT_MS = 15_000;

interface Props {
  courseId: string;
  onBack?: () => void;
}

export function CourseDetailScreen({ courseId, onBack }: Props) {
  const router = useRouter();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [membershipNeeded, setMembershipNeeded] = useState(false);

  // Video playback state
  const [activeLesson, setActiveLesson] = useState<CourseLesson | null>(null);
  const [markingComplete, setMarkingComplete] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [playerAttempt, setPlayerAttempt] = useState(0);
  // The furthest point the player actually reported, per lesson (BP-07).
  const furthestRef = useRef(new Map<string, number>());
  const lastReportRef = useRef(new Map<string, number>());

  // The assessment being taken, over the course and its paused video.
  const [assessing, setAssessing] = useState<AssessmentSummary | null>(null);
  const insets = useSafeAreaInsets();
  const playerRef = useRef<WebView>(null);

  // Payment checkout state
  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null);
  const [purchasing, setPurchasing] = useState(false);

  const load = useCallback(async () => {
    if (!courseId) return;
    setError(null);
    try {
      const data = await getCourseDetail(courseId);
      setCourse(data);
    } catch (caught) {
      setMembershipNeeded(isSubscriptionRequiredError(caught));
      setError(coursesErrorMessage(caught, 'Could not load course details.'));
    } finally {
      setLoading(false);
    }
  }, [courseId]);
  // Pull-to-refresh, and a quiet refetch on every return (2026-11-23).
  const { refreshing: pulling, onRefresh: pullToRefresh } = useScreenRefresh(load);

  useEffect(() => {
    load();
  }, [load]);

  // Find flattened list of all lessons
  const allLessons = useMemo(() => course?.modules.flatMap((m) => m.lessons) ?? [], [course]);

  // Auto-select first lesson when course is unlocked and none is active
  useEffect(() => {
    if (course && !course.locked && !activeLesson && allLessons.length > 0) {
      // Pick first incomplete lesson, or just the first lesson
      const firstIncomplete = allLessons.find((l) => !l.completed) || allLessons[0];
      setActiveLesson(firstIncomplete);
    }
  }, [course, activeLesson, allLessons]);

  // Opening a lesson starts the server's "watched" clock (10 seconds must
  // pass after this first report). Without it the clock started
  // at the first Complete press, which therefore could never count.
  const openedLessons = useRef(new Set<string>());
  useEffect(() => {
    if (!course || course.locked || !activeLesson || activeLesson.completed) return;
    if (openedLessons.current.has(activeLesson.id)) return;
    openedLessons.current.add(activeLesson.id);
    recordLessonProgress(course.id, activeLesson.id, activeLesson.position_seconds || 0).catch(() => {
      openedLessons.current.delete(activeLesson.id);
    });
  }, [course, activeLesson]);

  const goBack = () => {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace('/home');
  };
  const seePlans = () => router.push('/subscription');

  const getNextLesson = (currentId: string): CourseLesson | null => {
    const idx = allLessons.findIndex((l) => l.id === currentId);
    if (idx >= 0 && idx < allLessons.length - 1) {
      return allLessons[idx + 1];
    }
    return null;
  };

  const handleLessonPress = (lesson: CourseLesson) => {
    if (course?.locked) {
      handleCheckout();
      return;
    }
    setActiveLesson(lesson);
    setVideoError(false);
  };

  const handleNextLesson = () => {
    if (!activeLesson) return;
    const next = getNextLesson(activeLesson.id);
    if (next) {
      setActiveLesson(next);
    setVideoError(false);
    }
  };

  // One lesson at a time, whatever the taps: a ref, not state, so two quick
  // presses inside one render cannot both send (2026-11-23).
  const completingRef = useRef<string | null>(null);
  const handleMarkComplete = async () => {
    if (!course || !activeLesson || completingRef.current) return;
    const lesson = activeLesson;
    completingRef.current = lesson.id;
    setMarkingComplete(true);
    try {
      // The real position the player reached, never the lesson's length:
      // the server keeps it, to show how far they got (BP-07).
      const reached = furthestRef.current.get(lesson.id) ?? lesson.position_seconds ?? 0;
      const result = await recordLessonProgress(course.id, lesson.id, reached);
      // The server decides "watched" (long enough since it was opened)
      // because finishing a course is kept on their record.
      // Move on only when it agreed; before, the screen skipped ahead as if
      // every press counted and nothing was recorded.
      const fresh = await getCourseDetail(course.id);
      setCourse(fresh);
      const refreshed = fresh.modules.flatMap((m) => m.lessons);
      const current = refreshed.find((l) => l.id === lesson.id) ?? lesson;
      if (!result.completed) {
        setActiveLesson(current);
        AppAlert.alert(
          'Keep watching',
          'You can complete a lesson 10 seconds after opening it. Try again in a moment.',
        );
        return;
      }
      if (result.course_completed) {
        AppAlert.alert('Course complete', 'You have finished everything in this course.');
      }
      const index = refreshed.findIndex((l) => l.id === lesson.id);
      const next = refreshed.slice(index + 1).find((l) => !l.completed) ?? null;
      setActiveLesson(next ?? current);
    setVideoError(false);
    } catch (err) {
      console.warn('[Courses] Failed to record lesson progress:', err);
      AppAlert.alert(
        'Could not save progress',
        coursesErrorMessage(err, 'Check your connection and try again.'),
        isSubscriptionRequiredError(err)
          ? [{ text: 'See membership plans', onPress: seePlans }, { text: 'Not now', style: 'cancel' }]
          : undefined,
      );
    } finally {
      completingRef.current = null;
      setMarkingComplete(false);
    }
  };

  const handleCheckout = async () => {
    if (!course) return;
    setPurchasing(true);
    setError(null);
    try {
      const result = await checkoutCourse(course.id);
      setCheckout({
        payment_id: result.payment_id,
        status: result.status,
        amount_minor: result.amount_minor,
        list_amount_minor: result.list_amount_minor,
        currency: result.currency,
        redirect_url: result.redirect_url,
      });
    } catch (caught) {
      setMembershipNeeded(isSubscriptionRequiredError(caught));
      setError(coursesErrorMessage(caught, 'Could not start payment.'));
    } finally {
      setPurchasing(false);
    }
  };

  // Paid or not: the bank may have answered just before they closed the window.
  const closePayment = () => {
    setCheckout(null);
    load();
  };

  const handlePlayerMessage = (raw: string) => {
    if (!course || !activeLesson) return;
    let msg: { type?: string; t?: number };
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'error') {
      setVideoError(true);
      return;
    }
    if (msg.type !== 'position' || typeof msg.t !== 'number' || !Number.isFinite(msg.t)) return;
    const lessonId = activeLesson.id;
    const seconds = Math.max(0, Math.floor(msg.t));
    const before = furthestRef.current.get(lessonId) ?? activeLesson.position_seconds ?? 0;
    if (seconds > before) furthestRef.current.set(lessonId, seconds);
    const now = Date.now();
    if (now - (lastReportRef.current.get(lessonId) ?? 0) < PROGRESS_REPORT_MS) return;
    lastReportRef.current.set(lessonId, now);
    recordLessonProgress(course.id, lessonId, seconds).catch(() => {
      // Best effort: the next report or the Complete press carries it.
    });
  };

  const retryPlayer = async () => {
    setVideoError(false);
    // An upload's link is presigned and may have expired: fetch fresh ones.
    try {
      const fresh = await getCourseDetail(courseId);
      setCourse(fresh);
      const lesson = fresh.modules.flatMap((m) => m.lessons).find((l) => l.id === activeLesson?.id);
      if (lesson) setActiveLesson(lesson);
    } catch {
      // keep the old link; the retry below may still work
    }
    setPlayerAttempt((n) => n + 1);
  };

  const startAssessment = (assessment: AssessmentSummary) => {
    playerRef.current?.injectJavaScript(PAUSE_PLAYER_JS);
    setAssessing(assessment);
  };
  const renderAssessment = (assessment: AssessmentSummary) => (
    <AssessmentCard key={assessment.id} assessment={assessment} onStart={startAssessment} onChanged={load} />
  );
  const assessmentsOwed = course ? course.assessments_total - course.assessments_passed : 0;

  const nextLesson = activeLesson ? getNextLesson(activeLesson.id) : null;
  const activePlayer = activeLesson && !course?.locked ? playerHtmlFor(activeLesson) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Top Header */}
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.backBtn} onPress={goBack}>
          <ArrowLeft size={18} color={Colors.navy} weight="bold" />
        </Pressable>
        <View style={styles.headerTextCol}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {course?.title || 'Skill course'}
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {course ? `${course.lessons_total} ${course.lessons_total === 1 ? 'Lesson' : 'Lessons'} • Self-paced videos` : 'BharatPath Learning'}
          </Text>
        </View>
      </View>

      {/* Pinned 16:9 Inline Video Player Platform Frame */}
      <View style={styles.playerContainer}>
        {course?.locked ? (
          <View style={styles.lockedPlayerOverlay}>
            <View style={styles.lockedBadge}>
              <Lock size={18} color="#F4D685" weight="fill" />
              <Text style={styles.lockedBadgeText}>COURSE LOCKED</Text>
            </View>
            <Text style={styles.lockedHeadline}>Unlock to Stream All Lessons</Text>
            <Text style={styles.lockedSub}>
              Buy it once and watch every lesson while your BharatPath plan is
              active. A course does not change your Bharatpath Score.
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.playerUnlockBtn,
                pressed && styles.btnPressed,
                purchasing && styles.btnDisabled,
              ]}
              onPress={handleCheckout}
              disabled={purchasing}
            >
              {purchasing ? (
                <ActivityIndicator color="#0A1931" />
              ) : (
                <Text style={styles.playerUnlockBtnText}>
                  Unlock for {formatPriceINR(course.price_minor)}
                </Text>
              )}
            </Pressable>
          </View>
        ) : activeLesson && (videoError || !activePlayer) ? (
          <View style={styles.idlePlayer} accessibilityRole="alert">
            <WarningCircle size={36} color="#F4D685" weight="fill" />
            <Text style={styles.idleText}>This lesson&apos;s video could not be loaded.</Text>
            <Pressable
              style={({ pressed }) => [styles.playerUnlockBtn, pressed && styles.btnPressed]}
              onPress={() => void retryPlayer()}
              accessibilityRole="button"
            >
              <Text style={styles.playerUnlockBtnText}>Retry</Text>
            </Pressable>
          </View>
        ) : activeLesson && activePlayer ? (
          <View style={styles.videoWrapper}>
            <WebView
              ref={playerRef}
              key={`${activeLesson.id}:${playerAttempt}`}
              source={activePlayer}
              style={styles.webview}
              allowsInlineMediaPlayback={true}
              mediaPlaybackRequiresUserAction={false}
              allowsFullscreenVideo={true}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              originWhitelist={['*']}
              startInLoadingState={true}
              onMessage={(event) => handlePlayerMessage(event.nativeEvent.data)}
              onError={() => setVideoError(true)}
              renderLoading={() => (
                <View style={styles.videoLoader}>
                  <ActivityIndicator size="large" color="#F4D685" />
                  <Text style={styles.videoLoaderText}>Loading video…</Text>
                </View>
              )}
            />
          </View>
        ) : (
          <View style={styles.idlePlayer}>
            <Play size={44} color="#F4D685" weight="fill" />
            <Text style={styles.idleText}>Select a lesson to begin</Text>
          </View>
        )}
      </View>

      {/* Active Video Status & Controls Bar */}
      {activeLesson && !course?.locked && (
        <View style={styles.activeLessonBar}>
          <View style={styles.activeLessonInfo}>
            <View style={styles.nowPlayingPill}>
              <View style={styles.pulsingDot} />
              <Text style={styles.nowPlayingPillText}>NOW PLAYING</Text>
            </View>
            <Text style={styles.activeLessonTitle} numberOfLines={1}>
              {activeLesson.title}
            </Text>
          </View>

          <View style={styles.activeLessonActions}>
            {!activeLesson.completed ? (
              <Pressable
                style={({ pressed }) => [
                  styles.markCompleteBtn,
                  pressed && styles.btnPressed,
                  markingComplete && styles.btnDisabled,
                ]}
                onPress={handleMarkComplete}
                disabled={markingComplete}
              >
                {markingComplete ? (
                  <ActivityIndicator size="small" color="#5F4DB2" />
                ) : (
                  <>
                    <Check size={13} color="#5F4DB2" weight="bold" />
                    <Text style={styles.markCompleteText}>Complete</Text>
                  </>
                )}
              </Pressable>
            ) : (
              <View style={styles.completedTag}>
                <CheckCircle size={14} color="#1F7A4D" weight="fill" />
                <Text style={styles.completedTagText}>Done</Text>
              </View>
            )}

            {nextLesson && (
              <Pressable
                style={({ pressed }) => [
                  styles.nextLessonBtn,
                  pressed && styles.btnPressed,
                ]}
                onPress={handleNextLesson}
              >
                <Text style={styles.nextLessonBtnText}>Next</Text>
                <ArrowRight size={13} color="#FFFFFF" weight="bold" />
              </Pressable>
            )}
          </View>
        </View>
      )}

      {/* Scrollable Course Details & Syllabus */}
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={pullToRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {loading && !course ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={Colors.brandAccent} />
            <Text style={styles.loadingText}>Loading course syllabus…</Text>
          </View>
        ) : error && !course ? (
          <View style={styles.errorContainer}>
            <WarningCircle size={28} color={Colors.red.fg} weight="fill" />
            <Text style={styles.errorTitle}>{error}</Text>
            <Pressable style={styles.retryBtn} onPress={membershipNeeded ? seePlans : load} accessibilityRole="button">
              <Text style={styles.retryBtnText}>{membershipNeeded ? 'See membership plans' : 'Try Again'}</Text>
            </Pressable>
          </View>
        ) : course ? (
          <>
            {error ? (
              <View style={styles.inlineError} accessibilityRole="alert">
                <WarningCircle size={16} color={Colors.red.fg} weight="fill" />
                <Text style={styles.inlineErrorText}>{error}</Text>
                {membershipNeeded ? (
                  <Text accessibilityRole="button" onPress={seePlans} style={styles.inlineErrorLink}>See membership plans</Text>
                ) : null}
              </View>
            ) : null}
            {/* Course Summary & Progress Card */}
            <View style={styles.summaryCard}>
              <View style={styles.titleRow}>
                <Text style={styles.courseTitle}>{course.title}</Text>
                {course.completed ? (
                  <View style={styles.completedPill}>
                    <CheckCircle size={13} color={Colors.green.fg} weight="fill" />
                    <Text style={styles.completedPillText}>COMPLETED</Text>
                  </View>
                ) : !course.locked && (course.percent_complete > 0 || course.lessons_completed > 0 || allLessons.some((l) => l.position_seconds > 0)) ? (
                  <View style={styles.inProgressPill}>
                    <Text style={styles.inProgressPillText}>IN PROGRESS</Text>
                  </View>
                ) : !course.locked ? (
                  <View style={styles.notStartedPill}>
                    <Text style={styles.notStartedPillText}>NOT STARTED</Text>
                  </View>
                ) : null}
              </View>

              {/* Course Meta Info */}
              <View style={styles.metaRow}>
                <View style={styles.metaItem}>
                  <BookOpen size={14} color="#64748B" />
                  <Text style={styles.metaText}>
                    {course.lessons_total} {course.lessons_total === 1 ? 'Lesson' : 'Lessons'}
                  </Text>
                </View>
                <View style={styles.metaDot} />
                <View style={styles.metaItem}>
                  <Clock size={14} color="#64748B" />
                  <Text style={styles.metaText}>Self-Paced Learning</Text>
                </View>
              </View>

              {/* Progress Bar */}
              <View style={styles.progressContainer}>
                <View style={styles.progressHeader}>
                  <Text style={styles.progressLabel}>
                    {course.percent_complete}% Completed
                  </Text>
                  <Text style={styles.progressCount}>
                    {course.lessons_completed} of {course.lessons_total} watched
                    {course.assessments_total ? ` • ${course.assessments_passed} of ${course.assessments_total} ${course.assessments_total === 1 ? 'assessment' : 'assessments'} passed` : ''}
                  </Text>
                </View>
                <View style={styles.progressBarTrack}>
                  <View
                    style={[
                      styles.progressBarFill,
                      { width: `${course.percent_complete}%` },
                    ]}
                  />
                </View>
                {!course.locked && !course.completed && assessmentsOwed > 0 && course.lessons_completed === course.lessons_total ? (
                  <Text style={styles.owedText}>
                    Every lesson is watched. Pass the {assessmentsOwed === 1 ? 'last required assessment' : `${assessmentsOwed} required assessments left`} to complete the course.
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Syllabus Section */}
            <View style={styles.syllabusSection}>
              <Text style={styles.sectionHeading}>COURSE SYLLABUS</Text>

              {course.modules.map((module, mIdx) => (
                <View key={module.id} style={styles.moduleCard}>
                  <Text style={styles.moduleTitle}>
                    {module.title || `Module ${mIdx + 1}`}
                  </Text>

                  {module.lessons.map((lesson) => {
                    const isLessonLocked = course.locked;
                    const isCurrentPlaying = activeLesson?.id === lesson.id && !isLessonLocked;

                    return (
                      <React.Fragment key={lesson.id}>
                      <Pressable
                        style={({ pressed }) => [
                          styles.lessonRow,
                          isCurrentPlaying && styles.lessonRowActive,
                          pressed && styles.rowPressed,
                        ]}
                        onPress={() => handleLessonPress(lesson)}
                      >
                        <View style={styles.lessonIconContainer}>
                          {lesson.completed ? (
                            <CheckCircle size={22} color={Colors.green.fg} weight="fill" />
                          ) : isLessonLocked ? (
                            <Lock size={18} color={Colors.text.muted} weight="bold" />
                          ) : isCurrentPlaying ? (
                            <PlayCircle size={22} color="#5F4DB2" weight="fill" />
                          ) : (
                            <PlayCircle size={22} color={Colors.brandAccent} weight="regular" />
                          )}
                        </View>

                        <View style={styles.lessonContent}>
                          <View style={styles.lessonTitleRow}>
                            <Text
                              style={[
                                styles.lessonTitle,
                                isCurrentPlaying && styles.activeLessonText,
                                lesson.completed && styles.completedLessonTitle,
                              ]}
                              numberOfLines={2}
                            >
                              {lesson.title}
                            </Text>
                            {isCurrentPlaying && (
                              <View style={styles.playingBadge}>
                                <Text style={styles.playingBadgeText}>PLAYING</Text>
                              </View>
                            )}
                          </View>

                          {lesson.description && (
                            <Text style={styles.lessonDescText} numberOfLines={2}>
                              {lesson.description}
                            </Text>
                          )}

                          <View style={styles.lessonMetaRow}>
                            <Text style={styles.durationText}>
                              {formatTimerSeconds(lesson.duration_seconds)}
                            </Text>
                            {lesson.completed && (
                              <Text style={styles.completedSubText}>• Finished</Text>
                            )}
                          </View>
                        </View>
                      </Pressable>
                      {module.assessments.filter((a) => a.lesson_id === lesson.id).map(renderAssessment)}
                      </React.Fragment>
                    );
                  })}
                  {module.assessments
                    .filter((a) => !module.lessons.some((lesson) => lesson.id === a.lesson_id))
                    .map(renderAssessment)}
                </View>
              ))}

              {course.course_assessments.length ? (
                <View style={styles.moduleCard}>
                  <Text style={styles.moduleTitle}>Course assessment</Text>
                  {course.course_assessments.map(renderAssessment)}
                </View>
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>

      {/* Sticky Bottom Purchase Bar if Course is Locked */}
      {course?.locked && (
        <View style={[styles.bottomBar, { paddingBottom: Math.max(24, insets.bottom + 8) }]}>
          <View style={styles.bottomPriceCol}>
            <Text style={styles.bottomPriceLabel}>One-time price</Text>
            <Text style={styles.bottomPriceValue}>
              {formatPriceINR(course.price_minor)}
            </Text>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.unlockBtn,
              pressed && styles.btnPressed,
              purchasing && styles.btnDisabled,
            ]}
            onPress={handleCheckout}
            disabled={purchasing}
          >
            {purchasing ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.unlockBtnText}>
                Unlock Course ({formatPriceINR(course.price_minor)})
              </Text>
            )}
          </Pressable>
        </View>
      )}

      <AssessmentModal
        courseId={courseId}
        assessment={assessing}
        onChanged={load}
        onClose={() => setAssessing(null)}
      />

      {/* Payment Sheet */}
      {checkout && course && (
        <PaymentSheet
          checkout={checkout}
          planLabel={`Course: ${course.title}`}
          kind="course"
          onPaid={closePayment}
          onClose={closePayment}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  inlineError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    marginBottom: 12,
    borderRadius: 12,
    backgroundColor: Colors.red.bg,
  },
  inlineErrorText: { flex: 1, color: Colors.red.fg, fontSize: 13 },
  inlineErrorLink: { paddingVertical: 6, fontFamily: 'GeneralSans-Semibold', fontSize: 13, color: '#5F4DB2' },
  safe: {
    flex: 1,
    backgroundColor: '#FFFCF7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.base,
    paddingVertical: 10,
    backgroundColor: '#FFFCF7',
    borderBottomWidth: 1,
    borderBottomColor: '#EBE5D8',
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 18,
    color: Colors.navy,
  },
  headerSubtitle: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    lineHeight: 14,
    color: '#64748B',
    marginTop: 2,
  },
  // 16:9 Embedded Video Player
  playerContainer: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  videoWrapper: {
    flex: 1,
    backgroundColor: '#000000',
  },
  webview: {
    flex: 1,
    backgroundColor: '#000000',
  },
  videoLoader: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  videoLoaderText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    color: '#F4D685',
  },
  lockedPlayerOverlay: {
    flex: 1,
    backgroundColor: '#0A1931',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  lockedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(244, 214, 133, 0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
  },
  lockedBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    letterSpacing: 1.2,
    color: '#F4D685',
  },
  lockedHeadline: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  lockedSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.7)',
    textAlign: 'center',
    lineHeight: 16,
  },
  playerUnlockBtn: {
    backgroundColor: '#F4D685',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: Radii.pill,
    marginTop: 4,
  },
  playerUnlockBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    color: '#0A1931',
  },
  idlePlayer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  idleText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.7)',
  },
  // Active lesson control bar directly below video
  activeLessonBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0F1E36',
    paddingHorizontal: Spacing.base,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  activeLessonInfo: {
    flex: 1,
    marginRight: 10,
  },
  nowPlayingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 2,
  },
  pulsingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  nowPlayingPillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    letterSpacing: 1,
    color: '#F4D685',
  },
  activeLessonTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  activeLessonActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  markCompleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F4F0FF',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  markCompleteText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    color: '#5F4DB2',
  },
  completedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(31, 122, 77, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.pill,
  },
  completedTagText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    color: '#4ADE80',
  },
  nextLessonBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#5F4DB2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  nextLessonBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    color: '#FFFFFF',
  },
  // Scrollable Syllabus
  scrollContent: {
    padding: Spacing.base,
    paddingBottom: 110,
  },
  centerContainer: {
    paddingVertical: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: Colors.text.muted,
  },
  errorContainer: {
    padding: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  errorTitle: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: Colors.red.fg,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.surface.tint,
    borderRadius: Radii.pill,
  },
  retryBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    color: Colors.navy,
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    marginBottom: 16,
    gap: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  completedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
  },
  completedPillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    color: '#166534',
    letterSpacing: 0.5,
  },
  inProgressPill: {
    backgroundColor: Colors.indigoSemantic.bg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
  },
  inProgressPillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    color: Colors.indigoSemantic.fg,
    letterSpacing: 0.5,
  },
  notStartedPill: {
    backgroundColor: Colors.surface.tint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
  },
  notStartedPillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    color: Colors.text.muted,
    letterSpacing: 0.5,
  },
  courseTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 17,
    lineHeight: 22,
    color: Colors.navy,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    color: '#64748B',
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
  },
  progressContainer: {
    marginTop: 4,
    gap: 6,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  progressLabel: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 12,
    color: Colors.navy,
  },
  progressCount: {
    flexShrink: 1,
    textAlign: 'right',
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    color: '#64748B',
  },
  owedText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 17,
    color: Colors.text.primary,
    marginTop: 10,
  },
  progressBarTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F1EAF7',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#5F4DB2',
    borderRadius: 3,
  },
  syllabusSection: {
    gap: 14,
  },
  sectionHeading: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    letterSpacing: 1.2,
    color: '#64748B',
  },
  moduleCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    gap: 12,
  },
  moduleTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: Colors.navy,
  },
  lessonRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 12,
    borderRadius: Radii.tile,
    backgroundColor: '#FAFAF8',
    borderWidth: 1,
    borderColor: '#F1EBE1',
  },
  lessonRowActive: {
    backgroundColor: '#F7F4FF',
    borderColor: '#5F4DB2',
  },
  rowPressed: {
    opacity: 0.75,
  },
  lessonIconContainer: {
    marginTop: 2,
  },
  lessonContent: {
    flex: 1,
    gap: 3,
  },
  lessonTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  lessonTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.navy,
  },
  activeLessonText: {
    color: '#5F4DB2',
  },
  completedLessonTitle: {
    color: '#64748B',
  },
  playingBadge: {
    backgroundColor: '#5F4DB2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.pill,
  },
  playingBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 9,
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  lessonDescText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#64748B',
  },
  lessonMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  durationText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    color: '#94A3B8',
  },
  completedSubText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    color: '#1F7A4D',
  },
  // Bottom Purchase Sticky Bar
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: Spacing.base,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderTopColor: '#EBE5D8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 8,
  },
  bottomPriceCol: {
    flex: 1,
  },
  bottomPriceLabel: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    color: '#64748B',
  },
  bottomPriceValue: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 19,
    color: Colors.navy,
  },
  unlockBtn: {
    backgroundColor: '#5F4DB2',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: Radii.pill,
  },
  unlockBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 14,
    color: '#FFFFFF',
  },
  btnPressed: {
    opacity: 0.85,
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
