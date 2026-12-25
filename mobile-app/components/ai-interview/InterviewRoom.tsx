/**
 * An employer's interview from the camera opening to the last answer, in one
 * place: the student sees themselves, starts, and answers.
 *
 * A video interview keeps the microphone attached to the camera from the moment
 * it starts, so no answer can be recorded without its sound.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import type { CameraView } from 'expo-camera';
import { useAudioRecorder } from 'expo-audio';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppAlert } from '@/components/feedback/AppAlert';
import { CameraStage } from '@/components/interview/CameraStage';
import { useAiInterviewRun } from '@/hooks/useAiInterviewRun';
import { useMicrophoneCheck } from '@/hooks/useMicrophoneCheck';
import { VOICE_RECORDING } from '@/screens/interview/voiceRecording';
import type { MyAiInterview } from '@/services/api/aiInterviews';
import { cameraTake, voiceTake, type TakeEvents } from '@/utils/interviewTake';
import { company, when, type InterviewKind } from '@/utils/interviewWords';
import { GetReady } from './GetReady';
import { QuestionStage } from './QuestionStage';

export function InterviewRoom({ interview, kind, error, onStart, onUseAudio, onBack, onOver }: {
  interview: MyAiInterview;
  kind: InterviewKind;
  /** Why it did not start. */
  error: string | null;
  /** The interview as started, or null when it was not. */
  onStart: () => Promise<MyAiInterview | null>;
  /** Only before a video interview has started. */
  onUseAudio?: () => void;
  onBack: () => void;
  onOver: () => void;
}) {
  const video = kind === 'VIDEO';
  const cameraRef = useRef<CameraView | null>(null);
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const [cameraOn, setCameraOn] = useState(false);
  const [live, setLive] = useState<MyAiInterview | null>(null);
  const [busy, setBusy] = useState(false);
  const checking = !live && !busy && (!video || cameraOn);
  const check = useMicrophoneCheck(recorder, checking);

  const take = async (wholeMs: number, on: TakeEvents) => {
    if (!video) return voiceTake(recorder, wholeMs, on);
    if (!cameraRef.current) throw new Error('The camera is not on.');
    return cameraTake(cameraRef.current, wholeMs, on);
  };
  const run = useAiInterviewRun({ interview: live, ready: !video || cameraOn, take, onOver });
  const { view } = run;

  /** Read as it is when they ask, not as it was when the screen was drawn. */
  const asking = useRef(() => {});
  asking.current = () => {
    if (!live) return onBack();
    const unsent = view.unsent.map((index) => index + 1).join(' and ');
    AppAlert.alert(
      'Leave this interview?',
      [
        view.phase === 'answering' && `This answer is lost. You will be asked the question again, and ${company(interview)} can see that you started it twice.`,
        unsent && `Answer ${unsent} has not been sent yet. If you leave now, you will be asked again.`,
        live.finish_by && `You can come back until ${when(live.finish_by)}.`,
      ].filter(Boolean).join(' '),
      [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: onBack },
      ],
    );
  };
  const leave = useCallback(() => asking.current(), []);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => back.remove();
  }, [leave]);

  const start = async () => {
    setBusy(true);
    const started = await onStart();
    setBusy(false);
    if (started) setLive(started);
  };

  const level = useCallback(() => {
    try {
      return recorder.getStatus().metering;
    } catch {
      return undefined; // the screen is closing
    }
  }, [recorder]);

  const inside = live ? (
    <QuestionStage run={run} interview={live} kind={kind} level={level} onLeave={leave} />
  ) : (
    <GetReady kind={kind} check={check} level={level} resuming={interview.state === 'STARTED'} busy={busy} error={error}
      onStart={start} onBack={onBack} />
  );
  if (!video) return <VoiceStage>{inside}</VoiceStage>;
  return (
    <CameraStage
      cameraRef={cameraRef}
      recording={{
        muted: !live && !busy,
        onReady: () => setCameraOn(true),
        onLost: () => setCameraOn(false),
      }}
      onBack={leave}
      onUseAudio={live ? undefined : onUseAudio}
    >
      {inside}
    </CameraStage>
  );
}

/** Where the picture would be, for an interview answered with a voice alone. */
function VoiceStage({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.stage}>
      <StatusBar style="light" />
      <LinearGradient colors={['#171230', '#06080E']} locations={[0, 0.75]} style={StyleSheet.absoluteFill} />
      <View style={[styles.over, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 14) }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#06080E' },
  over: { flex: 1, paddingHorizontal: 14, gap: 12 },
});
