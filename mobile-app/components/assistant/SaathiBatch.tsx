/**
 * "Apply to selected jobs" in BharatPath Saathi (app).
 *
 * The sequencing is `utils/applyBatch.ts` (the same file as the web's); this
 * is the chat's side of it. **Every answer is the candidate's own input** --
 * the model never sees the questions or the answers -- and applying is the
 * ordinary `POST /candidate/applications`.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCurrentSession } from '@/services/api/auth';
import { LEGACY_STORAGE_KEY, STORAGE_KEY } from '@/services/storage/saathiBatch';
import {
  ArrowLeft,
  ArrowRight,
  ArrowCounterClockwise,
  Check,
  Info,
  ListChecks,
} from 'phosphor-react-native';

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
} from '@/services/api/jobs';
import { isSubscriptionRequiredError } from '@/services/api/courses';
import { AppToast } from '@/components/feedback/AppToast';
import { ScreeningQuestionField } from '@/components/jobs/ScreeningQuestionField';

export { forgetSaathiBatch } from '@/services/storage/saathiBatch';

export interface BatchJobCardInfo extends BatchJob {
  location?: string | null;
  workMode?: string | null;
}

export type BatchEntry =
  | {
      kind: 'batch-job';
      stepKey: string;
      job: BatchJobCardInfo;
      index: number;
      total: number;
      status: { phase: 'applying' } | { phase: 'done'; outcome: Outcome };
    }
  | { kind: 'batch-ask'; token: number; request: AnswerRequest; position: string }
  | { kind: 'batch-summary'; jobs: BatchJob[]; outcomes: Record<string, Outcome>; membershipEnded: boolean }
  | { kind: 'batch-recover'; jobs: BatchJob[]; outcomes: Record<string, Outcome> };

/**
 * Job ids, titles and outcomes only -- never an answer -- and whose they are
 * (BP-02). The key is one per installation, so a batch carries its owner and
 * is read back only by that account: student B on a shared phone used to be
 * shown student A's interrupted batch, A's applications marked as B's.
 */
type SavedBatch = { jobs: BatchJob[]; outcomes: Record<string, Outcome> };
type StoredBatch = SavedBatch & { owner: string };

async function currentUserId(): Promise<string | null> {
  return (await getCurrentSession())?.userId ?? null;
}

