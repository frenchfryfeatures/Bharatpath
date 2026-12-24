import { RankedItem } from '@/components/jobs/RankedItem';
import { BrandWordmark } from "@/components/BrandWordmark";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppModal as Modal } from '@/components/layout/AppModal';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  ScrollView,
  Platform,
  ActivityIndicator,
  Keyboard,
  type LayoutChangeEvent,
} from 'react-native';
import { KeyboardAvoidingView, KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Sparkle,
  ArrowRight,
  ArrowUp,
  X,
  ArrowCounterClockwise,
  Briefcase,
  MapPin,
  ListChecks,
  Check,
  ShieldCheck,
  Building,
} from 'phosphor-react-native';
import {
  sendAssistantMessage,
  type AssistantReply,
  type AssistantTurn,
  type AssistantReplyJob,
  type AssistantReplyApplication,
} from '@/services/api/assistant';
import { rankingEvent, applyToJob, applyErrorMessage, classifyApplyError, PROFILE_REVIEW_SUPPORT_ROUTE } from '@/services/api/jobs';
import { isSubscriptionRequiredError } from '@/services/api/courses';
import { HeartbeatThinking } from '@/components/feedback/HeartbeatThinking';
import { TypewriterText } from '@/components/feedback/TypewriterText';
import { hasActiveApplication } from '@/utils/applyBatch';
import { characters } from '@/utils/helpers';
import { SCORE_NEEDED_LABEL } from '@/screens/score/score-view';
import {
  BatchJobStatusCard,
  BatchSummary,
  ScreeningChatStep,
  SelectionBar,
  useSaathiBatch,
  type BatchEntry,
  type BatchJobCardInfo,
} from './SaathiBatch';

type ChatEntry =
  | { id: number; kind: 'user'; text: string }
  | { id: number; kind: 'note'; text: string }
  | { id: number; kind: 'assistant'; response: AssistantReply }
  | ({ id: number } & BatchEntry);

/** The server's limit. A longer message stays in the box, uncut, until it is shortened. */
const MAX_MESSAGE_CHARS = 1_000;

const STARTERS = [
  {
    title: 'Find my best matches',
    description: 'Jobs that suit your profile & skills',
    prompt: 'Jobs that suit my profile',
    icon: Sparkle,
  },
  {
    title: 'Explore remote jobs',
    description: 'Open jobs you can do from home',
    prompt: 'Remote jobs',
    icon: MapPin,
  },
  {
    title: 'Track my applications',
    description: 'See where your applications stand',
    prompt: 'Where are my applications?',
    icon: ListChecks,
  },
];

type AssistantModalProps = {
  visible: boolean;
  onClose: () => void;
};

function AssistantModalWindow({ children, visible, onClose }: React.PropsWithChildren<AssistantModalProps>) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
    >
      <KeyboardProvider
        statusBarTranslucent={Platform.OS === 'android'}
        navigationBarTranslucent={Platform.OS === 'android'}
        preload={false}
      >
        {children}
      </KeyboardProvider>
    </Modal>
  );
}

