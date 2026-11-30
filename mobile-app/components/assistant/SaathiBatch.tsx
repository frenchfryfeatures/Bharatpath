/**
 * "Apply to selected jobs" in BharatPath Saathi (app).
 *
 * The sequencing is `utils/applyBatch.ts` (the same file as the web's); this
 * is the chat's side of it. **Every answer is the candidate's own input** --
 * the model never sees the questions or the answers -- and applying is the
 * ordinary `POST /candidate/applications`.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ArrowLeft, Check, Info, ListChecks, ArrowCounterClockwise } from 'phosphor-react-native';

import {
  outcomeText,
  recoverBatch,
  runBatch,
  summarize,
  type AnswerRequest,
  type AnswerResponse,
  type BatchDeps,
  type BatchJob,
  type BatchJobState,
  type Outcome,
} from '@/utils/applyBatch';
import {
  answerProblem,
  carryOverAnswers,
  describeAnswer,
  problemMessage,
  screeningProblems,
  toSubmission,
  type ScreeningAnswers,
} from '@/utils/screening';
import {
  applyToJob,
  classifyApplyError,
  getJobDetail,
  PROFILE_REVIEW_MESSAGE,
  PROFILE_REVIEW_SUPPORT_ROUTE,
} from '@/services/api/jobs';
import { AppToast } from '@/components/feedback/AppToast';
import { router } from 'expo-router';
import { ScreeningQuestionField } from '@/components/jobs/ScreeningQuestionField';

export type BatchEntry =
  | { kind: 'batch-status'; text: string; tone: 'progress' | 'success' | 'warning' }
  | { kind: 'batch-ask'; token: number; request: AnswerRequest; position: string }
  | { kind: 'batch-summary'; jobs: BatchJob[]; outcomes: Record<string, Outcome> }
  | { kind: 'batch-recover'; jobs: BatchJob[]; outcomes: Record<string, Outcome> };

/** Job ids, titles and outcomes only -- never an answer. */
const STORAGE_KEY = 'bp.saathi.applyBatch.v1';
type SavedBatch = { jobs: BatchJob[]; outcomes: Record<string, Outcome> };

async function save(batch: SavedBatch | null) {
  try {
    if (batch) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(batch));
    else await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    // The batch still runs; it just cannot be recovered after a restart.
  }
}

async function load(): Promise<SavedBatch | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedBatch) : null;
    return parsed && Array.isArray(parsed.jobs) && parsed.jobs.length ? parsed : null;
  } catch {
    return null;
  }
}

async function loadJob(jobId: string): Promise<BatchJobState> {
  const job = await getJobDetail(jobId);
  return {
    applicationStage: job.application_stage ?? null,
    eligibility: job.eligibility,
    external: job.details?.application?.method === 'EXTERNAL',
    screening: job.screening ?? { version: '', questions: [] },
  };
}

export function useSaathiBatch(append: (entry: BatchEntry) => void) {
  const [running, setRunning] = useState(false);
  const [activeToken, setActiveToken] = useState<number | null>(null);
  const pending = useRef<{ token: number; resolve: (response: AnswerResponse) => void } | null>(null);
  const cancelled = useRef(false);
  const tokens = useRef(0);
  const position = useRef('');
  const runningRef = useRef(false);

  const answer = useCallback((token: number, response: AnswerResponse) => {
    if (pending.current?.token !== token) return;
    const { resolve } = pending.current;
    pending.current = null;
    setActiveToken(null);
    resolve(response);
  }, []);

  const start = useCallback(
    async (jobs: BatchJob[], settled: Record<string, Outcome> = {}) => {
      if (runningRef.current || jobs.length === 0) return;
      runningRef.current = true;
      cancelled.current = false;
      setRunning(true);
      let saved: SavedBatch = { jobs, outcomes: settled };
      await save(saved);
      const deps: BatchDeps = {
        loadJob,
        apply: async (jobId, submission) => {
          await applyToJob(jobId, submission as ReturnType<typeof toSubmission> | null);
        },
        classify: classifyApplyError,
        toSubmission: (screening, answers) => toSubmission(screening, answers),
        carryOver: (before, after, answers) => carryOverAnswers(before, after, answers),
        collectAnswers: (request) =>
          new Promise<AnswerResponse>((resolve) => {
            const token = ++tokens.current;
            pending.current = { token, resolve };
            setActiveToken(token);
            append({ kind: 'batch-ask', token, request, position: position.current });
          }),
      };
      let toldUnderReview = false;
      const outcomes = await runBatch(jobs, deps, {
        settled,
        isCancelled: () => cancelled.current,
        onStart: ({ index, total, job }) => {
          position.current = `Job ${index + 1} of ${total}`;
          append({
            kind: 'batch-status',
            tone: 'progress',
            text: `Applying to job ${index + 1} of ${total}: ${job.title}${job.employerName ? ` at ${job.employerName}` : ''}`,
          });
        },
        onOutcome: ({ job }, outcome) => {
          if (outcome.kind === 'under_review' && !toldUnderReview) {
            // Once per batch: every job after the first is held the same way.
            toldUnderReview = true;
            AppToast.errorWithAction(PROFILE_REVIEW_MESSAGE, {
              label: 'Contact support',
              onPress: () => router.push(PROFILE_REVIEW_SUPPORT_ROUTE as never),
            });
          }
          append({ kind: 'batch-status', tone: outcome.kind === 'applied' ? 'success' : 'warning', text: outcomeText(job, outcome) });
          saved = { jobs, outcomes: { ...saved.outcomes, [job.id]: outcome } };
          void save(saved);
        },
      });
      runningRef.current = false;
      setRunning(false);
      if (cancelled.current) return;
      await save(summarize(jobs, outcomes).failed.length ? { jobs, outcomes } : null);
      append({ kind: 'batch-summary', jobs, outcomes });
    },
    [append],
  );

  const cancel = useCallback(() => {
    cancelled.current = true;
    if (pending.current) answer(pending.current.token, { kind: 'skip' });
    void save(null);
  }, [answer]);

  // An interrupted batch: check with the server before offering to resume.
  const recovered = useRef(false);
  useEffect(() => {
    if (recovered.current) return;
    recovered.current = true;
    void (async () => {
      const saved = await load();
      if (!saved) return;
      const outcomes = await recoverBatch(saved.jobs, saved.outcomes, loadJob);
      await save({ jobs: saved.jobs, outcomes });
      append({ kind: 'batch-recover', jobs: saved.jobs, outcomes });
    })();
  }, [append]);

  const discard = useCallback(() => void save(null), []);

  return { running, activeToken, start, answer, cancel, discard };
}