async function save(batch: SavedBatch | null, owner: string | null) {
  try {
    // A batch still running when its account signed out must not write
    // itself back for whoever signs in next.
    if (batch && owner && owner === (await currentUserId())) {
      const stored: StoredBatch = { ...batch, owner };
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } else if (!batch) {
      await AsyncStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // The batch still runs; it just cannot be recovered after a restart.
  }
}

async function load(owner: string | null): Promise<SavedBatch | null> {
  try {
    await AsyncStorage.removeItem(LEGACY_STORAGE_KEY); // unowned: never trusted
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredBatch) : null;
    if (!parsed || !owner || parsed.owner !== owner) {
      if (parsed) await AsyncStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return Array.isArray(parsed.jobs) && parsed.jobs.length ? { jobs: parsed.jobs, outcomes: parsed.outcomes ?? {} } : null;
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

/** `onSupport` leaves the chat for the support page: the chat is a window over it. */
export function useSaathiBatch(upsert: (entry: BatchEntry) => void, onSupport: () => void) {
  const [running, setRunning] = useState(false);
  const [applyingJobId, setApplyingJobId] = useState<string | null>(null);
  const [settledOutcomes, setSettledOutcomes] = useState<Record<string, Outcome>>({});
  const [activeToken, setActiveToken] = useState<number | null>(null);
  const pending = useRef<{ token: number; resolve: (response: AnswerResponse) => void } | null>(null);
  const cancelled = useRef(false);
  const tokens = useRef(0);
  const runs = useRef(0);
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
    async (jobs: BatchJobCardInfo[], settled: Record<string, Outcome> = {}) => {
      if (runningRef.current || jobs.length === 0) return;
      runningRef.current = true;
      cancelled.current = false;
      setRunning(true);
      const runId = ++runs.current;
      const owner = await currentUserId();
      const metaById = new Map<string, BatchJobCardInfo>(jobs.map((j) => [j.id, j]));
      let saved: SavedBatch = { jobs, outcomes: settled };
      await save(saved, owner);
      let membershipEnded = false;
      const deps: BatchDeps = {
        loadJob,
        apply: async (jobId, submission) => {
          await applyToJob(jobId, submission as ReturnType<typeof toSubmission> | null);
        },
        classify: (error) => {
          if (isSubscriptionRequiredError(error)) membershipEnded = true;
          return classifyApplyError(error);
        },
        toSubmission: (screening, answers) => toSubmission(screening, answers),
        carryOver: (before, after, answers) => carryOverAnswers(before, after, answers),
        collectAnswers: (request) =>
          new Promise<AnswerResponse>((resolve) => {
            const token = ++tokens.current;
            pending.current = { token, resolve };
            setActiveToken(token);
            upsert({ kind: 'batch-ask', token, request, position: position.current });
          }),
      };
      let toldUnderReview = false;
      const outcomes = await runBatch(jobs, deps, {
        settled,
        isCancelled: () => cancelled.current,
        onStart: ({ index, total, job }) => {
          position.current = `Job ${index + 1} of ${total}`;
          setApplyingJobId(job.id);
          upsert({
            kind: 'batch-job',
            stepKey: `${runId}:${job.id}`,
            job: metaById.get(job.id) ?? job,
            index,
            total,
            status: { phase: 'applying' },
          });
        },
        onOutcome: ({ index, total, job }, outcome) => {
          setApplyingJobId((curr) => (curr === job.id ? null : curr));
          setSettledOutcomes((prev) => ({ ...prev, [job.id]: outcome }));
          if (outcome.kind === 'under_review' && !toldUnderReview) {
            // Once per batch: every job after the first is held the same way.
            toldUnderReview = true;
            AppToast.errorWithAction(PROFILE_REVIEW_MESSAGE, { label: 'Contact support', onPress: onSupport });
          }
          upsert({
            kind: 'batch-job',
            stepKey: `${runId}:${job.id}`,
            job: metaById.get(job.id) ?? job,
            index,
            total,
            status: { phase: 'done', outcome },
          });
          saved = { jobs, outcomes: { ...saved.outcomes, [job.id]: outcome } };
          void save(saved, owner);
        },
      });
      setApplyingJobId(null);
      runningRef.current = false;
      setRunning(false);
      if (cancelled.current) return;
      await save(summarize(jobs, outcomes).failed.length ? { jobs, outcomes } : null, owner);
      upsert({ kind: 'batch-summary', jobs, outcomes, membershipEnded });
    },
    [upsert, onSupport],
  );

  const cancel = useCallback(() => {
    cancelled.current = true;
    setApplyingJobId(null);
    if (pending.current) answer(pending.current.token, { kind: 'skip' });
    void save(null, null);
  }, [answer]);

  const reset = useCallback(() => {
    cancelled.current = true;
    setApplyingJobId(null);
    setSettledOutcomes({});
    if (pending.current) answer(pending.current.token, { kind: 'skip' });
    void save(null, null);
  }, [answer]);

  // Leaving the chat (a sign-out included) stops a running batch: its next
  // apply must not go out under whoever is signed in by then.
  useEffect(() => () => {
    cancelled.current = true;
    if (pending.current) pending.current.resolve({ kind: 'skip' });
    pending.current = null;
  }, []);

  // An interrupted batch: check with the server before offering to resume.
  const recovered = useRef(false);
  useEffect(() => {
    if (recovered.current) return;
    recovered.current = true;
    void (async () => {
      const owner = await currentUserId();
      const saved = await load(owner);
      if (!saved) return;
      const outcomes = await recoverBatch(saved.jobs, saved.outcomes, loadJob);
      setSettledOutcomes((prev) => ({ ...outcomes, ...prev }));
      await save({ jobs: saved.jobs, outcomes }, owner);
      upsert({ kind: 'batch-recover', jobs: saved.jobs, outcomes });
    })();
  }, [upsert]);

  const discard = useCallback(() => void save(null, null), []);

  return {
    running,
    applyingJobId,
    settledOutcomes,
    activeToken,
    start,
    answer,
    cancel,
    reset,
    discard,
  };
}

// ---------------------------------------------------------------------------
// The chat's cards
// ---------------------------------------------------------------------------
export function SelectionBar({
  count,
  running,
  onApply,
  onClear,
}: {
  count: number;
  running: boolean;
  onApply: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <View style={styles.selectionActionsRow} accessibilityLiveRegion="polite">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Clear selected jobs"
        onPress={onClear}
        disabled={running}
        style={({ pressed }) => [
          styles.clearButton,
          pressed && styles.clearButtonPressed,
          running && styles.disabled,
        ]}
      >
        <Text style={styles.clearButtonText}>Clear</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Apply to ${count} selected jobs`}
        onPress={onApply}
        disabled={running}
        style={({ pressed }) => [
          styles.applySelectedButton,
          pressed && styles.applySelectedPressed,
          running && styles.disabled,
        ]}
      >
        <ListChecks size={15} color="#FFFFFF" weight="bold" />
        <Text style={styles.applySelectedText}>Apply to selected jobs</Text>
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>{count}</Text>
        </View>
      </Pressable>
    </View>
  );
}

export function BatchJobStatusCard({
  entry,
  onOpenJob,
}: {
  entry: Extract<BatchEntry, { kind: 'batch-job' }>;
  onOpenJob?: (jobId: string) => void;
}) {
  const { job, index, total, status } = entry;

  if (status.phase === 'applying') {
    return (
      <Pressable
        accessibilityLiveRegion="polite"
        onPress={onOpenJob ? () => onOpenJob(job.id) : undefined}
        style={({ pressed }) => [styles.applyingJobCard, pressed && onOpenJob && styles.jobCardPressed]}
      >
        <View style={styles.jobCardTop}>
          <View style={styles.spinnerSlot}>
            <ActivityIndicator size="small" color="#5F4DB2" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.jobCardTitle} numberOfLines={1}>
              {job.title}
            </Text>
            <Text style={styles.jobCardSub} numberOfLines={1}>
              {job.employerName || 'Employer'}
              {job.location ? ` · ${job.location}` : ''}
            </Text>
          </View>
          {onOpenJob ? <ArrowRight size={15} color="#5F4DB2" weight="bold" /> : null}
        </View>
        <View style={styles.jobMetaRow}>
          {!!job.workMode && (
            <View style={styles.metaBadge}>
              <Text style={styles.metaBadgeText}>{job.workMode}</Text>
            </View>
          )}
          <View style={styles.applyingBadge}>
            <Text style={styles.applyingBadgeText}>
              Applying ({index + 1} of {total})…
            </Text>
          </View>
        </View>
      </Pressable>
    );
  }

  const { outcome } = status;
  if (outcome.kind === 'applied') {
    return (
      <Pressable
        accessibilityLiveRegion="polite"
        onPress={onOpenJob ? () => onOpenJob(job.id) : undefined}
        style={({ pressed }) => [styles.appliedCard, pressed && onOpenJob && { opacity: 0.9 }]}
      >
        <View style={styles.appliedSlot}>
          <Check size={14} color="#1F6B45" weight="bold" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.appliedTitle} numberOfLines={2}>
            Applied to {job.title}
          </Text>
          {!!job.employerName && (
            <Text style={styles.appliedSub} numberOfLines={1}>
              {job.employerName}
            </Text>
          )}
        </View>
      </Pressable>
    );
  }

  return (
    <View accessibilityLiveRegion="polite" style={styles.warningCard}>
      <View style={styles.warningSlot}>
        <Info size={14} color="#8A5200" weight="bold" />
      </View>
      <Text style={styles.warningText}>{outcomeText(job, outcome)}</Text>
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

export function BatchSummary({
  entry,
  running,
  recovering,
  onRetry,
  onSeePlans,
  onDismiss,
  onViewJobsLeft,
  onSuggestion,
}: {
  entry: Extract<BatchEntry, { kind: 'batch-summary' | 'batch-recover' }>;
  running: boolean;
  recovering?: boolean;
  onRetry: (jobs: BatchJob[], outcomes: Record<string, Outcome>) => void;
  onSeePlans?: () => void;
  onDismiss?: () => void;
  onViewJobsLeft?: () => void;
  onSuggestion?: (prompt: string) => void;
}) {
  const [used, setUsed] = useState(false);
  const { skipped, failed, notApplied } = summarize(entry.jobs, entry.outcomes);
  const unfinished = entry.jobs.filter((job) => !entry.outcomes[job.id]);
  const resumable = recovering ? failed.length + unfinished.length > 0 : failed.length > 0;

  return (
    <View style={styles.summaryBlock}>
      {(recovering || resumable) && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            {recovering ? 'Your last batch was interrupted' : 'Some applications could not be sent'}
          </Text>
          {recovering && (
            <Text style={styles.cardSub}>We checked with BharatPath which applications went through.</Text>
          )}
          <SummaryList title={`Skipped (${skipped.length})`} jobs={skipped} />
          <SummaryList title={`Couldn't apply (${failed.length})`} jobs={failed} />
          <SummaryList title="Not applied" jobs={recovering ? notApplied.filter((job) => entry.outcomes[job.id]) : notApplied} />
          {recovering && <SummaryList title="Not started" jobs={unfinished} />}
          {resumable && !used && (
            <View style={styles.actions}>
              {entry.kind === 'batch-summary' && entry.membershipEnded ? (
                <Pressable accessibilityRole="button" onPress={onSeePlans} style={styles.primary}>
                  <Text style={styles.primaryText}>See membership plans</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={running}
                  onPress={() => {
                    setUsed(true);
                    onRetry(entry.jobs, entry.outcomes);
                  }}
                  style={[styles.primary, running && styles.disabled]}
                >
                  <ArrowCounterClockwise size={13} color="#FFFFFF" weight="bold" />
                  <Text style={styles.primaryText}>
                    {recovering ? 'Resume' : failed.length === 1 ? 'Retry the failed job' : 'Retry failed jobs'}
                  </Text>
                </Pressable>
              )}
              {onDismiss && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setUsed(true);
                    onDismiss();
                  }}
                  style={styles.chip}
                >
                  <Text style={styles.chipText}>Dismiss</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      )}

      {!recovering && (onViewJobsLeft || onSuggestion) && (
        <View style={styles.suggestionsRow}>
          {onViewJobsLeft && (
            <Pressable
              accessibilityRole="button"
              disabled={running}
              onPress={onViewJobsLeft}
              style={({ pressed }) => [styles.suggestionChip, pressed && styles.suggestionChipPressed]}
            >
              <Text style={styles.suggestionText}>View jobs left</Text>
            </Pressable>
          )}
          {onSuggestion && (
            <>
              <Pressable
                accessibilityRole="button"
                disabled={running}
                onPress={() => onSuggestion('Show more jobs')}
                style={({ pressed }) => [styles.suggestionChip, pressed && styles.suggestionChipPressed]}
              >
                <Text style={styles.suggestionText}>More jobs</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={running}
                onPress={() => onSuggestion('Remote jobs')}
                style={({ pressed }) => [styles.suggestionChip, pressed && styles.suggestionChipPressed]}
              >
                <Text style={styles.suggestionText}>Remote jobs</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={running}
                onPress={() => onSuggestion('Where are my applications?')}
                style={({ pressed }) => [styles.suggestionChip, pressed && styles.suggestionChipPressed]}
              >
                <Text style={styles.suggestionText}>My applications</Text>
              </Pressable>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  selectionActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  clearButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DCD4EB',
    backgroundColor: '#F8F5FC',
    paddingHorizontal: 18,
    minHeight: 44,
  },
  clearButtonPressed: {
    backgroundColor: '#EFE9F8',
  },
  clearButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#3A4761',
  },
  applySelectedButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5F4DB2',
    borderRadius: 14,
    paddingHorizontal: 16,
    minHeight: 44,
    shadowColor: '#5F4DB2',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 2,
  },
  applySelectedPressed: {
    backgroundColor: '#4F3E9E',
  },
  applySelectedText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    color: '#FFFFFF',
  },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#5F4DB2',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 38,
  },
  primaryText: {
    fontFamily: 'GeneralSans-Bold',
    color: '#FFFFFF',
    fontSize: 12,
  },
  disabled: { opacity: 0.5 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#E2D8F3',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
  },
  chipText: {
    fontFamily: 'GeneralSans-Bold',
    color: '#5F4DB2',
    fontSize: 12,
  },
  applyingJobCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DCD4EB',
    padding: 12,
    gap: 8,
  },
  jobCardPressed: {
    backgroundColor: '#FAF8FC',
    borderColor: '#C9BEEB',
  },
  jobCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  spinnerSlot: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  jobCardTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 17,
    color: '#0A1931',
  },
  jobCardSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 15,
    color: '#647087',
    marginTop: 2,
  },
  jobMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaBadge: {
    backgroundColor: '#F7F4EC',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E7E0D4',
  },
  metaBadgeText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    lineHeight: 14,
    color: '#526078',
  },
  applyingBadge: {
    backgroundColor: '#F1EAF7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  applyingBadgeText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 10,
    color: '#5F4DB2',
  },
  appliedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ECF8F1',
    borderWidth: 1,
    borderColor: '#C5E4D3',
    borderRadius: 16,
    padding: 12,
  },
  appliedSlot: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#D4EFE0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  appliedTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 17,
    color: '#145334',
  },
  appliedSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 15,
    color: '#2E6F4E',
    marginTop: 1,
  },
  warningCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFF7EB',
    borderWidth: 1,
    borderColor: '#F0DEC2',
    borderRadius: 16,
    padding: 12,
  },
  warningSlot: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#FBE8C8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 17,
    color: '#8A5200',
  },
  summaryBlock: {
    gap: 8,
  },
  suggestionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  suggestionChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    shadowColor: '#0A1931',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  suggestionChipPressed: {
    backgroundColor: '#F8F5FC',
    borderColor: '#C9BEEB',
  },
  suggestionText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 15,
    color: '#5F4DB2',
  },
  card: {
    borderWidth: 1,
    borderColor: '#E2D8F3',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
  },
  position: { fontFamily: 'GeneralSans-Bold', fontSize: 10, letterSpacing: 1.2, color: '#5F4DB2' },
  cardTitle: { marginTop: 3, fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: '#0A1931' },
  cardSub: { marginTop: 3, fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 17, color: '#5F6B80' },
  transcript: { marginTop: 10, gap: 8 },
  transcriptQ: { fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#3A4761' },
  bubbleRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 },
  bubble: { backgroundColor: '#5F4DB2', color: '#FFFFFF', fontFamily: 'GeneralSans-Medium', fontSize: 12, borderRadius: 14, borderBottomRightRadius: 4, paddingHorizontal: 10, paddingVertical: 6, overflow: 'hidden' },
  ended: { marginTop: 10, fontFamily: 'GeneralSans-Semibold', fontSize: 12, color: '#5F6B80' },
  stepBody: { marginTop: 12, gap: 10 },
  counter: { fontFamily: 'GeneralSans-Semibold', fontSize: 11, color: '#7C8596' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 },
  reviewTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, color: '#0A1931' },
  reviewItem: { borderWidth: 1, borderColor: '#EEE9F3', borderRadius: 12, padding: 10 },
  reviewItemError: { borderColor: '#E9C7BF', backgroundColor: '#FFF5F2' },
  reviewHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  reviewQ: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#3A4761' },
  updated: { color: '#9A5B00', fontFamily: 'GeneralSans-Bold', fontSize: 11 },
  change: { fontFamily: 'GeneralSans-Bold', fontSize: 12, color: '#5F4DB2' },
  reviewA: { marginTop: 4, fontFamily: 'GeneralSans-Semibold', fontSize: 13, color: '#0A1931' },
  problem: { marginTop: 4, fontFamily: 'GeneralSans-Bold', fontSize: 11, color: '#B42318' },
  skipJob: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, color: '#5F6B80', textDecorationLine: 'underline' },
  summaryHead: { fontFamily: 'GeneralSans-Bold', fontSize: 10, letterSpacing: 0.8, color: '#7C8596' },
  summaryItem: { marginTop: 2, fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#26334B' },
});
