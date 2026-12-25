/**
 * One question of an employer's interview, over the student's own camera or, for
 * audio, over rings that answer to their voice.
 *
 * There is one way on: read, answer once, next. No retake, no pause, and nothing
 * is said about how they look or sound: that is for practice interviews.
 */
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Microphone, WarningCircle, X } from 'phosphor-react-native';
import { CameraFrame } from '@/components/interview/CameraFrame';
import { GlassBrand } from '@/components/interview/GlassBrand';
import { GlassButton } from '@/components/interview/GlassButton';
import { Glass, GlassPanel } from '@/components/interview/GlassPanel';
import { QuestionAudioPlayer } from '@/components/interview/QuestionAudioPlayer';
import type { RunningInterview } from '@/hooks/useAiInterviewRun';
import { getQuestionVoice, type MyAiInterview } from '@/services/api/aiInterviews';
import type { RunView } from '@/utils/interviewRun';
import { company, type InterviewKind } from '@/utils/interviewWords';
import { TimeRing } from './TimeRing';
import { VoiceRings } from './VoiceRings';

const HURRY_MS = 30_000;
/** Under this height everything is drawn smaller. */
const SHORT_PHONE = 720;
/** Characters. A longer question is set smaller, to cover less of the face. */
const LONG_QUESTION = 90;

export function QuestionStage({ run, interview, kind, level, onLeave }: {
  run: RunningInterview;
  interview: MyAiInterview;
  kind: InterviewKind;
  level: () => number | undefined;
  onLeave: () => void;
}) {
  const { height } = useWindowDimensions();
  const short = height < SHORT_PHONE;
  const { view, leftMs, wholeMs } = run;
  const { question, stored } = view;
  const total = interview.questions_total;
  const answering = view.phase === 'answering';
  const hurry = answering && leftMs < HURRY_MS;
  const again = view.redo ? 'Your answer to this question could not be used. Please answer it once more.' : run.notice;

  return (
    <>
      <View style={styles.top}>
        <GlassBrand />
        <View style={styles.progress} accessible accessibilityLabel={`${stored} of ${total} answers sent`}>
          {Array.from({ length: total }, (_, index) => (
            <View key={index} style={[
              styles.segment,
              index < stored + view.unsent.length && styles.segmentDone,
              index === question?.index && styles.segmentNow,
            ]} />
          ))}
        </View>
        <GlassPanel radius={22} style={styles.pill}>
          <View style={[styles.dot, answering && styles.dotRecording]} />
          <Text style={styles.pillText} maxFontSizeMultiplier={1.2}>
            {answering ? 'Recording' : kind === 'VIDEO' ? 'Camera on' : 'Microphone on'}
          </Text>
        </GlassPanel>
        <Pressable onPress={onLeave} accessibilityRole="button" accessibilityLabel="Leave the interview" hitSlop={4}>
          <GlassPanel radius={22} style={styles.round}><X size={18} color={Glass.text} weight="bold" /></GlassPanel>
        </Pressable>
      </View>

      {question ? (
        <GlassPanel style={[styles.question, short && styles.questionShort]}>
          <View style={styles.questionTop}>
            <Text style={styles.questionLabel}>Question {question.index + 1} of {total}</Text>
            {run.speaking ? (
              <QuestionAudioPlayer key={view.turn} sessionId={interview.id} index={question.index} glass
                load={getQuestionVoice} keepMicrophone={kind === 'VIDEO'} />
            ) : null}
          </View>
          {again ? (
            <View style={styles.row} accessibilityRole="alert">
              <WarningCircle size={18} color={Glass.amber} weight="fill" />
              <Text style={styles.warning}>{again}</Text>
            </View>
          ) : null}
          <ScrollView style={{ maxHeight: Math.round(height * (short ? 0.2 : 0.28)) }} showsVerticalScrollIndicator={false}>
            <Text accessibilityRole="header"
              style={[styles.questionText, question.prompt.length > LONG_QUESTION && styles.questionLong, short && styles.questionTextShort]}>
              {question.prompt}
            </Text>
          </ScrollView>
        </GlassPanel>
      ) : null}

      {kind === 'VIDEO' ? <CameraFrame /> : (
        <View style={styles.voice}>
          <VoiceRings level={level} size={short ? 104 : 136}><Microphone size={short ? 32 : 42} color={Glass.text} weight="fill" /></VoiceRings>
        </View>
      )}

      <GlassPanel style={[styles.dock, short && styles.dockShort]}>
        {question ? (
          <>
            <View style={styles.now}>
              <TimeRing leftMs={leftMs} wholeMs={wholeMs} color={hurry ? Glass.amber : answering ? Glass.coral : Glass.lilac} />
              <View style={styles.nowWords} accessibilityLiveRegion="polite">
                <Text style={styles.title}>{answering ? 'Recording your answer' : 'Read the question'}</Text>
                <Text style={[styles.body, hurry && styles.hurry]}>
                  {hurry ? 'Less than 30 seconds left.'
                    : answering ? 'The next question comes when you finish or the time runs out.'
                    : 'Recording starts by itself when the time is up.'}
                </Text>
              </View>
            </View>
            <GlassButton
              label={answering ? 'I have finished' : 'Start answering now'}
              busy={answering && !run.canFinish}
              onPress={() => (answering ? run.finish() : void run.startNow())}
            />
          </>
        ) : (
          <View style={styles.wait} accessibilityLiveRegion="polite">
            <ActivityIndicator color={Glass.text} />
            {view.phase === 'sending' ? (
              <>
                <Text style={[styles.title, styles.centred]}>
                  Sending your last {view.unsent.length === 1 ? 'answer' : 'answers'} to {company(interview)}
                </Text>
                <Text style={[styles.body, styles.centred]}>Keep the app open until it is done.</Text>
              </>
            ) : (
              <Text style={[styles.title, styles.centred]}>
                {stored + view.unsent.length === 0 ? 'Preparing your first question' : 'Preparing your next question'}
              </Text>
            )}
          </View>
        )}
        <Delivery view={view} />
      </GlassPanel>
    </>
  );
}

