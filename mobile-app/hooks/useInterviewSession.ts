/**
 * One mock interview in progress: its questions, the recorder, and saving an
 * answer. The audio and the video interview both run on this, so an answer is
 * recorded, stored and followed by the next question in one way only.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import {
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppAlert } from '@/components/feedback/AppAlert';
import { VOICE_RECORDING } from '@/screens/interview/voiceRecording';
import {
  InterviewQuestion,
  InterviewSession,
  completeInterviewAnswer,
  completeInterviewSession,
  getInterviewSession,
  getNextInterviewQuestion,
  interviewErrorMessage,
  issueAnswerUpload,
  putInterviewAudio,
} from '@/services/api/interview';

const MIN_ANSWER_MS = 1000;
const KEEP_AWAKE = 'interview-recording';

export function useInterviewSession(sessionId: string) {
  const router = useRouter();
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const recorderState = useAudioRecorderState(recorder, 200);

  const [session, setSession] = useState<InterviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saveStage, setSaveStage] = useState<'saving' | 'preparing'>('saving');
  const [clipUri, setClipUri] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  const [answered, setAnswered] = useState<number | null>(null);
  const [savedThrough, setSavedThrough] = useState(-1);
  const startedAt = useRef(0);
  const stopping = useRef(false);
  const stoppedByUser = useRef(false);
  // Turned off on this phone, whether or not the server has heard yet.
  const cameraDropped = useRef(false);

  const fetchSession = useCallback(async () => {
    setError(null);
    try {
      const data = await getInterviewSession(sessionId);
      if (data.state === 'ABANDONED') {
        router.replace('/mock-interview');
        return;
      }
      if (['COMPLETED', 'EVALUATED'].includes(data.state)) {
        router.replace({ pathname: '/interview-report', params: { sessionId } });
        return;
      }
      setSession(cameraDropped.current ? { ...data, camera: null } : data);
    } catch (caught) {
      setError(interviewErrorMessage(caught, 'Could not load this interview session.'));
    } finally {
      setLoading(false);
    }
  }, [router, sessionId]);

  useEffect(() => {
    fetchSession();
  }, [fetchSession]);

  // Current question is the first question without a STORED answer
  const current: InterviewQuestion | null = useMemo(() => {
    if (!session) return null;
    return (
      session.questions.find((q) => {
        const ans = session.answers.find((a) => a.question_index === q.index);
        return q.index > savedThrough && ans?.upload_state !== 'STORED';
      }) ?? null
    );
  }, [session, savedThrough]);

  const questionAudioOffered = current != null && !clipUri && !recorderState.isRecording &&
    answered !== current.index && (
    current.audio_offered ?? (session?.question_set_code === 'ADAPTIVE' && current.key == null)
  );

  const savedCount = useMemo(() => {
    if (!session) return 0;
    return session.questions.filter((q) => {
      const ans = session.answers.find((a) => a.question_index === q.index);
      return q.index <= savedThrough || ans?.upload_state === 'STORED';
    }).length;
  }, [session, savedThrough]);

  const totalQuestions = session?.questions_total ?? session?.questions.length ?? 6;
  const allStored = totalQuestions > 0 && savedCount === totalQuestions;

  const isDone = session?.state === 'COMPLETED' || session?.state === 'EVALUATED';
  const maxDurationMs = (current?.answer_seconds ?? 120) * 1000;

  // An answer can be two minutes with nobody touching the phone: a screen
  // that went dark in the middle would end the recording.
  useEffect(() => {
    if (!recorderState.isRecording) return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
    };
  }, [recorderState.isRecording]);

  // Recording controls
  const record = async () => {
    if (!current || busy || recorderState.isRecording) return;
    // Unmount the player before requesting recording mode. Never remount it for a retake.
    setAnswered(current.index);
    setError(null);
    setClipUri(null);
    setDurationMs(0);
    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      });
      await recorder.prepareToRecordAsync(VOICE_RECORDING);
      stoppedByUser.current = false;
      startedAt.current = Date.now();
      recorder.record({ forDuration: Math.ceil(maxDurationMs / 1000) });
    } catch (caught) {
      setError(interviewErrorMessage(caught, 'Microphone permission or recording is not available.'));
    }
  };

  const stop = useCallback(async () => {
    if (stopping.current || !recorderState.isRecording) return;
    stopping.current = true;
    stoppedByUser.current = true;
    try {
      const elapsed = Date.now() - startedAt.current;
      await recorder.stop();
      const uri = recorder.uri || recorder.getStatus().url;
      if (!uri) throw new Error('No audio recording was created.');

      // Reset audio mode for normal playback
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });

      setDurationMs(Math.min(elapsed, maxDurationMs));
      setClipUri(uri);
    } catch (caught) {
      setError(interviewErrorMessage(caught, 'Could not stop recording.'));
    } finally {
      stopping.current = false;
    }
  }, [maxDurationMs, recorder, recorderState.isRecording]);

  // BP-08: `record({ forDuration })` stops natively at the limit, sometimes
  // before `durationMillis` reaches it, so the effect below never fires and
  // `stop()` returns early (not recording). Catch the fall from recording to
  // not-recording that nobody asked for, and keep the clip it produced.
  const wasRecording = useRef(false);
  useEffect(() => {
    const was = wasRecording.current;
    wasRecording.current = recorderState.isRecording;
    if (!was || recorderState.isRecording) return;
    if (stopping.current || stoppedByUser.current) {
      stoppedByUser.current = false; // stop() already kept the clip
      return;
    }
    const uri = recorder.uri || recorder.getStatus().url;
    if (!uri) {
      setError('The recording stopped and no audio was saved. Please record again.');
      return;
    }
    const elapsed = Date.now() - startedAt.current;
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    setDurationMs(Math.min(elapsed, maxDurationMs));
    setClipUri(uri);
  }, [maxDurationMs, recorder, recorderState.isRecording]);

  // Auto-stop when max duration reached
  useEffect(() => {
    if (recorderState.isRecording && recorderState.durationMillis >= maxDurationMs) {
      stop();
    }
  }, [maxDurationMs, recorderState.durationMillis, recorderState.isRecording, stop]);

  // Retake recording
  const retake = () => {
    setClipUri(null);
    setDurationMs(0);
    setError(null);
  };

  // Upload and send answer. `onStored` runs once the answer is safe, before
  // the next question is asked for: a video interview sends its photos then.
  const send = async (onStored?: (questionIndex: number) => void) => {
    if (!clipUri || !current || busy) return;
    if (durationMs < MIN_ANSWER_MS) {
      setError('Recording is too short to be an answer. Please record again.');
      return;
    }

    setBusy(true);
    setSaveStage('saving');
    setError(null);

    try {
      const ticket = await issueAnswerUpload(sessionId, current.index);
      if (durationMs > ticket.max_duration_ms) {
        throw new Error('Recording length exceeds the limit. Please record a shorter answer.');
      }

      const mimeType = Platform.OS === 'web' ? 'audio/webm' : 'audio/mp4';
      await putInterviewAudio(ticket, clipUri, mimeType);

      await completeInterviewAnswer(sessionId, current.index, durationMs);
    } catch (cause) {
      setError(interviewErrorMessage(cause, 'Could not save the answer. Please try again.'));
      setBusy(false);
      return;
    }
    setSavedThrough(current.index);
    onStored?.(current.index);

    // BP-09: the answer is stored from here on. Whatever happens next is
    // about the next question, never a reason to record this one again.
    setClipUri(null);
    setDurationMs(0);
    let nextError: string | null = null;
    try {
      if (current.index + 1 < totalQuestions) {
        setSaveStage('preparing');
        await getNextInterviewQuestion(sessionId);
      }
    } catch (cause) {
      nextError = `Your answer is saved. ${interviewErrorMessage(cause, 'The next question could not be loaded.')} Tap below to try again.`;
    }
    // Refresh so a stored answer is shown as stored even when the next
    // question failed: the screen then offers "get next question".
    await fetchSession();
    if (nextError) setError(nextError);
    setBusy(false);
  };

  const askForNext = async () => {
    try {
      setSaveStage('preparing');
      setBusy(true);
      await getNextInterviewQuestion(sessionId);
      await fetchSession();
    } catch {
      setError('Could not prepare the next question. Please retry.');
    } finally {
      setBusy(false);
    }
  };

  // Complete interview session
  const finish = async () => {
    setError(null);
    setFinishing(true);
    try {
      await completeInterviewSession(sessionId);
      router.replace({ pathname: '/interview-report', params: { sessionId } });
    } catch (caught) {
      setError(interviewErrorMessage(caught, 'Could not finish the interview. Please try again.'));
      await fetchSession();
    } finally {
      setFinishing(false);
    }
  };

  const leave = useCallback(() => {
    AppAlert.alert(
      'Leave this interview?',
      'Saved answers are safe. You will lose any unsaved recording. You can continue later from Mock Interview.',
      [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', onPress: () => router.dismissTo('/mock-interview') },
      ]
    );
  }, [router]);

  useEffect(() => {
    if (!session || isDone || Platform.OS === 'web') return;
    const back = BackHandler?.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => back?.remove();
  }, [session, isDone, leave]);

  const interrupted = useRef(false);
  useEffect(() => {
    if (!session || isDone) return;
    const sub = AppState?.addEventListener('change', (state) => {
      if (state === 'background') {
        interrupted.current = true;
        if (recorderState.isRecording) void stop();
      } else if (state === 'active' && interrupted.current) {
        interrupted.current = false;
        AppAlert.alert('Interview interrupted', 'Check your last answer before continuing. Only saved answers are available if you close the app.');
      }
    });
    return () => sub?.remove();
  }, [session, isDone, recorderState.isRecording, stop]);

  /** From here on this is an audio interview, whatever the server still says. */
  const dropCamera = useCallback(() => {
    cameraDropped.current = true;
    setSession((now) => (now ? { ...now, camera: null } : now));
  }, []);

  return {
    sessionId,
    session,
    loading,
    busy,
    saveStage,
    clipUri,
    durationMs,
    error,
    finishing,
    current,
    questionAudioOffered,
    savedCount,
    totalQuestions,
    allStored,
    isDone,
    maxDurationMs,
    isRecording: recorderState.isRecording,
    elapsedMs: recorderState.durationMillis,
    record,
    stop,
    retake,
    send,
    askForNext,
    finish,
    leave,
    dropCamera,
    reload: fetchSession,
  };
}

export type InterviewInProgress = ReturnType<typeof useInterviewSession>;
