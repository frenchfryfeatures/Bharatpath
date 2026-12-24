import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PracticeAnswer } from './PracticeAnswer';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowLeft,
  CheckCircle,
  Lightbulb,
  WarningCircle,
} from 'phosphor-react-native';
import { Radii } from '@/theme/tokens';
import {
  AnswerCoach,
  FeedbackLevel,
  InterviewReport,
  getInterviewReport,
  interviewErrorMessage,
} from '@/services/api/interview';
import { isSubscriptionRequiredError } from '@/services/api/courses';
import { formatQuestionPrompt } from './InterviewSessionScreen';

interface Props {
  sessionId: string;
}

export function InterviewReportScreen({ sessionId }: Props) {
  const router = useRouter();
  const [practice, setPractice] = useState<string | null>(null);
  useFocusEffect(useCallback(() => () => setPractice(null), []));
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [membershipNeeded, setMembershipNeeded] = useState(false);
  const [pending, setPending] = useState(false);
  const silentPollCountRef = React.useRef(0);

  const load = useCallback(async () => {
    setError(null);
    silentPollCountRef.current = 0;
    try {
      const rep = await getInterviewReport(sessionId);

      if (rep.status !== 'PENDING') {
        setReport(rep);
        setPending(false);
        return;
      }

      // PENDING (2026-11-23): say so. This used to invent a report on the
      // device -- fixed "STRONG"/"DEVELOPING" levels shown as if an evaluator
      // had heard the candidate. Feedback nobody gave is worse than none.
      setReport(null);
      setPending(true);
    } catch (caught) {
      setMembershipNeeded(isSubscriptionRequiredError(caught));
      setError(interviewErrorMessage(caught, 'Could not load the interview report.'));
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    load();
  }, [load]);

  // While backend evaluation is pending,
  // silently poll in the background to swap in official AI evaluator feedback when ready.
  useEffect(() => {
    if (!pending) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let isMounted = true;

    const silentPoll = async () => {
      if (!isMounted || silentPollCountRef.current >= 40) return;
      try {
        const res = await getInterviewReport(sessionId);
        if (!isMounted) return;
        if (res.status !== 'PENDING') {
          setReport(res);
          setPending(false);
          return;
        }
      } catch {
        // Silently ignore background polling errors
      }
      silentPollCountRef.current += 1;
      if (isMounted && silentPollCountRef.current < 40) {
        // 3s, backing off to 30s: about ten minutes in all.
        timer = setTimeout(silentPoll, Math.min(30000, 3000 * (silentPollCountRef.current + 1)));
      }
    };

    timer = setTimeout(silentPoll, 3000);
    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [sessionId, pending]);

  const home = () => router.replace('/home');

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.back} onPress={home}>
          <ArrowLeft size={18} color="#0A1931" weight="bold" />
        </Pressable>
        <Text style={styles.headerTitle}>Interview feedback</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      >
        {loading && !report ? (
          <State icon={<ActivityIndicator size="large" color="#5F4DB2" />} title="Loading your report" body="Reading your interview feedback…" />
        ) : error && !report ? (
          <State icon={<WarningCircle size={42} color="#993A22" weight="fill" />} title="Report unavailable" body={error} action={membershipNeeded ? () => router.push('/subscription') : load} actionLabel={membershipNeeded ? 'See membership plans' : 'Try again'} />
        ) : pending && !report ? (
          <State
            icon={<ActivityIndicator size="large" color="#5F4DB2" />}
            title="Your feedback is being prepared"
            body="Your answers are saved. Feedback usually takes a few minutes; this page checks for it, or pull down to check again."
            action={load}
            actionLabel="Check again"
          />
        ) : report?.status === 'FAILED' ? (
          <State
            icon={<WarningCircle size={44} color="#7A5C0E" weight="fill" />}
            title="Feedback could not be prepared"
            body={failureCopy(report.failure_reason)}
            action={home}
            actionLabel="Go home"
          />
        ) : report ? (
          <>
            <View style={styles.hero}>
              <View style={styles.heroHeading}>
                <CheckCircle size={26} color="#FFFFFF" weight="fill" />
                <Text style={styles.heroTitle}>Your practice feedback</Text>
              </View>
              <Text style={styles.heroBody}>
                {report.questions.filter(q => q.spoken).length} of {report.questions.length} answers assessed.{' '}
                Levels describe this recording only. They do not change your Bharatpath Score.
              </Text>
              {report.coaching && <Text style={styles.heroBody}>{report.coaching.summary}</Text>}
            </View>

            {report.coaching && (
              <>
                <Text style={styles.sectionLabel}>WHAT STOOD OUT</Text>
                <View style={styles.card}>
                  {[...report.coaching.strengths, ...report.coaching.priorities].map((item, i) => (
                    <View key={i} style={styles.dimension}>
                      <Text style={styles.focusTitle}>
                        {i < (report.coaching?.strengths.length ?? 0) ? 'Keep doing' : 'Work on'}
                      </Text>
                      <Text style={styles.goodLooks}>{item.observation}</Text>
                      <Text style={styles.lookingFor}>
                        {report.questions.filter(q => item.question_codes.includes(q.code)).map(q => 'Q' + (q.index + 1)).join(', ')}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text style={styles.sectionLabel}>YOUR PRACTICE PLAN</Text>
                <View style={styles.plan}>
                  {report.coaching.practice_plan.map((step, i) => (
                    <Text key={i} style={styles.goodLooks}><Text style={styles.answerNumber}>{i + 1}. </Text>{step}</Text>
                  ))}
                </View>
              </>
            )}

            <Text style={styles.sectionLabel}>FEEDBACK AREAS</Text>
            <View style={styles.card}>
              {report.dimensions.map((dimension, index) => (
                <View
                  key={dimension.code}
                  style={[styles.dimension, index < report.dimensions.length - 1 && styles.divider]}
                >
                  <View style={styles.dimensionHeader}>
                    <Text style={styles.dimensionLabel}>{dimension.label}</Text>
                    <LevelBadge level={dimension.level} />
                  </View>
                  <Text style={styles.goodLooks}>
                    {report.coaching?.dimensions[dimension.code]?.observation ?? dimension.what_good_looks_like}
                  </Text>
                  {report.coaching && <Text style={styles.lookingFor}>
                    {report.questions.filter(q => report.coaching?.dimensions[dimension.code]?.question_codes.includes(q.code)).map(q => 'Q' + (q.index + 1)).join(', ')}
                  </Text>}
                </View>
              ))}
            </View>

            {report.focus_areas.length > 0 && (
              <View style={styles.focus}>
                <Lightbulb size={20} color="#5F4DB2" weight="fill" />
                <View style={styles.focusCopy}>
                  <Text style={styles.focusTitle}>Focus next time</Text>
                  <Text style={styles.focusText}>
                    {report.dimensions
                      .filter((dimension) => report.focus_areas.includes(dimension.code))
                      .map((dimension) => dimension.label)
                      .join(' · ')}
                  </Text>
                </View>
              </View>
            )}

            <Text style={styles.sectionLabel}>ANSWER BY ANSWER</Text>
            <View style={styles.answers}>
              {report.questions.map((question) => (
                <View key={question.code} style={styles.answer}>
                  <Text style={styles.answerNumber}>Q{question.index + 1}</Text>
                  <View style={styles.answerCopy}>
                    <Text style={styles.answerPrompt}>{formatQuestionPrompt(question.prompt)}</Text>
                    <Text style={styles.answerMeta}>
                      {question.spoken ? 'Speech detected' : 'No speech detected'}
                    </Text>
                    {question.comment && <Text style={styles.answerComment}>{question.comment}</Text>}
                    <Text style={styles.lookingFor}>What we looked for: {question.looking_for}</Text>
                    {question.transcript ? (
                      <Text style={styles.transcript}>“{question.transcript}”</Text>
                    ) : null}
                    <Review coach={report.coaching?.answers.find(a => a.question_code === question.code)}
                      dimensions={report.dimensions} question={question} />
                    <Pressable accessibilityRole="button" style={styles.outline}
                      accessibilityState={{ expanded: practice === question.code }}
                      onPress={() => setPractice(practice === question.code ? null : question.code)}>
                      <Text style={styles.outlineText}>{practice === question.code ? 'Close and discard practice' : 'Practise this question'}</Text>
                    </Pressable>
                    {practice === question.code && <PracticeAnswer />}
                  </View>
                </View>
              ))}
            </View>

            <Pressable style={styles.primary} onPress={() => router.push('/jobs')}>
              <Text style={styles.primaryText}>Find jobs</Text>
            </Pressable>
            <Pressable style={styles.outline} onPress={home}>
              <Text style={styles.outlineText}>Go home</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function State({
  icon,
  title,
  body,
  action,
  actionLabel,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <View style={styles.state}>
      {icon}
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateBody}>{body}</Text>
      {action && actionLabel && (
        <Pressable style={styles.primary} onPress={action}>
          <Text style={styles.primaryText}>{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

function Review({ question, dimensions, coach }: {
  question: InterviewReport['questions'][number];
  dimensions: InterviewReport['dimensions'];
  coach?: AnswerCoach;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!coach) return null;
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.review}
        onPress={() => setExpanded(!expanded)}>
        <Text style={styles.lookingFor}>{expanded ? 'Hide detailed feedback' : 'Show detailed feedback'}</Text>
      </Pressable>
      {expanded && (
        <View style={styles.review}>
          {coach.evidence && <Text style={styles.transcript}>&ldquo;{coach.evidence}&rdquo;</Text>}
          {coach.strength && <Note label="What worked" body={coach.strength} />}
          {coach.gap && <Note label="What was missing" body={coach.gap} />}
          <Note label="Interviewer perspective" body={coach.interviewer_perspective} />
          {dimensions.map(d => {
            const level = question.levels?.[d.code];
            return level && (
              <View key={d.code} style={styles.dimensionHeader}>
                <Text style={styles.dimensionLabel}>{d.label}</Text>
                <LevelBadge level={level} />
              </View>
            );
          })}
          {coach.role_skills.map((skill, i) => (
            <View key={i} style={styles.review}>
              <View style={styles.dimensionHeader}>
                <Text style={styles.dimensionLabel}>{skill.name.charAt(0).toUpperCase() + skill.name.slice(1)}</Text>
                <LevelBadge level={skill.level} />
              </View>
              <Text style={styles.goodLooks}>{skill.reasoning}</Text>
            </View>
          ))}
          {coach.star && (
            <View style={styles.plan}>
              <Text style={styles.focusTitle}>STAR analysis</Text>
              {Object.entries(coach.star).map(([name, part]) => (
                <Note key={name} label={name[0].toUpperCase() + name.slice(1) + ' - ' + part.status} body={part.observation} />
              ))}
            </View>
          )}
          <Note label="Try this change" body={coach.next_step} />
          <View style={styles.improved}>
            <Note label="A stronger answer" body={coach.improved_answer} />
            <Text style={styles.answerMeta}>Use only true details and fill in any brackets yourself.</Text>
          </View>
          <Note label="Possible follow-up" body={coach.follow_up} />
        </View>
      )}
    </View>
  );
}

function Note({ label, body }: { label: string; body: string }) {
  return <View style={styles.note}><Text style={styles.focusTitle}>{label}</Text><Text style={styles.goodLooks}>{body}</Text></View>;
}

function LevelBadge({ level }: { level: FeedbackLevel }) {
  const label = {
    STRONG: 'Strong',
    DEVELOPING: 'Developing',
    FOCUS_AREA: 'Focus area',
  }[level];
  return (
    <View style={[styles.badge, level === 'STRONG' ? styles.strong : level === 'DEVELOPING' ? styles.developing : styles.focusBadge]}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

function failureCopy(reason: string | null): string {
  if (reason === 'no_speech') return 'The recordings did not contain enough speech to prepare feedback.';
  if (reason === 'evaluation_invalid') return 'The feedback provider returned an invalid report, so BharatPath did not show it.';
  return 'The feedback provider could not prepare a valid report. Your completed session remains recorded.';
}

const styles = StyleSheet.create({
  plan: { padding: 16, gap: 12, borderRadius: Radii.card, backgroundColor: '#F2EFFB' },
  review: { gap: 10, paddingVertical: 8 },
  improved: { backgroundColor: '#EAF5EE', padding: 12, gap: 6, borderRadius: 12 },
  safe: { flex: 1, backgroundColor: '#FFFCF7' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10 },
  back: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: '#E7E0D4', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, color: '#0A1931' },
  content: { flexGrow: 1, padding: 20, paddingTop: 12, paddingBottom: 40, gap: 14 },
  state: { flex: 1, minHeight: 500, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 10 },
  stateTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 25, color: '#0A1931', textAlign: 'center' },
  stateBody: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: '#3A4761', textAlign: 'center' },
  hero: { gap: 10, padding: 21, borderRadius: Radii.card, backgroundColor: '#5F4DB2' },
  heroHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroTitle: { flexShrink: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 21, color: '#FFFFFF' },
  heroBody: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: '#E8E3FA' },
  sectionLabel: { marginTop: 8, fontFamily: 'SpaceMono-Bold', fontSize: 11, letterSpacing: 1.1, color: '#5F6B80' },
  card: { borderWidth: 1, borderColor: '#E7E0D4', borderRadius: Radii.card, paddingHorizontal: 16, backgroundColor: '#FFFFFF' },
  dimension: { paddingVertical: 15, gap: 8 },
  divider: { borderBottomWidth: 1, borderBottomColor: '#F0EBDF' },
  dimensionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dimensionLabel: { flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 15, color: '#0A1931' },
  goodLooks: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#3A4761' },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.pill },
  strong: { backgroundColor: '#DFF2E6' },
  developing: { backgroundColor: '#F4EFD8' },
  focusBadge: { backgroundColor: '#F8E2DC' },
  badgeText: { fontFamily: 'GeneralSans-Semibold', fontSize: 11, color: '#26344D' },
  focus: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: Radii.card, backgroundColor: '#F2EFFB' },
  focusCopy: { flex: 1, gap: 4 },
  note: { gap: 4 },
  focusTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: '#0A1931' },
  focusText: { fontFamily: 'GeneralSans-Regular', fontSize: 13, color: '#3A4761' },
  answers: { gap: 10 },
  answer: { flexDirection: 'row', gap: 12, padding: 16, borderWidth: 1, borderColor: '#E7E0D4', borderRadius: Radii.card, backgroundColor: '#FFFFFF' },
  answerNumber: { fontFamily: 'SpaceMono-Bold', fontSize: 12, color: '#5F4DB2' },
  answerCopy: { flex: 1, gap: 7 },
  answerPrompt: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: '#0A1931' },
  answerMeta: { fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#5F6B80' },
  answerComment: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#3A4761' },
  lookingFor: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#5F4DB2' },
  transcript: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#5F6B80', fontStyle: 'italic' },
  primary: { alignItems: 'center', paddingVertical: 17, paddingHorizontal: 24, borderRadius: Radii.pill, backgroundColor: '#5F4DB2', alignSelf: 'stretch' },
  primaryText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, color: '#FFFFFF' },
  outline: { alignItems: 'center', paddingVertical: 15, borderRadius: Radii.pill, borderWidth: 1, borderColor: '#DDD6C7' },
  outlineText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: '#0A1931' },
});