// ---------------------------------------------------------------------------
// The chat's cards
// ---------------------------------------------------------------------------
export function SelectionBar({ count, running, onApply, onClear }: {
  count: number; running: boolean; onApply: () => void; onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <View style={styles.selectionBar}>
      <Text style={styles.selectionText} accessibilityLiveRegion="polite">
        {count} {count === 1 ? 'job' : 'jobs'} selected
      </Text>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" onPress={onClear} disabled={running} hitSlop={8}>
          <Text style={styles.clearText}>Clear</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Apply to ${count} selected jobs`} onPress={onApply} disabled={running} style={[styles.primary, running && styles.disabled]}>
          <ListChecks size={14} color="#FFFFFF" weight="bold" />
          <Text style={styles.primaryText}>Apply to selected jobs</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function BatchStatus({ entry }: { entry: Extract<BatchEntry, { kind: 'batch-status' }> }) {
  const success = entry.tone === 'success';
  const warning = entry.tone === 'warning';
  return (
    <View accessibilityLiveRegion="polite" style={[styles.status, success ? styles.statusSuccess : warning ? styles.statusWarning : styles.statusProgress]}>
      {success ? <Check size={13} color="#1F7A47" weight="bold" /> : warning ? <Info size={13} color="#8A5200" weight="bold" /> : <ListChecks size={13} color="#5F4DB2" weight="bold" />}
      <Text style={[styles.statusText, success ? { color: '#1F7A47' } : warning ? { color: '#8A5200' } : { color: '#5F4DB2' }]}>{entry.text}</Text>
    </View>
  );
}

/** A job's questions one at a time, then a review with Change on each. */
export function ScreeningChatStep({ entry, active, onAnswer }: {
  entry: Extract<BatchEntry, { kind: 'batch-ask' }>;
  active: boolean;
  onAnswer: (token: number, response: AnswerResponse) => void;
}) {
  const { request } = entry;
  const questions = request.screening.questions;
  const reviewing = request.reason !== 'first';
  const [answers, setAnswers] = useState<ScreeningAnswers>(request.answers);
  const [step, setStep] = useState(reviewing ? questions.length : 0);
  // Set by "Change" on the review: that one answer, then straight back.
  const [editingOne, setEditingOne] = useState(false);
  const advance = () => {
    if (editingOne) {
      setEditingOne(false);
      setStep(questions.length);
    } else {
      setStep(step + 1);
    }
  };
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'submitted' | 'skipped' | null>(null);
  const where = request.job.employerName ? `${request.job.title} at ${request.job.employerName}` : request.job.title;
  const live = active && !done;
  const current = questions[step];
  const blocking = screeningProblems(questions, answers);

  const finish = (response: AnswerResponse) => {
    setDone(response.kind === 'skip' ? 'skipped' : 'submitted');
    onAnswer(entry.token, response);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.position}>{entry.position.toUpperCase()}</Text>
      <Text style={styles.cardTitle}>{where}</Text>
      <Text style={styles.cardSub}>
        {request.reason === 'questions_changed'
          ? 'The employer updated their questions. Answers that still fit are kept; check the ones marked Updated.'
          : request.reason === 'answers_invalid'
            ? 'Some answers need another look before this can be sent.'
            : `This employer asks ${questions.length} ${questions.length === 1 ? 'question' : 'questions'}.`}
      </Text>

      {!reviewing && !editingOne && step > 0 && step < questions.length && (
        <View style={styles.transcript}>
          {questions.slice(0, step).map((question) => (
            <View key={question.id}>
              <Text style={styles.transcriptQ}>{question.question}</Text>
              <View style={styles.bubbleRow}><Text style={styles.bubble}>{describeAnswer(answers[question.id])}</Text></View>
            </View>
          ))}
        </View>
      )}

      {done ? (
        <Text style={styles.ended}>{done === 'skipped' ? 'Skipped.' : 'Answers sent with the application.'}</Text>
      ) : !live ? (
        <Text style={styles.ended}>This step has ended.</Text>
      ) : current ? (
        <View style={styles.stepBody}>
          <Text style={styles.counter}>Question {step + 1} of {questions.length}</Text>
          <ScreeningQuestionField
            key={current.id}
            question={current}
            value={answers[current.id]}
            highlighted={request.highlight.includes(current.id)}
            error={error ?? (request.problems[current.id] ? problemMessage(request.problems[current.id]) : null)}
            onChange={(value) => { setError(null); setAnswers({ ...answers, [current.id]: value }); }}
          />
          <View style={styles.actions}>
            {step > 0 && !editingOne && (
              <Pressable accessibilityRole="button" onPress={() => setStep(step - 1)} style={styles.chip}>
                <ArrowLeft size={13} color="#5F4DB2" weight="bold" /><Text style={styles.chipText}>Back</Text>
              </Pressable>
            )}
            {!current.mandatory && (
              <Pressable accessibilityRole="button" onPress={() => { setAnswers({ ...answers, [current.id]: null }); setError(null); advance(); }} style={styles.chip}>
                <Text style={styles.chipText}>Skip question</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const problem = answerProblem(current, answers[current.id]);
                if (problem) return setError(problemMessage(problem));
                setError(null);
                advance();
              }}
              style={styles.primary}
            >
              <Text style={styles.primaryText}>{editingOne ? 'Back to review' : step === questions.length - 1 ? 'Review answers' : 'Next'}</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.stepBody}>
          <Text style={styles.reviewTitle}>Review your answers</Text>
          {questions.map((question, index) => {
            const problem = blocking[question.id] ?? request.problems[question.id];
            return (
              <View key={question.id} style={[styles.reviewItem, !!problem && styles.reviewItemError]}>
                <View style={styles.reviewHead}>
                  <Text style={styles.reviewQ}>
                    {question.question}
                    {request.highlight.includes(question.id) ? <Text style={styles.updated}>  Updated</Text> : null}
                  </Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Change answer to: ${question.question}`} onPress={() => { setEditingOne(true); setStep(index); }} hitSlop={8}>
                    <Text style={styles.change}>Change</Text>
                  </Pressable>
                </View>
                <Text style={styles.reviewA}>{describeAnswer(answers[question.id], question.mandatory)}</Text>
                {problem ? <Text style={styles.problem}>{problemMessage(problem)}</Text> : null}
              </View>
            );
          })}
          <Pressable
            accessibilityRole="button"
            disabled={Object.keys(blocking).length > 0}
            onPress={() => finish({ kind: 'submit', answers })}
            style={[styles.primary, { alignSelf: 'flex-start' }, Object.keys(blocking).length > 0 && styles.disabled]}
          >
            <Check size={13} color="#FFFFFF" weight="bold" /><Text style={styles.primaryText}>Submit application</Text>
          </Pressable>
          {Object.keys(blocking).length > 0 && <Text style={styles.problem}>Answer the required questions to submit.</Text>}
        </View>
      )}

      {live && (
        <Pressable accessibilityRole="button" onPress={() => finish({ kind: 'skip' })} style={{ marginTop: 10 }} hitSlop={8}>
          <Text style={styles.skipJob}>Skip this job and continue</Text>
        </Pressable>
      )}
    </View>
  );
}