/** Whether what they have recorded has left this phone. */
function Delivery({ view }: { view: RunView }) {
  const answers = view.unsent.map((index) => index + 1).join(' and ');
  if (view.waiting) {
    return (
      <View style={[styles.row, styles.delivery]} accessibilityLiveRegion="polite">
        <WarningCircle size={18} color={Glass.amber} weight="fill" />
        <Text style={styles.warning}>
          {view.unsent.length
            ? `Answer ${answers} has not reached us yet. It is safe on this phone and we keep trying. Check your internet connection and keep the app open.`
            : 'This is taking longer than usual. We keep trying. Check your internet connection.'}
        </Text>
      </View>
    );
  }
  if (!view.unsent.length || view.phase === 'sending') return null;
  return <Text style={[styles.body, styles.delivery]}>Sending answer {answers}</Text>;
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  progress: { flex: 1, flexDirection: 'row', gap: 5 },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.28)' },
  segmentDone: { backgroundColor: Glass.lilac },
  segmentNow: { backgroundColor: Glass.text },
  pill: { height: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  pillText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Glass.text },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#6FE3A5' },
  dotRecording: { backgroundColor: Glass.coral },
  question: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, gap: 10 },
  questionShort: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14, gap: 4 },
  questionTop: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  questionLabel: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Glass.quiet },
  questionText: { fontFamily: 'GeneralSans-Semibold', fontSize: 22, lineHeight: 30, letterSpacing: -0.2, color: Glass.text },
  questionLong: { fontSize: 19, lineHeight: 26, letterSpacing: -0.1 },
  questionTextShort: { fontSize: 17, lineHeight: 23, letterSpacing: 0 },
  voice: { flex: 1, minHeight: 170, alignItems: 'center', justifyContent: 'center' },
  dock: { padding: 16, gap: 14 },
  dockShort: { padding: 12, gap: 10 },
  now: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  nowWords: { flex: 1, gap: 2 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Glass.text },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Glass.quiet },
  hurry: { fontFamily: 'GeneralSans-Medium', color: Glass.amber },
  centred: { textAlign: 'center' },
  wait: { minHeight: 96, alignItems: 'center', justifyContent: 'center', gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  warning: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Glass.amber },
  delivery: { borderTopWidth: 1, borderTopColor: Glass.line, paddingTop: 12 },
});
