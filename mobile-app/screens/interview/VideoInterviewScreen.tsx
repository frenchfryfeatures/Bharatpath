/**
 * A mock interview with the camera on (2026-12-23).
 *
 * The student sees themselves full screen, as on a real video call, with the
 * question on black glass at the top. It is up there on purpose: reading it
 * keeps their eyes beside the lens, which is where an interviewer's would be.
 *
 * While an answer is recorded a picture is taken every few seconds and the
 * checklist follows it. A short tip appears every minute or two and can be
 * switched off. Nothing here makes a sound: the microphone is on.
 *
 * The camera cannot be turned off here, and the student is told they are
 * recorded, not that pictures are taken (the client, 2026-12-24). Only a camera
 * that fails offers audio, so nobody is left with half an interview paid for.
 *
 * Recording and saving are the audio interview's own (`useInterviewSession`).
 * Whatever happens to the camera, the answers are safe.
 */
import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { CameraView } from 'expo-camera';
import { ArrowCounterClockwise, Lightbulb, WarningCircle, X } from 'phosphor-react-native';
import { AppAlert } from '@/components/feedback/AppAlert';
import { CameraFrame } from '@/components/interview/CameraFrame';
import { CameraStage } from '@/components/interview/CameraStage';
import { GlassBrand } from '@/components/interview/GlassBrand';
import { GlassButton } from '@/components/interview/GlassButton';
import { Glass, GlassPanel } from '@/components/interview/GlassPanel';
import { LiveChecks } from '@/components/interview/LiveChecks';
import { QuestionAudioPlayer } from '@/components/interview/QuestionAudioPlayer';
import { RecordButton } from '@/components/interview/RecordButton';
import { StudentAudioPlayer } from '@/components/interview/StudentAudioPlayer';
import type { InterviewInProgress } from '@/hooks/useInterviewSession';
import { useLiveCamera, useLiveTipsSwitch } from '@/hooks/useLiveCamera';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import type { InterviewCamera } from '@/services/api/interview';
import { sendAnswerPhotos, withdrawCamera } from '@/services/api/interviewPhotos';
import { TIP_TEXT, type LiveView } from '@/utils/cameraChecks';
import { formatQuestionPrompt, formatTime } from '@/utils/interviewText';

const CAMERA_STATUS: Record<LiveView['camera'], string> = {
  on: 'Camera on',
  covered: 'Camera covered',
  off: 'No picture',
};

async function tellServer(sessionId: string) {
  if (await withdrawCamera(sessionId)) return;
  AppAlert.alert(
    'Your camera recording is not deleted yet',
    'The camera is off, but BharatPath could not be reached to delete what it recorded. It is deleted within 24 hours in any case.',
    [
      { text: 'Close', style: 'cancel' },
      { text: 'Try again', onPress: () => void tellServer(sessionId) },
    ],
  );
}

/** Under this height everything is drawn smaller. */
const SHORT_PHONE = 720;
/** Characters. A longer question is set smaller, to cover less of the face. */
const LONG_QUESTION = 90;