export function CareerAssistantModal({ visible, onClose }: AssistantModalProps) {
  const router = useRouter();
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; message: string; membership?: boolean } | null>(null);
  const [appliedJobs, setAppliedJobs] = useState<Record<string, 'loading' | 'done' | 'error' | 'membership'>>({});
  const [applyErrors, setApplyErrors] = useState<Record<string, string>>({});

  const stateRef = useRef<string | undefined>(undefined);
  const historyRef = useRef<AssistantTurn[]>([]);
  const nextId = useRef(0);
  // Jobs ticked for "Apply to selected jobs"; the batch runs in the order
  // the jobs are shown in the chat.
  const [selected, setSelected] = useState<string[]>([]);
  const upsertBatch = useCallback((entry: BatchEntry) => {
    setEntries((prev) => {
      if (entry.kind === 'batch-job') {
        const idx = prev.findIndex(
          (item) => item.kind === 'batch-job' && item.stepKey === entry.stepKey,
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { id: prev[idx].id, ...entry };
          return next;
        }
      }
      return [...prev, { id: ++nextId.current, ...entry }];
    });
  }, []);
  const openSupport = useCallback(() => {
    onClose();
    router.push(PROFILE_REVIEW_SUPPORT_ROUTE as never);
  }, [onClose, router]);
  const batch = useSaathiBatch(upsertBatch, openSupport);
  const toggleSelected = (jobId: string) =>
    setSelected((prev) => {
      if (prev.includes(jobId)) return prev.filter((id) => id !== jobId);
      if (prev.length === 0) Keyboard.dismiss();
      return [...prev, jobId];
    });
  const applyToSelected = () => {
    const shown: BatchJobCardInfo[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      if (entry.kind !== 'assistant') continue;
      for (const job of [...(entry.response.jobs ?? []), ...(entry.response.job ? [entry.response.job] : [])]) {
        if (!selected.includes(job.id) || seen.has(job.id)) continue;
        seen.add(job.id);
        shown.push({
          id: job.id,
          title: job.title,
          employerName: job.employer_name ?? null,
          location: job.location ?? null,
          workMode: job.work_mode ?? null,
        });
      }
    }
    setSelected([]);
    void batch.start(shown);
  };
  const scrollRef = useRef<ScrollView>(null);
  const keyboardViewRef = useRef<View>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  // Auto-scroll on conversation update
  useEffect(() => {
    if (visible) {
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 150);
    }
  }, [entries.length, busy, error, visible]);

  const resetChat = () => {
    batch.reset();
    setSelected([]);
    setEntries([]);
    setError(null);
    setDraft('');
    setAppliedJobs({});
    setApplyErrors({});
    stateRef.current = undefined;
    historyRef.current = [];
  };

  const handleSend = async (rawText: string, retry = false) => {
    const text = rawText.trim();
    if (!text || busy || text.length > MAX_MESSAGE_CHARS) return;

    if (!retry) {
      setEntries((prev) => [...prev, { id: ++nextId.current, kind: 'user', text }]);
    }
    setDraft('');
    setError(null);
    setBusy(true);

    const historyPayload = historyRef.current.slice(-12);
    try {
      const response = await sendAssistantMessage({
        message: text,
        history: historyPayload,
        state: stateRef.current,
      });

      stateRef.current = response.state;
      historyRef.current = [
        ...historyRef.current,
        { role: 'user' as const, text },
        { role: 'assistant' as const, text: response.reply },
      ].slice(-12);

      setEntries((prev) => [
        ...prev,
        { id: ++nextId.current, kind: 'assistant', response },
      ]);
    } catch (caught) {
      const membership = isSubscriptionRequiredError(caught);
      const msg = membership
        ? 'You need an active membership to ask Saathi.'
        : caught instanceof Error ? caught.message : 'Could not reach BharatPath Saathi.';
      setError({ text, message: msg, membership });
    } finally {
      setBusy(false);
    }
  };

  const handleViewJobsLeft = () => {
    if (busy || batch.running) return;
    const remaining: AssistantReplyJob[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      if (entry.kind !== 'assistant') continue;
      for (const job of [...(entry.response.jobs ?? []), ...(entry.response.job ? [entry.response.job] : [])]) {
        if (seen.has(job.id)) continue;
        seen.add(job.id);
        const outcomeKind = batch.settledOutcomes[job.id]?.kind;
        const alreadyHandled =
          hasActiveApplication(job.application_stage) ||
          appliedJobs[job.id] === 'done' ||
          outcomeKind === 'applied' ||
          outcomeKind === 'already_applied' ||
          outcomeKind === 'closed';
        if (!alreadyHandled) {
          remaining.push(job);
        }
      }
    }

    if (remaining.length > 0) {
      setEntries((prev) => [
        ...prev,
        { id: ++nextId.current, kind: 'user', text: 'View jobs left' },
        {
          id: ++nextId.current,
          kind: 'assistant',
          response: {
            reply:
              remaining.length === 1
                ? 'Here is the remaining open job from your list.'
                : `Here are the ${remaining.length} remaining open jobs from your list.`,
            action: 'SEARCH',
            jobs: remaining,
            has_more: false,
            job: null,
            apply: null,
            applications: [],
            suggestions: ['Show more jobs', 'Remote jobs', 'Where are my applications?'],
            state: stateRef.current ?? '',
          },
        },
      ]);
      return;
    }

    void handleSend('Jobs that suit my profile');
  };

  /** Where a Confirm stands, whether it went straight in or by way of questions. */
  const applyStatusOf = (jobId: string) => {
    if (batch.applyingJobId === jobId) return 'loading';
    const outcome = batch.settledOutcomes[jobId]?.kind;
    return outcome === 'applied' || outcome === 'already_applied' ? 'done' : appliedJobs[jobId];
  };

  const handleConfirmApply = async ({ job_id: jobId, job_title: title, employer_name: employerName }: NonNullable<AssistantReply['apply']>) => {
    if (batch.running || applyStatusOf(jobId) === 'loading' || applyStatusOf(jobId) === 'done') return;

    setAppliedJobs((prev) => ({ ...prev, [jobId]: 'loading' }));
    setApplyErrors((prev) => ({ ...prev, [jobId]: '' }));

    try {
      await applyToJob(jobId);
      setAppliedJobs((prev) => ({ ...prev, [jobId]: 'done' }));
      setEntries((prev) => [
        ...prev,
        {
          id: ++nextId.current,
          kind: 'note',
          text: 'Applied ✓ You can see it under Track, Applications.',
        },
      ]);
    } catch (err) {
      setAppliedJobs((prev) => ({ ...prev, [jobId]: isSubscriptionRequiredError(err) ? 'membership' : 'error' }));
      if (classifyApplyError(err).kind === 'questions_changed') {
        // The job asks something only the candidate can answer. The steps of
        // "Apply to selected jobs" ask it here, then send both together.
        void batch.start([{ id: jobId, title, employerName }]);
        return;
      }
      const displayMsg = applyErrorMessage(err, 'Could not apply to this job.');
      setApplyErrors((prev) => ({ ...prev, [jobId]: displayMsg }));
    }
  };

  const openJob = (jobId: string) => {
    onClose();
    router.push({
      pathname: '/job-detail',
      params: { id: jobId },
    });
  };

  const openPlans = () => {
    onClose();
    router.push('/subscription');
  };

  const openApplication = (appId: string) => {
    onClose();
    router.push({
      pathname: '/application-detail',
      params: { id: appId },
    });
  };

  const over = draft.trim().length - MAX_MESSAGE_CHARS;

  return (
    <AssistantModalWindow visible={visible} onClose={onClose}>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.avatar}>
            <Sparkle size={20} color="#FFFFFF" weight="fill" />
          </View>
          <View style={styles.headerText}>
            <BrandWordmark style={styles.headerTitle} suffix=" Saathi" />
            <View style={styles.statusRow}>
              <View style={styles.onlineDot} />
              <Text style={styles.statusText}>Here to help you move forward</Text>
            </View>
          </View>
          <Pressable
            onPress={resetChat}
            style={styles.headerActionBtn}
            accessibilityRole="button" accessibilityLabel="New conversation"
          >
            <ArrowCounterClockwise size={18} color="#5F4DB2" />
          </Pressable>
          <Pressable onPress={onClose} style={styles.headerActionBtn} accessibilityRole="button" accessibilityLabel="Close BharatPath Saathi">
            <X size={20} color="#0A1931" />
          </Pressable>
        </View>

        {/* Conversation List */}
        <KeyboardAvoidingView
          ref={keyboardViewRef}
          collapsable={false}
          behavior="padding"
          style={styles.keyboardContainer}
          keyboardVerticalOffset={keyboardOffset}
          onLayout={({ nativeEvent: { layout: { y } } }: LayoutChangeEvent) => {
            // Page sheets can start below the top of the screen.
            keyboardViewRef.current?.measureInWindow((_, windowY) => {
              setKeyboardOffset(Math.max(0, windowY - y));
            });
          }}
        >
          <ScrollView
            ref={scrollRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          >
            {/* Welcome State when empty */}
            {entries.length === 0 && (
              <View style={styles.welcomeSection}>
                <View style={styles.heroCard}>
                  <View style={styles.heroBadge}>
                    <Sparkle size={13} color="#FFFFFF" weight="fill" />
                    <Text style={styles.heroBadgeText}>YOUR CAREER NAVIGATOR</Text>
                  </View>
                  <Text style={styles.heroTitle}>Let&apos;s find what&apos;s next for you.</Text>
                  <Text style={styles.heroDesc}>
                    Discover roles tailored to your Bharatpath Score, explore new opportunities, and apply in seconds.
                  </Text>
                  <View style={styles.trustBadge}>
                    <ShieldCheck size={14} color="#EDE8F8" weight="bold" />
                    <Text style={styles.trustBadgeText}>You always confirm job applications</Text>
                  </View>
                </View>

                <View style={styles.startersHeaderRow}>
                  <View>
                    <Text style={styles.startersHeading}>GET STARTED</Text>
                    <Text style={styles.startersSubheading}>What would you like to do?</Text>
                  </View>
                  <Text style={styles.startersChoosePrompt}>Choose a prompt</Text>
                </View>
                <View style={styles.startersGrid}>
                  {STARTERS.map((s) => {
                    const IconComponent = s.icon;
                    return (
                      <Pressable
                        key={s.prompt}
                        onPress={() => void handleSend(s.prompt)}
                        style={({ pressed }) => [styles.starterBtn, pressed && styles.starterBtnPressed]}
                      >
                        <View style={styles.starterIconBox}>
                          <IconComponent size={20} color="#5F4DB2" weight="bold" />
                        </View>
                        <View style={styles.starterContent}>
                          <Text style={styles.starterTitle}>{s.title}</Text>
                          <Text style={styles.starterDesc}>{s.description}</Text>
                        </View>
                        <ArrowRight size={16} color="#5F4DB2" weight="bold" />
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={styles.startersFooterText}>
                  Or ask in your own words, in your language
                </Text>
              </View>
            )}

            {/* Conversation entries */}
            {entries.map((entry) => {
              if (entry.kind === 'user') {
                return (
                  <View key={`msg-${entry.id}`} style={styles.userMsgRow}>
                    <View style={styles.userBubble}>
                      <Text style={styles.userMsgText}>{entry.text}</Text>
                    </View>
                  </View>
                );
              }

              if (entry.kind === 'note') {
                return (
                  <View key={`note-${entry.id}`} style={styles.noteRow}>
                    <Text style={styles.noteText}>{entry.text}</Text>
                  </View>
                );
              }

              if (entry.kind === 'batch-job') {
                return (
                  <BatchJobStatusCard
                    key={`b-${entry.id}`}
                    entry={entry}
                    onOpenJob={openJob}
                  />
                );
              }
              if (entry.kind === 'batch-ask') return <ScreeningChatStep key={`b-${entry.id}`} entry={entry} active={batch.activeToken === entry.token} onAnswer={batch.answer} />;
              if (entry.kind === 'batch-summary') {
                return (
                  <BatchSummary
                    key={`b-${entry.id}`}
                    entry={entry}
                    running={batch.running}
                    onRetry={(jobs, outcomes) => void batch.start(jobs, outcomes)}
                    onSeePlans={openPlans}
                    onViewJobsLeft={handleViewJobsLeft}
                    onSuggestion={(prompt) => void handleSend(prompt)}
                  />
                );
              }
              if (entry.kind === 'batch-recover') return <BatchSummary key={`b-${entry.id}`} entry={entry} recovering running={batch.running} onRetry={(jobs, outcomes) => void batch.start(jobs, outcomes)} onDismiss={batch.discard} />;
              const res = entry.response;
              const selection = { selected, onToggle: toggleSelected, disabled: batch.running };
              return (
                <View key={`bot-${entry.id}`} style={styles.assistantMsgBlock}>
                  <View style={styles.botHeaderRow}>
                    <View style={styles.botAvatarSmall}>
                      <Sparkle size={13} color="#FFFFFF" weight="fill" />
                    </View>
                    <BrandWordmark style={styles.botName} suffix=" Saathi" />
                  </View>

                  {/* Reply text with Typewriter animation */}
                  <View style={styles.botBubble}>
                    <TypewriterText
                      text={res.reply}
                      style={styles.botMsgText}
                      speed={16}
                    />
                  </View>

                  {/* Render Recommended Jobs */}
                  {res.jobs?.length > 0 && (
                    <View style={styles.cardsBlock}>
                      {res.jobs.map((job, idx) => (
                        <RankedItem id={job.exposure_id} key={`job-${job.id}-${idx}`}><AssistantJobCard
                          job={job}
                          onPress={() => {if(job.exposure_id) void rankingEvent('open',[job.exposure_id]);openJob(job.id)}}
                          selection={selection}
                          isApplying={batch.applyingJobId === job.id || appliedJobs[job.id] === 'loading'}
                          isApplied={
                            batch.settledOutcomes[job.id]?.kind === 'applied' ||
                            batch.settledOutcomes[job.id]?.kind === 'already_applied' ||
                            appliedJobs[job.id] === 'done' ||
                            hasActiveApplication(job.application_stage)
                          }
                        /></RankedItem>
                      ))}
                    </View>
                  )}

                  {/* Single Job Card (SHOW_JOB) */}
                  {res.job && (
                    <View style={styles.cardsBlock}>
                      <AssistantJobCard
                        job={res.job}
                        onPress={() => openJob(res.job!.id)}
                        selection={selection}
                        isApplying={batch.applyingJobId === res.job.id || appliedJobs[res.job.id] === 'loading'}
                        isApplied={
                          batch.settledOutcomes[res.job.id]?.kind === 'applied' ||
                          batch.settledOutcomes[res.job.id]?.kind === 'already_applied' ||
                          appliedJobs[res.job.id] === 'done' ||
                          hasActiveApplication(res.job.application_stage)
                        }
                      />
                    </View>
                  )}

                  {/* Apply Proposal Card (APPLY action) */}
                  {res.apply && (
                    <View style={styles.applyProposalCard}>
                      <View style={styles.applyHeader}>
                        <Building size={18} color="#5F4DB2" weight="bold" />
                        <Text style={styles.applyTitle}>
                          Apply to {res.apply.job_title}?
                        </Text>
                      </View>
                      <Text style={styles.applyCompany}>
                        {res.apply.employer_name || 'Verified Employer'}
                      </Text>

                      {res.apply.in_app ? (
                        <View style={styles.applyActionWrap}>
                          <Pressable
                            accessibilityRole="button"
                            disabled={
                              batch.running ||
                              applyStatusOf(res.apply.job_id) === 'loading' ||
                              applyStatusOf(res.apply.job_id) === 'done'
                            }
                            onPress={() => handleConfirmApply(res.apply!)}
                            style={[
                              styles.confirmApplyBtn,
                              applyStatusOf(res.apply.job_id) === 'done' && styles.confirmApplyBtnDone,
                            ]}
                          >
                            {applyStatusOf(res.apply.job_id) === 'loading' ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : applyStatusOf(res.apply.job_id) === 'done' ? (
                              <View style={styles.appliedDoneRow}>
                                <Check size={16} color="#FFFFFF" weight="bold" />
                                <Text style={styles.confirmApplyText}>Applied</Text>
                              </View>
                            ) : (
                              <Text style={styles.confirmApplyText}>Confirm Application</Text>
                            )}
                          </Pressable>
                          {!!applyErrors[res.apply.job_id] && (
                            <Text style={styles.applyErrorText}>
                              {applyErrors[res.apply.job_id]}
                            </Text>
                          )}
                          {applyStatusOf(res.apply.job_id) === 'membership' && (
                            <Pressable accessibilityRole="button" onPress={openPlans} style={styles.retryBtn} hitSlop={8}>
                              <Text style={styles.retryBtnText}>See membership plans</Text>
                            </Pressable>
                          )}
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => openJob(res.apply!.job_id)}
                          style={styles.openExternalBtn}
                        >
                          <Text style={styles.openExternalText}>Open Job Details</Text>
                          <ArrowRight size={14} color="#5F4DB2" weight="bold" />
                        </Pressable>
                      )}
                    </View>
                  )}

                  {/* Applications Mini-Cards (MY_APPLICATIONS action) */}
                  {res.applications?.length > 0 && (
                    <View style={styles.cardsBlock}>
                      {res.applications.map((app) => (
                        <AssistantAppCard
                          key={`app-${app.id}`}
                          app={app}
                          onPress={() => openApplication(app.id)}
                        />
                      ))}
                    </View>
                  )}

                  {/* Suggestions Chips */}
                  {res.suggestions?.length > 0 && (
                    <View style={styles.suggestionsRow}>
                      {res.suggestions.map((sug, sIdx) => (
                        <Pressable
                          key={`sug-${sIdx}`}
                          onPress={() => void handleSend(sug)}
                          style={styles.suggestionChip}
                        >
                          <Text style={styles.suggestionText}>{sug}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  {/* Show more button if available */}
                  {res.has_more && (
                    <Pressable
                      onPress={() => void handleSend('Show more')}
                      style={styles.showMoreBtn}
                    >
                      <Text style={styles.showMoreText}>Show more jobs</Text>
                      <ArrowRight size={14} color="#5F4DB2" weight="bold" />
                    </Pressable>
                  )}
                </View>
              );
            })}

            {/* Thinking status */}
            {busy && (
              <View style={styles.thinkingRow}>
                <HeartbeatThinking message="BharatPath Saathi is searching & planning…" />
              </View>
            )}

            {/* Error banner with retry */}
            {error && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{error.message}</Text>
                <Pressable
                  onPress={error.membership ? openPlans : () => void handleSend(error.text, true)}
                  style={styles.retryBtn}
                >
                  <Text style={styles.retryBtnText}>{error.membership ? 'See membership plans' : 'Try again'}</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>

          {/* Composer Footer */}
          <View style={styles.composerBar}>
            {selected.length > 0 ? (
              <SelectionBar
                count={selected.length}
                running={batch.running}
                onApply={applyToSelected}
                onClear={() => setSelected([])}
              />
            ) : (
              <>
              {over > 0 && (
                <Text style={styles.composerNote} accessibilityLiveRegion="polite">
                  {characters(over)} over. Shorten it to send.
                </Text>
              )}
              <View style={styles.composerInputRow}>
                <TextInput
                  style={styles.composerInput}
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="Ask Saathi about jobs or applications…"
                  placeholderTextColor="#9AA1AE"
                  multiline={false}
                  returnKeyType="send"
                  onSubmitEditing={() => void handleSend(draft)}
                />
                <Pressable
                  disabled={!draft.trim() || busy || over > 0}
                  onPress={() => void handleSend(draft)}
                  style={[styles.sendBtn, (!draft.trim() || busy || over > 0) && styles.sendBtnDisabled]}
                  accessibilityRole="button" accessibilityLabel="Send message"
                >
                  <ArrowUp size={18} color="#FFFFFF" weight="bold" />
                </Pressable>
              </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </AssistantModalWindow>
  );
}

function formatStageLabel(stage: string): string {
  const normalized = (stage || '').trim().toUpperCase();
  switch (normalized) {
    case 'SUBMITTED':
      return 'Submitted';
    case 'VIEWED':
    case 'UNDER_REVIEW':
      return 'Under review';
    case 'SHORTLISTED':
      return 'Shortlisted';
    case 'INTERVIEW':
    case 'INTERVIEW_SCHEDULED':
      return 'Interview';
    case 'OFFERED':
    case 'HIRED':
    case 'SELECTED':
      return 'Selected';
    case 'REJECTED':
    case 'NOT_SELECTED':
      return 'Not selected';
    case 'WITHDRAWN':
      return 'Withdrawn';
    default:
      return normalized
        ? normalized.charAt(0) + normalized.slice(1).toLowerCase().replace(/_/g, ' ')
        : 'Applied';
  }
}

function AssistantJobCard({
  job,
  onPress,
  selection,
  isApplying = false,
  isApplied = false,
}: {
  job: AssistantReplyJob;
  onPress: () => void;
  selection: { selected: string[]; onToggle: (jobId: string) => void; disabled: boolean };
  isApplying?: boolean;
  isApplied?: boolean;
}) {
  const isEligible = job.eligibility === 'ELIGIBLE';
  const isPending = job.eligibility === 'SCORE_PENDING';
  const selectable = isEligible && !isApplied && !isApplying;
  const checked = selection.selected.includes(job.id);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.jobCard, pressed && styles.jobCardPressed]}
    >
      <View style={styles.jobCardTop}>
        {isApplying ? (
          <View style={styles.jobStatusSlot}>
            <ActivityIndicator size="small" color="#5F4DB2" />
          </View>
        ) : isApplied ? (
          <View style={[styles.jobStatusSlot, styles.jobStatusSlotApplied]}>
            <Check size={14} color="#1F6B45" weight="bold" />
          </View>
        ) : selectable ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked, disabled: selection.disabled }}
            accessibilityLabel={`Select ${job.title}${job.employer_name ? ` at ${job.employer_name}` : ''} to apply`}
            disabled={selection.disabled}
            onPress={(e) => {
              e.stopPropagation?.();
              selection.onToggle(job.id);
            }}
            hitSlop={10}
            style={[
              styles.inlineCheckbox,
              checked && styles.inlineCheckboxChecked,
              selection.disabled && { opacity: 0.5 },
            ]}
          >
            {checked && <Check size={14} color="#FFFFFF" weight="bold" />}
          </Pressable>
        ) : (
          <View style={styles.jobStatusSlot}>
            <Briefcase size={14} color="#7C8596" weight="bold" />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.jobCardTitle} numberOfLines={1}>
            {job.title}
          </Text>
          <Text style={styles.jobCardSub} numberOfLines={1}>
            {job.employer_name || 'Employer'} {job.location ? `· ${job.location}` : ''}
          </Text>
        </View>
        <ArrowRight size={16} color="#5F4DB2" weight="bold" />
      </View>

      {/* Meta tags */}
      <View style={styles.jobMetaRow}>
        {!!job.work_mode && (
          <View style={styles.metaBadge}>
            <Text style={styles.metaBadgeText}>{job.work_mode}</Text>
          </View>
        )}
        {job.min_salary_minor != null && (
          <View style={styles.metaBadge}>
            <Text style={styles.metaBadgeText}>
              ₹{(job.min_salary_minor / 100).toLocaleString('en-IN')}+
            </Text>
          </View>
        )}
        <View
          style={[
            styles.eligibilityBadge,
            isApplied || isEligible
              ? styles.eligibilityGreen
              : isPending
                ? styles.eligibilityYellow
                : styles.eligibilityGray,
          ]}
        >
          <Text
            style={[
              styles.eligibilityText,
              isApplied || isEligible
                ? styles.eligibilityGreenText
                : isPending
                  ? styles.eligibilityYellowText
                  : styles.eligibilityGrayText,
            ]}
          >
            {isApplied ? 'Applied' : isEligible ? 'Eligible' : isPending ? SCORE_NEEDED_LABEL : 'Open'}
          </Text>
        </View>
      </View>

      {/* Matched skills */}
      {job.matched_skills && job.matched_skills.length > 0 && (
        <Text style={styles.matchedSkillsText} numberOfLines={1}>
          Matches: {job.matched_skills.slice(0, 3).join(', ')}
        </Text>
      )}
    </Pressable>
  );
}

function AssistantAppCard({
  app,
  onPress,
}: {
  app: AssistantReplyApplication;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.appCard, pressed && styles.jobCardPressed]}
    >
      <View style={styles.appIconBox}>
        <Briefcase size={16} color="#5F4DB2" weight="bold" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.appCardTitle} numberOfLines={1}>
          {app.job_title || 'Application'}
        </Text>
        <Text style={styles.appCardSub} numberOfLines={1}>
          {app.employer_name || 'Employer'} · {formatStageLabel(app.stage)}
        </Text>
      </View>
      <ArrowRight size={15} color="#5F4DB2" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  inlineCheckbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.8,
    borderColor: '#B8ADCF',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineCheckboxChecked: {
    backgroundColor: '#5F4DB2',
    borderColor: '#5F4DB2',
  },
  jobStatusSlot: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  jobStatusSlotApplied: {
    backgroundColor: '#D4EFE0',
  },
  container: {
    flex: 1,
    backgroundColor: '#FFFDF9',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EEE8E0',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#5F4DB2',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 4,
  },
  headerText: {
    flex: 1,
  },
  brandTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 10,
    color: '#8675AE',
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  headerTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.4,
    color: '#0A1931',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#31A66A',
  },
  statusText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    lineHeight: 14,
    color: '#5F6B80',
  },
  headerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyboardContainer: {
    flex: 1,
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    padding: 16,
    gap: 16,
  },
  welcomeSection: {
    gap: 18,
    paddingVertical: 4,
  },
  heroCard: {
    backgroundColor: '#5947AD',
    borderRadius: 22,
    padding: 20,
    gap: 10,
    shadowColor: '#3A2B81',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 5,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
  },
  heroBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    color: '#E8DFFF',
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  heroTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 23,
    lineHeight: 28,
    letterSpacing: -0.6,
    color: '#FFFFFF',
  },
  heroDesc: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 18,
    color: '#EEE9FF',
  },
  trustBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
  trustBadgeText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 10,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  startersHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  startersHeading: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 10,
    color: '#9B87BD',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  startersSubheading: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: -0.3,
    color: '#0A1931',
    marginTop: 3,
  },
  startersChoosePrompt: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    color: '#8B8FA0',
  },
  startersGrid: {
    gap: 10,
  },
  starterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#E8E1D7',
    padding: 12,
    gap: 12,
    shadowColor: '#0A1931',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  starterBtnPressed: {
    backgroundColor: '#FAF7FD',
    borderColor: '#C9B9EC',
  },
  starterIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  starterContent: {
    flex: 1,
  },
  starterTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 17,
    color: '#16243A',
  },
  starterDesc: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 16,
    color: '#69758A',
    marginTop: 2,
  },
  startersFooterText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 15,
    color: '#7C8596',
    textAlign: 'center',
    marginTop: 6,
    paddingVertical: 4,
  },
  userMsgRow: {
    alignItems: 'flex-end',
  },
  userBubble: {
    backgroundColor: '#5F4DB2',
    borderRadius: 16,
    borderBottomRightRadius: 6,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: '86%',
    shadowColor: '#4B3B96',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 2,
  },
  userMsgText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 19.5,
    color: '#FFFFFF',
  },
  noteRow: {
    alignItems: 'center',
    marginVertical: 4,
  },
  noteText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 11,
    lineHeight: 15,
    color: '#5F4DB2',
    backgroundColor: '#F1EAF7',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 12,
  },
  assistantMsgBlock: {
    gap: 8,
  },
  botHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  botAvatarSmall: {
    width: 22,
    height: 22,
    borderRadius: 7,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  botName: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    letterSpacing: 1.2,
    color: '#8272AD',
    textTransform: 'uppercase',
  },
  botBubble: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderTopLeftRadius: 6,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#E9E2F0',
    maxWidth: '92%',
    shadowColor: '#2A1E54',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 1,
  },
  botMsgText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 21,
    color: '#26334B',
  },
  cardsBlock: {
    gap: 8,
    marginTop: 4,
  },
  jobCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    padding: 12,
    gap: 8,
    shadowColor: '#0A1931',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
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
  jobIndexBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  jobIndexText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    color: '#5F4DB2',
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
  eligibilityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  eligibilityGreen: {
    backgroundColor: '#E6F1EA',
  },
  eligibilityGreenText: {
    color: '#1F6B45',
  },
  eligibilityYellow: {
    backgroundColor: '#F7EFD6',
  },
  eligibilityYellowText: {
    color: '#7A5C0E',
  },
  eligibilityGray: {
    backgroundColor: '#F0ECE6',
  },
  eligibilityGrayText: {
    color: '#6E7787',
  },
  eligibilityText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 10,
  },
  matchedSkillsText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    lineHeight: 15,
    color: '#5F4DB2',
  },
  applyProposalCard: {
    backgroundColor: '#F1EAF7',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    padding: 14,
    gap: 8,
  },
  applyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  applyTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    lineHeight: 16,
    color: '#0A1931',
  },
  applyCompany: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    color: '#647087',
  },
  applyActionWrap: {
    marginTop: 6,
    gap: 6,
  },
  confirmApplyBtn: {
    backgroundColor: '#5F4DB2',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  confirmApplyBtnDone: {
    backgroundColor: '#1F6B45',
  },
  confirmApplyText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 12,
    color: '#FFFFFF',
  },
  appliedDoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  applyErrorText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    color: '#993A22',
  },
  openExternalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  openExternalText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 12,
    color: '#5F4DB2',
  },
  appCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    padding: 12,
    gap: 10,
  },
  appIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  appCardTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    color: '#0A1931',
  },
  appCardSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    color: '#647087',
    marginTop: 2,
  },
  suggestionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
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
  suggestionText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 15,
    color: '#5F4DB2',
  },
  showMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    marginTop: 4,
  },
  showMoreText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 15,
    color: '#5F4DB2',
  },
  thinkingRow: {
    paddingVertical: 4,
  },
  errorBanner: {
    backgroundColor: '#FFF5F2',
    borderWidth: 1,
    borderColor: '#E9C7BF',
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  errorBannerText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#8D3926',
  },
  retryBtn: {
    alignSelf: 'flex-start',
  },
  retryBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 12,
    color: '#8D3926',
    textDecorationLine: 'underline',
  },
  composerBar: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 14 : 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EEE8E0',
    gap: 8,
  },
  composerNote: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 17,
    color: '#8D3926',
  },
  composerInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFEFF',
    borderWidth: 1,
    borderColor: '#DCD4EB',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 4,
    gap: 8,
    shadowColor: '#372869',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  composerInput: {
    flex: 1,
    height: 38,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    color: '#0A1931',
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#5F4DB2',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
  },
  sendBtnDisabled: {
    opacity: 0.4,
    shadowOpacity: 0,
  },
});
