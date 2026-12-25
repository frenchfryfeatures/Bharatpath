/** One invitation to an employer's AI Interview, from reading it to "your
 * interview was sent" (2026-12-24). */
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import { CheckCircle, Prohibit } from 'phosphor-react-native';
import { CompanyMonogram } from '@/components/CompanyMonogram';
import { ConsentStep } from '@/components/ai-interview/ConsentStep';
import { InterviewRoom } from '@/components/ai-interview/InterviewRoom';
import { Points, SetupButton, SetupPage } from '@/components/ai-interview/SetupPage';
import { AppAlert } from '@/components/feedback/AppAlert';
import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import {
  aiInterviewError,
  codeOf,
  declineAiInterview,
  getMyAiInterview,
  startAiInterview,
  type MyAiInterview,
} from '@/services/api/aiInterviews';
import { Colors } from '@/theme/tokens';
import { company, facts, standing, type InterviewKind } from '@/utils/interviewWords';

const WORDS_CHANGED = 'These words have changed since you opened this page. Please read and agree to them again.';

export function AiInterviewScreen({ id, onBack }: { id: string; onBack: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState<'overview' | 'consent' | 'room'>('overview');
  const [, askCamera] = useCameraPermissions();
  const [interview, setInterview] = useState<MyAiInterview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [chosen, setChosen] = useState<InterviewKind | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setInterview(await getMyAiInterview(id));
      setFailed(null);
    } catch (caught) {
      setFailed(aiInterviewError(caught, 'Check your connection and try again.'));
    }
  }, [id]);
  const refresh = useScreenRefresh(load, { skipFirstFocus: false, focusGapMs: 0 });

  if (!interview) {
    return (
      <SetupPage onBack={onBack}>
        {failed ? (
          <View style={styles.centred}>
            <Text accessibilityRole="header" style={[styles.heading, styles.middle]}>This interview could not be opened</Text>
            <Text style={[styles.body, styles.middle]}>{failed}</Text>
            <SetupButton label="Try again" onPress={() => void load()} />
          </View>
        ) : (
          <View style={styles.centred}><ActivityIndicator size="large" color={Colors.brandAccent} /></View>
        )}
      </SetupPage>
    );
  }

  const who = company(interview);
  const now = standing(interview);
  const resuming = now.next === 'continue';
  const kind = interview.kind ?? chosen ?? interview.offered_kind;
  const consent = interview.consents.find((one) => one.kind === kind);

  const enter = async () => {
    setNotice(null);
    setError(null);
    // The room says what to do when it is refused.
    if (kind === 'VIDEO') await askCamera().catch(() => undefined);
    setStep('room');
  };
  const leaveRoom = () => {
    setStep('overview');
    void load();
  };
  const answerInAudio = () => {
    setChosen('AUDIO');
    setNotice(null);
    setError(null);
    setStep('consent');
  };

  const open = async (): Promise<MyAiInterview | null> => {
    if (resuming) return interview;
    setError(null);
    try {
      return await startAiInterview(id, kind, consent?.version ?? '');
    } catch (caught) {
      const code = codeOf(caught);
      if (code === 'ai_interview_consent_changed') {
        await load();
        setNotice(WORDS_CHANGED);
        setStep('consent');
      } else if (code === 'ai_interview_not_open') {
        leaveRoom();
      } else {
        setError(aiInterviewError(caught, 'The interview could not be started. Check your connection and try again.'));
      }
      return null;
    }
  };

  // The room stays until it says it is over, whatever this page reads again.
  if (step === 'room') {
    return (
      <>
        {/* A swipe from the edge must not close an interview that is running. */}
        <Stack.Screen options={{ gestureEnabled: false }} />
        <InterviewRoom interview={interview} kind={kind} error={error} onStart={open}
          onUseAudio={kind === 'VIDEO' && !resuming ? answerInAudio : undefined} onBack={leaveRoom} onOver={leaveRoom} />
      </>
    );
  }

  if (step === 'consent' && now.next === 'answer' && consent) {
    return (
      <ConsentStep key={consent.version} consent={consent} company={who} canChooseAudio={kind === 'VIDEO'} notice={notice}
        onAgree={() => void enter()} onChooseAudio={answerInAudio}
        onBack={() => {
          setChosen(null);
          setStep('overview');
        }} />
    );
  }

  const answered = interview.questions.filter((question) => question.state === 'STORED').length;
  if (!now.next) {
    const sent = now.tone === 'success';
    return (
      <SetupPage onBack={onBack} refresh={refresh} swipeBack>
        <View style={styles.centred}>
          {sent ? <CheckCircle size={52} color={Colors.green.fg} weight="fill" /> : <Prohibit size={48} color={Colors.text.muted} />}
          <Text accessibilityRole="header" style={[styles.heading, styles.middle]}>{now.title}</Text>
          {interview.job_title ? <Text style={[styles.job, styles.middle]}>{interview.job_title}</Text> : null}
          <Text style={[styles.body, styles.middle]}>{now.body}</Text>
          {sent && answered < interview.questions_total ? (
            <Text style={[styles.body, styles.middle]}>You answered {answered} of {interview.questions_total} questions.</Text>
          ) : null}
          <SetupButton
            label={sent ? 'See my applications' : 'Back to AI Interviews'}
            onPress={() => router.replace(sent ? { pathname: '/board', params: { view: 'applications' } } : '/ai-interviews')}
          />
        </View>
      </SetupPage>
    );
  }

  const decline = async () => {
    try {
      setInterview(await declineAiInterview(id));
    } catch {
      // It may have closed meanwhile: show where it stands.
      await load();
    }
  };
  const askToDecline = () => AppAlert.alert(
    'Decline this interview?',
    `${who} will be told. Your application stays with them, but they may choose someone who took the interview. You cannot undo this.`,
    [
      { text: 'Keep invitation', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => void decline() },
    ],
  );

  return (
    <SetupPage
      onBack={onBack}
      refresh={refresh}
      swipeBack
      footer={
        <>
          <Text style={styles.deadline}>{now.body}</Text>
          <Text style={styles.small}>
            {resuming
              ? `${answered} of ${interview.questions_total} questions answered. You go on with the next one.`
              : 'It is free for you. You can take it whenever it suits you until then.'}
          </Text>
          <SetupButton label={resuming ? 'Continue interview' : 'Get ready'} onPress={() => (resuming ? void enter() : setStep('consent'))} />
          {resuming ? null : <SetupButton quiet label="Decline invitation" onPress={askToDecline} />}
        </>
      }
    >
      <CompanyMonogram name={who} logoUrl={interview.employer_logo_url} size={52} />
      <View style={styles.titles}>
        <Text accessibilityRole="header" style={styles.heading}>
          {resuming ? `Continue your interview with ${who}` : `${who} invites you to an AI Interview`}
        </Text>
        {interview.job_title ? <Text style={styles.job}>For {interview.job_title}</Text> : null}
      </View>
      <Points lines={facts(interview, kind)} />
    </SetupPage>
  );
}

const styles = StyleSheet.create({
  centred: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingBottom: 60 },
  middle: { textAlign: 'center' },
  titles: { gap: 4 },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 31, letterSpacing: -0.3, color: Colors.navy },
  job: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.text.muted },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 23, color: Colors.text.primary },
  deadline: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Colors.navy },
  small: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: Colors.text.primary, marginBottom: 10 },
});