function SummaryList({ title, jobs }: { title: string; jobs: BatchJob[] }) {
  if (!jobs.length) return null;
  return (
    <View style={{ marginTop: 8 }}>
      <Text style={styles.summaryHead}>{title.toUpperCase()}</Text>
      {jobs.map((job) => (
        <Text key={job.id} style={styles.summaryItem}>{job.title}{job.employerName ? ` · ${job.employerName}` : ''}</Text>
      ))}
    </View>
  );
}

export function BatchSummary({ entry, running, recovering, onRetry, onDismiss }: {
  entry: Extract<BatchEntry, { kind: 'batch-summary' | 'batch-recover' }>;
  running: boolean;
  recovering?: boolean;
  onRetry: (jobs: BatchJob[], outcomes: Record<string, Outcome>) => void;
  onDismiss?: () => void;
}) {
  const [used, setUsed] = useState(false);
  const { applied, skipped, failed, notApplied } = summarize(entry.jobs, entry.outcomes);
  const unfinished = entry.jobs.filter((job) => !entry.outcomes[job.id]);
  const resumable = recovering ? failed.length + unfinished.length > 0 : failed.length > 0;
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{recovering ? 'Your last batch was interrupted' : 'Done applying to your selected jobs'}</Text>
      {recovering && <Text style={styles.cardSub}>We checked with BharatPath which applications went through.</Text>}
      <SummaryList title={`Applied (${applied.length})`} jobs={applied} />
      <SummaryList title={`Skipped (${skipped.length})`} jobs={skipped} />
      <SummaryList title={`Couldn't apply (${failed.length})`} jobs={failed} />
      <SummaryList title="Not applied" jobs={recovering ? notApplied.filter((job) => entry.outcomes[job.id]) : notApplied} />
      {recovering && <SummaryList title="Not started" jobs={unfinished} />}
      {resumable && !used && (
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={running} onPress={() => { setUsed(true); onRetry(entry.jobs, entry.outcomes); }} style={[styles.primary, running && styles.disabled]}>
            <ArrowCounterClockwise size={13} color="#FFFFFF" weight="bold" />
            <Text style={styles.primaryText}>{recovering ? 'Resume' : failed.length === 1 ? 'Retry the failed job' : 'Retry failed jobs'}</Text>
          </Pressable>
          {onDismiss && (
            <Pressable accessibilityRole="button" onPress={() => { setUsed(true); onDismiss(); }} style={styles.chip}>
              <Text style={styles.chipText}>Dismiss</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  selectionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: '#F4EFFB', borderColor: '#E2D8F3', borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 10 },
  selectionText: { fontSize: 12, fontWeight: '700', color: '#0A1931' },
  clearText: { fontSize: 12, fontWeight: '600', color: '#5F6B80' },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#5F4DB2', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, minHeight: 38 },
  primaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: '#E2D8F3', backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, minHeight: 38 },
  chipText: { color: '#5F4DB2', fontSize: 12, fontWeight: '700' },
  status: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, maxWidth: '94%', marginVertical: 4 },
  statusProgress: { backgroundColor: '#F4EFFB' },
  statusSuccess: { backgroundColor: '#E9F7EF' },
  statusWarning: { backgroundColor: '#FFF4E5' },
  statusText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
  card: { borderWidth: 1, borderColor: '#E2D8F3', backgroundColor: '#FFFFFF', borderRadius: 18, padding: 14, marginVertical: 6 },
  position: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: '#5F4DB2' },
  cardTitle: { marginTop: 3, fontSize: 14, fontWeight: '700', color: '#0A1931' },
  cardSub: { marginTop: 3, fontSize: 12, lineHeight: 17, color: '#5F6B80' },
  transcript: { marginTop: 10, gap: 8 },
  transcriptQ: { fontSize: 12, color: '#3A4761' },
  bubbleRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 },
  bubble: { backgroundColor: '#5F4DB2', color: '#FFFFFF', fontSize: 12, borderRadius: 14, borderBottomRightRadius: 4, paddingHorizontal: 10, paddingVertical: 6, overflow: 'hidden' },
  ended: { marginTop: 10, fontSize: 12, fontWeight: '600', color: '#5F6B80' },
  stepBody: { marginTop: 12, gap: 10 },
  counter: { fontSize: 11, fontWeight: '600', color: '#7C8596' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 },
  reviewTitle: { fontSize: 13, fontWeight: '700', color: '#0A1931' },
  reviewItem: { borderWidth: 1, borderColor: '#EEE9F3', borderRadius: 12, padding: 10 },
  reviewItemError: { borderColor: '#E9C7BF', backgroundColor: '#FFF5F2' },
  reviewHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  reviewQ: { flex: 1, fontSize: 12, color: '#3A4761' },
  updated: { color: '#9A5B00', fontWeight: '700', fontSize: 11 },
  change: { fontSize: 12, fontWeight: '700', color: '#5F4DB2' },
  reviewA: { marginTop: 4, fontSize: 13, fontWeight: '600', color: '#0A1931' },
  problem: { marginTop: 4, fontSize: 11, fontWeight: '700', color: '#B42318' },
  skipJob: { fontSize: 12, fontWeight: '600', color: '#5F6B80', textDecorationLine: 'underline' },
  summaryHead: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: '#7C8596' },
  summaryItem: { marginTop: 2, fontSize: 12, color: '#26334B' },
});