export function VideoInterviewScreen({ interview, camera }: {
  interview: InterviewInProgress;
  camera: InterviewCamera;
}) {
  const { sessionId, current, isRecording, clipUri, busy, error } = interview;
  const cameraRef = useRef<CameraView | null>(null);
  const { height } = useWindowDimensions();
  // A short phone still shows a face between the question and the button.
  const short = height < SHORT_PHONE;
  const [tipsOn, setTipsOn] = useLiveTipsSwitch();
  const live = useLiveCamera(cameraRef, {
    // The checks are always about now, so they run between answers too.
    running: isRecording ? 'answer' : 'look',
    everyMs: camera.photo_interval_seconds * 1000,
    maxPhotos: camera.max_photos,
    maxBytes: camera.max_photo_bytes,
    sessionId,
    tipsOn,
  });

  const save = () =>
    void interview.send((questionIndex) => {
      void live
        .handOver()
        .then(({ photos, cameraOffSeconds }) =>
          sendAnswerPhotos(sessionId, questionIndex, photos, cameraOffSeconds),
        );
    });

  const recordAgain = () => {
    live.discard();
    interview.retake();
  };

  const switchToAudio = () => {
    live.discard();
    interview.dropCamera();
    void tellServer(sessionId);
  };

  const tip = tipsOn && current && !busy && !clipUri
    ? (isRecording ? live.tip?.text : TIP_TEXT[live.view.problems[0]])
    : null;
  const status = live.view.camera;
  const needsFixing = status !== 'on' || live.view.problems.length > 0;

  return (
    <CameraStage cameraRef={cameraRef} onUseAudio={switchToAudio}>
      <View style={styles.top}>
        <GlassBrand />
        <View style={styles.progress} accessible
          accessibilityLabel={`${interview.savedCount} of ${interview.totalQuestions} answers saved`}>
          {Array.from({ length: interview.totalQuestions }, (_, i) => (
            <View key={i} style={[
              styles.segment,
              i < interview.savedCount && styles.segmentSaved,
              i === current?.index && styles.segmentNow,
            ]} />
          ))}
        </View>
        <GlassPanel radius={22} style={styles.cameraPill}>
          <View style={[styles.dot, status !== 'on' ? styles.dotFix : isRecording && styles.dotRecording]} />
          <Text style={styles.pillText} maxFontSizeMultiplier={1.2}>
            {isRecording && status === 'on' ? 'Recording' : CAMERA_STATUS[status]}
          </Text>
        </GlassPanel>
        <Pressable onPress={interview.leave} accessibilityRole="button" accessibilityLabel="Leave the interview" hitSlop={4}>
          <GlassPanel radius={22} style={styles.round}>
            <X size={18} color={Glass.text} weight="bold" />
          </GlassPanel>
        </Pressable>
      </View>

      <Question
        key={current?.index ?? 'none'}
        label={current ? `Question ${current.index + 1} of ${interview.totalQuestions}` : null}
        text={current
          ? formatQuestionPrompt(current.prompt)
          : interview.allStored ? 'That was the last question. Well done.' : 'Your next question is ready.'}
        maxHeight={Math.round(height * (short ? 0.2 : 0.28))}
        short={short}
        audio={current && interview.questionAudioOffered && !isRecording && !busy
          ? <QuestionAudioPlayer key={`${sessionId}-${current.index}`} sessionId={sessionId} index={current.index} glass
              autoPlay={!interview.questionHeard} />
          : null}
      />

      <CameraFrame fix={needsFixing}>
        {tip ? <TipCard text={tip} /> : tipsOn && live.view.faceChecksUnavailable && current && !busy && !clipUri ? (
          <GlassPanel style={styles.tip}><Text style={styles.tipText}>Live face checks unavailable. Keep your face centred and look towards the lens.</Text></GlassPanel>
        ) : null}
      </CameraFrame>

      <GlassPanel style={[styles.dock, short && styles.dockShort]}>
        {error ? (
          <View style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
            <WarningCircle size={18} color={Glass.coral} weight="fill" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {interview.planEnded ? <GlassButton label="See membership plans" onPress={interview.seePlans} /> : null}
        {busy ? (
          <View style={styles.wait} accessibilityLiveRegion="polite">
            <ActivityIndicator color={Glass.text} />
            <Text style={styles.waitText}>
              {interview.saveStage === 'saving' ? 'Saving your answer' : 'The interviewer is thinking of the next question'}
            </Text>
          </View>
        ) : clipUri && !isRecording ? (
          <>
            <StudentAudioPlayer src={clipUri} knownDurationMs={interview.durationMs} label="your answer" glass />
            <View style={styles.actions}>
              <GlassButton style={styles.action} quiet label="Record again" onPress={recordAgain}
                icon={<ArrowCounterClockwise size={17} color={Glass.text} weight="bold" />} />
              <GlassButton style={styles.action} label="Save answer" onPress={save} />
            </View>
          </>
        ) : current ? (
          <>
            <LiveChecks checks={live.view.checks} />
            <View style={styles.rule} />
            <View style={styles.controls}>
              <View style={styles.side}>
                <Switch
                  value={tipsOn}
                  onValueChange={setTipsOn}
                  accessibilityLabel="Live tips"
                  trackColor={{ false: 'rgba(255,255,255,0.25)', true: '#7E6BD6' }}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor="rgba(255,255,255,0.25)"
                />
                <Text style={styles.sideLabel}>{tipsOn ? 'Live tips on' : 'Live tips off'}</Text>
              </View>
              <RecordButton
                size={short ? 60 : 76}
                recording={isRecording}
                used={interview.elapsedMs / interview.maxDurationMs}
                onPress={() => void (isRecording ? interview.stop() : interview.record())}
              />
              <View style={styles.side}>
                <Text style={styles.time} maxFontSizeMultiplier={1.2}>{formatTime(isRecording ? interview.elapsedMs : 0)}</Text>
                <Text style={styles.sideLabel}>of {formatTime(interview.maxDurationMs)}</Text>
              </View>
            </View>
          </>
        ) : interview.allStored ? (
          <>
            <Text style={styles.waitText}>All {interview.totalQuestions} answers are saved. Finish to get your feedback.</Text>
            <GlassButton label="Finish interview" busy={interview.finishing} onPress={() => void interview.finish()} />
          </>
        ) : (
          <GlassButton label="Get next question" onPress={() => void interview.askForNext()} />
        )}
      </GlassPanel>
    </CameraStage>
  );
}

/** The one thing that moves in: each new question settles onto the picture. */
function Question({ label, text, audio, maxHeight, short }: {
  label: string | null;
  text: string;
  audio: React.ReactNode;
  maxHeight: number;
  short: boolean;
}) {
  const arrive = useRef(new Animated.Value(0)).current;
  const still = useReducedMotion();
  useEffect(() => {
    const move = Animated.timing(arrive, {
      toValue: 1,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    move.start();
    return () => move.stop();
  }, [arrive]);
  const translateY = still ? 0 : arrive.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] });
  return (
    <Animated.View style={{ opacity: arrive, transform: [{ translateY }] }}>
      <GlassPanel style={[styles.question, short && styles.questionShort]}>
        {label ? (
          <View style={[styles.questionTop, short && styles.questionTopShort]}>
            <Text style={styles.questionLabel}>{label}</Text>
            {audio}
          </View>
        ) : null}
        <ScrollView style={{ maxHeight }} showsVerticalScrollIndicator={false}>
          <Text
            style={[styles.questionText, text.length > LONG_QUESTION && styles.questionLong, short && styles.questionTextShort]}
            accessibilityRole="header"
          >
            {text}
          </Text>
        </ScrollView>
      </GlassPanel>
    </Animated.View>
  );
}

function TipCard({ text }: { text: string }) {
  return (
    <GlassPanel radius={20} style={styles.tip}>
      <Lightbulb size={20} color={Glass.amber} weight="fill" />
      <Text style={styles.tipText}>{text}</Text>
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  progress: { flex: 1, flexDirection: 'row', gap: 5 },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.28)' },
  segmentSaved: { backgroundColor: Glass.lilac },
  segmentNow: { backgroundColor: Glass.text },
  cameraPill: { height: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#6FE3A5' },
  dotFix: { backgroundColor: Glass.amber },
  dotRecording: { backgroundColor: Glass.coral },
  pillText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Glass.text },
  question: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20, gap: 10 },
  questionShort: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, gap: 4 },
  questionTop: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  questionLabel: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Glass.quiet },
  questionText: { fontFamily: 'GeneralSans-Semibold', fontSize: 22, lineHeight: 30, letterSpacing: -0.2, color: Glass.text },
  questionTopShort: { minHeight: 24 },
  questionLong: { fontSize: 19, lineHeight: 26, letterSpacing: -0.1 },
  questionTextShort: { fontSize: 17, lineHeight: 23, letterSpacing: 0 },
  tip: { margin: 14, paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tipText: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 21, color: Glass.text },
  dock: { padding: 16, gap: 14 },
  dockShort: { padding: 12, gap: 9 },
  rule: { height: StyleSheet.hairlineWidth * 2, backgroundColor: Glass.line },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  side: { width: 92, alignItems: 'center', gap: 4 },
  sideLabel: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 16, color: Glass.quiet },
  time: { fontFamily: 'SpaceMono-Bold', fontSize: 22, lineHeight: 30, color: Glass.text },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, paddingHorizontal: 10 },
  wait: { minHeight: 76, alignItems: 'center', justifyContent: 'center', gap: 12 },
  waitText: { fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 21, color: Glass.text, textAlign: 'center' },
  error: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  errorText: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Glass.text },
});
