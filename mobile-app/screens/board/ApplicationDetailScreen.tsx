/**
 * BharatPath - ApplicationDetailScreen
 *
 * One of the candidate's applications, wired to
 * `GET /candidate/applications/{id}`. Reading is NOT paywalled (R13).
 *
 * Header: job title + employer name only. No location or salary - the job
 * fetch is paywalled and 404s for closed jobs, so it is not safely fetchable
 * from the detail screen.
 *
 * Interview card: shown for a current scheduled interview. Join opens the employer's
 * https meeting link externally. There is NO reschedule - the candidate
 * cannot reschedule (screen-flows §2.10).
 *
 * Timeline: built from `history[]`. `by` is a party (CANDIDATE/EMPLOYER/
 * SYSTEM), never "which recruiter" - employer notes and recruiter ids are
 * employer-only.
 *
 * State-driven actions:
 *   - active             → Withdraw (confirm dialog)
 *   - PENDING            → Confirm hire / Dispute panel
 *   - DISPUTED           → "Not right" note + Confirm still available
 *   - HIRED              → "Congratulations" no actions
 *   - REJECTED/WITHDRAWN/EXPIRED → final message, no actions
 *
 * 409 `application_invalid_transition` / `hire_confirmation_not_pending` →
 * "This application has changed" + reload.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EmployerSafety } from '@/components/support/EmployerSafety';
import { ReportMessage } from '@/components/support/ReportMessage';
import { AppAlert } from '@/components/feedback/AppAlert';
import { ApplicationInterview } from '@/components/ai-interview/WaysIn';
import { AppToast } from '@/components/feedback/AppToast';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
  Linking,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  ArrowLeft,
  VideoCamera,
  CheckCircle,
  CircleDashed,
  XCircle,
  ArrowUUpLeft,
  Sparkle,
  Warning,
  CalendarBlank,
  ArrowSquareOut,
} from 'phosphor-react-native';
import {
  boardDate,
  eventTitle,
  statusFor,
  meetingAvailable,
} from './board-filters';
import { downloadResumeVersion } from '@/services/api/resume';
import { Colors, Layout, Spacing } from '@/theme/tokens';
import {
  getMyApplication,
  getApplicationMessages,
  withdrawApplication,
  confirmHire,
  disputeHire,
  isApplicationChangedError,
  applicationActionErrorMessage,
} from '@/services/api/applications';
import { ApiError } from '@/services/api/client';
import { getJobDetail } from '@/services/api/jobs';
import type { BoardJobDetail } from '@/types/job';
import { JobDescriptionSections } from '@/screens/jobs/JobDetailScreen';
import {
  ApplicationDetailResponse,
  ApplicationStage,
  CandidateApplicationMessage,
  CandidateHistoryItem,
  isActiveStage,
  stageLabel,
} from '@/types/application';
import {
  getInitials,
  pickFromString,
  formatPostedAgo,
  formatMessageDateTime,
} from '@/utils/helpers';

const MONOGRAM_BG = ['#F1EAF7', '#F7EFD6', '#E6F1EA', '#F4EFE4'] as const;
const MONOGRAM_FG = ['#4A3E8F', '#7A5C0E', '#1F6B45', '#5F6B80'] as const;

// Strings extracted to consts to satisfy `react/no-unescaped-entities`.
const WHERE_THINGS_STAND = 'Application timeline';
const YOUR_INTERVIEW = 'YOUR INTERVIEW';
const JOIN_CALL = 'Join call';
const WITHDRAW_APPLICATION = 'Withdraw application';
const WITHDRAW_TITLE = 'Withdraw application?';
const WITHDRAW_BODY =
  'You can withdraw this application. The employer will see it as withdrawn.';
const WITHDRAW_CANCEL = 'Cancel';
const WITHDRAW_CONFIRM = 'Withdraw';
const CONFIRM_HIRE_TITLE = 'Confirm the hire';
const CONFIRM_HIRE_BODY =
  'The employer reported hiring you. Confirm or dispute this update.';
const CONFIRM_ACTION = 'Confirm hire';
const DISPUTE_ACTION = 'Dispute hire';
const DISPUTE_BODY =
  'If something is not right, dispute the hire. The employer will be notified and the hire stays unconfirmed.';
const DISPUTE_TITLE = 'Dispute this hire?';
const DISPUTE_CANCEL = 'Cancel';
const DISPUTE_CONFIRM = 'Dispute';
const DISPUTED_NOTE =
  'You disputed this hire. You can still confirm it if the issue is resolved.';
const HIRED_TITLE = 'Congratulations';
const HIRED_BODY = 'You and the employer have confirmed the hire.';
const REJECTED_BODY = 'The employer did not select you for this role.';
const WITHDRAWN_BODY = 'You withdrew this application.';
const EXPIRED_BODY = 'Closed with no response from the employer.';
const CHANGED_BODY =
  'The status changed while this screen was open. Refreshing…';
const LOAD_FAILED = 'Could not load this application.';
const RETRY = 'Retry';
const APPLIED_PREFIX = 'applied ';

export interface ApplicationDetailScreenProps {
  applicationId: string;
  onBack?: () => void;
}

export function ApplicationDetailScreen({
  applicationId,
  onBack,
}: ApplicationDetailScreenProps) {
  const [app, setApp] = useState<ApplicationDetailResponse | null>(null);
  const [messages, setMessages] = useState<CandidateApplicationMessage[]>([]);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionInFlight, setActionInFlight] = useState(false);
  const [changedNotice, setChangedNotice] = useState(false);

  const loadingRef = useRef(false);
  const focusedBeforeRef = useRef(false);
  // Whose details are on the page, for a refresh that fails.
  const shownRef = useRef<string | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      if (!quiet) setLoading(true);
      setError(null);
      try {
        const [detail, msgs] = await Promise.all([
          getMyApplication(applicationId),
          getApplicationMessages(applicationId).catch((err) => {
            // The application still opens, and says its messages are missing.
            console.warn('Failed to load application messages:', err);
            return null;
          }),
        ]);
        setApp(detail);
        shownRef.current = applicationId;
        if (msgs) setMessages(msgs);
        setMessagesFailed(!msgs);
      } catch (err) {
        const gone = err instanceof ApiError && err.status === 404;
        const reason = gone
          ? 'This application could not be found.'
          : (err instanceof ApiError && err.problem.title) || LOAD_FAILED;
        if (shownRef.current === applicationId && !gone) {
          AppToast.error(reason);
        } else {
          setError(reason);
          setApp(null);
          setMessages([]);
        }
      } finally {
        loadingRef.current = false;
        setLoading(false);
        setChangedNotice(false);
      }
    },
    [applicationId],
  );

  // Initial load.
  useEffect(() => {
    void load(false);
  }, [load]);

  // Pull-to-refresh (2026-11-23): the application, its messages and the
  // job description under it.
  const [pulling, setPulling] = useState(false);
  const [descriptionKey, setDescriptionKey] = useState(0);
  const pullToRefresh = useCallback(async () => {
    setPulling(true);
    setDescriptionKey((key) => key + 1);
    try {
      await load(true);
    } finally {
      setPulling(false);
    }
  }, [load]);

  // Re-fetch quietly only when returning to this screen (never on state change).
  useFocusEffect(
    useCallback(() => {
      if (focusedBeforeRef.current) {
        void load(true);
      }
      focusedBeforeRef.current = true;
    }, [load]),
  );

  const handleActionError = useCallback(
    (err: unknown) => {
      if (isApplicationChangedError(err)) {
        setChangedNotice(true);
        void load();
        return;
      }
      const msg = applicationActionErrorMessage(err);
      AppAlert.alert('Could not complete', msg || 'Please try again.');
    },
    [load],
  );

  const onWithdraw = useCallback(() => {
    AppAlert.alert(WITHDRAW_TITLE, WITHDRAW_BODY, [
      { text: WITHDRAW_CANCEL, style: 'cancel' },
      {
        text: WITHDRAW_CONFIRM,
        style: 'destructive',
        onPress: async () => {
          setActionInFlight(true);
          try {
            await withdrawApplication(applicationId);
            await load();
          } catch (err) {
            handleActionError(err);
          } finally {
            setActionInFlight(false);
          }
        },
      },
    ]);
  }, [applicationId, load, handleActionError]);

  const onConfirm = useCallback(() => {
    AppAlert.alert(
      'Confirm your hire?',
      'Confirm that you were hired for this role. This will mark the application as hired and close it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: CONFIRM_ACTION,
          onPress: async () => {
            setActionInFlight(true);
            try {
              await confirmHire(applicationId);
              await load();
            } catch (err) {
              handleActionError(err);
            } finally {
              setActionInFlight(false);
            }
          },
        },
      ],
    );
  }, [applicationId, load, handleActionError]);

  const onDispute = useCallback(() => {
    AppAlert.alert(DISPUTE_TITLE, DISPUTE_BODY, [
      { text: DISPUTE_CANCEL, style: 'cancel' },
      {
        text: DISPUTE_CONFIRM,
        style: 'destructive',
        onPress: async () => {
          setActionInFlight(true);
          try {
            await disputeHire(applicationId);
            await load();
          } catch (err) {
            handleActionError(err);
          } finally {
            setActionInFlight(false);
          }
        },
      },
    ]);
  }, [applicationId, load, handleActionError]);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={pulling}
              onRefresh={pullToRefresh}
              tintColor="#5F4DB2"
              colors={['#5F4DB2']}
            />
          }
        >
          {/* Top Bar */}
          <View style={styles.topBar}>
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <ArrowLeft size={16} color={Colors.navy} weight="bold" />
            </Pressable>
            <Text style={styles.topBarTitle} numberOfLines={1}>
              {app?.job_title || 'Application'}
            </Text>
          </View>

          {changedNotice && (
            <View style={styles.changedBanner}>
              <Warning size={16} color="#7A5C0E" weight="bold" />
              <Text style={styles.changedBannerText}>{CHANGED_BODY}</Text>
            </View>
          )}

          {loading && !app ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#5F4DB2" />
            </View>
          ) : error && !app ? (
            <View style={styles.loadingContainer}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                style={styles.retryButton}
                onPress={() => void load(false)}
              >
                <Text style={styles.retryButtonText}>{RETRY}</Text>
              </Pressable>
            </View>
          ) : app ? (
            <DetailBody
              app={app}
              messages={messages}
              onBlockChange={() => void load(true)}
              actionInFlight={actionInFlight}
              onWithdraw={onWithdraw}
              onConfirm={onConfirm}
              onDispute={onDispute}
            />
          ) : null}
          {app && messagesFailed ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.jobDescriptionNote}>
                Messages from the employer could not be loaded.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void load(true)}
                hitSlop={8}
              >
                <Text style={styles.jobDescriptionRetry}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
          {app ? (
            <AppliedJobDescription
              refreshKey={descriptionKey}
              jobId={app.job_id}
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Detail body
// ---------------------------------------------------------------------------

function DetailBody({
  onBlockChange,
  app,
  messages,
  actionInFlight,
  onWithdraw,
  onConfirm,
  onDispute,
}: {
  onBlockChange: () => void;
  app: ApplicationDetailResponse;
  messages: CandidateApplicationMessage[];
  actionInFlight: boolean;
  onWithdraw: () => void;
  onConfirm: () => void;
  onDispute: () => void;
}) {
  const [blocked, setBlocked] = useState(false);
  const name = app.employer_name || 'Unknown employer';
  const initials = getInitials(name);
  const bg = pickFromString(name, [...MONOGRAM_BG]);
  const fg = pickFromString(name, [...MONOGRAM_FG]);
  const [now, tick] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const status = statusFor(
    app.stage,
    app.hire_confirmation,
    app.interview?.interview_at,
    now,
  );

  return (
    <>
      {/* Company & Role Header (no location/salary) */}
      <View style={styles.companyHeader}>
        <View style={[styles.companyBadge, { backgroundColor: bg }]}>
          <Text style={[styles.companyBadgeText, { color: fg }]}>
            {initials}
          </Text>
        </View>
        <View style={styles.companyInfo}>
          <Text style={styles.companyTitle} numberOfLines={1}>
            {app.job_title || 'Untitled role'}
          </Text>
          <Text style={styles.companySub} numberOfLines={1}>
            {name} · {APPLIED_PREFIX}
            {formatPostedAgo(app.created_at)
              .replace('Posted ', '')
              .toLowerCase()}
          </Text>
        </View>
      </View>
      <View style={{ gap: 8, alignItems: 'flex-start' }}>
        <View style={[styles.stageBadgePill, { backgroundColor: status.bg }]}>
          <Text style={[styles.stageBadgeText, { color: status.color }]}>
            {status.label}
          </Text>
        </View>
        {app.hire_confirmation === 'NONE' &&
          isActiveStage(app.stage) &&
          !status.join && <Text style={styles.companySub}>{status.hint}</Text>}
      </View>
      <EmployerSafety
        jobId={app.job_id}
        name={name}
        content={app.job_title ?? name}
        onChange={(value) => {
          setBlocked(value);
          onBlockChange();
        }}
      />
      {!blocked && status.join && app.interview?.meeting_url && <InterviewCard app={app} />}
      {!blocked && <ApplicationInterview jobId={app.job_id} />}

      {/* Hire confirmation panel (PENDING or DISPUTED) */}
      {app.hire_confirmation === 'PENDING' && (
        <HirePanel
          variant="pending"
          actionInFlight={actionInFlight}
          onConfirm={onConfirm}
          onDispute={onDispute}
        />
      )}
      {app.hire_confirmation === 'DISPUTED' && (
        <HirePanel
          variant="disputed"
          actionInFlight={actionInFlight}
          onConfirm={onConfirm}
        />
      )}

      {/* HIRED congratulations banner */}
      {app.stage === 'HIRED' && (
        <FinalBanner
          icon={<CheckCircle size={20} color="#1F6B45" weight="fill" />}
          title={HIRED_TITLE}
          body={HIRED_BODY}
          tone="success"
        />
      )}

      {/* Terminal final messages (no actions) */}
      {(app.stage === 'REJECTED' ||
        app.stage === 'WITHDRAWN' ||
        app.stage === 'EXPIRED') && (
        <FinalBanner
          icon={<CircleDashed size={20} color="#5F6B80" weight="bold" />}
          title={stageLabel(app.stage)}
          body={
            app.stage === 'REJECTED'
              ? REJECTED_BODY
              : app.stage === 'WITHDRAWN'
                ? WITHDRAWN_BODY
                : EXPIRED_BODY
          }
          tone="neutral"
        />
      )}

      {app.submitted_resume_id && (
        <Pressable
          accessibilityRole="button"
          style={styles.timelineCard}
          onPress={() =>
            void downloadResumeVersion(app.submitted_resume_id!).catch(() =>
              AppAlert.alert(
                'Submitted resume unavailable',
                'Please try again later.',
              ),
            )
          }
        >
          <Text style={{ fontWeight: '600', color: '#5944AC' }}>
            Download submitted resume
          </Text>
        </Pressable>
      )}
      {/* Timeline */}
      <TimelineCard history={app.history} currentStage={app.stage} />

      {/* Employer messages */}
      {!blocked && messages.length > 0 && (
        <EmployerMessagesCard
          applicationId={app.id}
          employer={name}
          messages={messages.map((m) =>
            m.kind === 'INTERVIEW' &&
            (app.stage !== 'INTERVIEW' ||
              !m.scheduled_at ||
              !meetingAvailable(m.scheduled_at, now))
              ? { ...m, link: null }
              : m,
          )}
        />
      )}

      {/* Withdraw action for open applications */}
      {isActiveStage(app.stage) && (
        <Pressable
          style={({ pressed }) => [
            styles.withdrawButton,
            pressed && styles.buttonPressed,
            actionInFlight && styles.actionDisabled,
          ]}
          onPress={onWithdraw}
          disabled={actionInFlight}
          accessibilityRole="button"
        >
          <ArrowUUpLeft size={16} color="#3A4761" weight="bold" />
          <Text style={styles.withdrawButtonText}>{WITHDRAW_APPLICATION}</Text>
        </Pressable>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// The job's full description, under the actions (2026-11-23)
// ---------------------------------------------------------------------------

/** The posting the candidate applied to, as the job screen shows it. A job
 *  that has since closed is no longer on the board, so its description can
 *  only be said to be unavailable. */
function AppliedJobDescription({
  jobId,
  refreshKey = 0,
}: {
  jobId: string;
  refreshKey?: number;
}) {
  const router = useRouter();
  const [job, setJob] = useState<BoardJobDetail | null>(null);
  const [state, setState] = useState<
    'loading' | 'ready' | 'closed' | 'membership' | 'error'
  >('loading');
  const load = useCallback(async () => {
    setState((current) => (current === 'ready' ? current : 'loading'));
    try {
      setJob(await getJobDetail(jobId));
      setState('ready');
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setState((current) =>
        status === 404
          ? 'closed'
          : status === 402
            ? 'membership'
            : current === 'ready'
              ? current
              : 'error',
      );
    }
  }, [jobId]);
  // Refetches in place on the parent's pull (`refreshKey`), keeping the text.
  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <View style={styles.jobDescription}>
      <Text accessibilityRole="header" style={styles.jobDescriptionHeading}>
        Job description
      </Text>
      {state === 'loading' ? (
        <ActivityIndicator
          color={Colors.brandAccent}
          accessibilityLabel="Loading the job description"
        />
      ) : state === 'closed' ? (
        <Text style={styles.jobDescriptionNote}>
          This job is no longer published, so its description is not available.
        </Text>
      ) : state === 'membership' ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.jobDescriptionNote}>
            You need an active membership to read the job description.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/subscription' as any)}
            hitSlop={8}
          >
            <Text style={styles.jobDescriptionRetry}>See membership plans</Text>
          </Pressable>
        </View>
      ) : state === 'error' || !job ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.jobDescriptionNote}>
            The job description could not be loaded.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            hitSlop={8}
          >
            <Text style={styles.jobDescriptionRetry}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <JobDescriptionSections job={job} />
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Interview card
// ---------------------------------------------------------------------------

function InterviewCard({ app }: { app: ApplicationDetailResponse }) {
  const interview = app.interview!;
  const when = boardDate(interview.interview_at, true);

  return (
    <View style={styles.interviewCard}>
      <View style={styles.eyebrowRow}>
        <VideoCamera size={18} color="#5E4DB2" weight="fill" />
        <Text style={styles.eyebrowText}>{YOUR_INTERVIEW}</Text>
      </View>
      <Text style={styles.interviewTitleText}>{when}</Text>
      <Text style={styles.interviewDescText}>
        Join the video call at the scheduled time.
      </Text>
      <Pressable
        style={({ pressed }) => [
          styles.joinButton,
          pressed && styles.buttonPressed,
        ]}
        onPress={() => void Linking.openURL(interview.meeting_url)}
        accessibilityRole="button"
      >
        <Text style={styles.joinButtonText}>{JOIN_CALL}</Text>
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Hire confirmation panel
// ---------------------------------------------------------------------------

function HirePanel({
  variant,
  actionInFlight,
  onConfirm,
  onDispute,
}: {
  variant: 'pending' | 'disputed';
  actionInFlight: boolean;
  onConfirm: () => void;
  onDispute?: () => void;
}) {
  return (
    <View style={styles.hirePanel}>
      <View style={styles.hirePanelHeader}>
        <View style={styles.hirePanelIcon}>
          <Sparkle size={16} color="#5F4DB2" weight="bold" />
        </View>
        <Text style={styles.hirePanelTitle}>{CONFIRM_HIRE_TITLE}</Text>
      </View>
      <Text style={styles.hirePanelBody}>
        {variant === 'pending' ? CONFIRM_HIRE_BODY : DISPUTED_NOTE}
      </Text>
      <View style={styles.hireButtonsRow}>
        <Pressable
          style={({ pressed }) => [
            styles.confirmButton,
            pressed && styles.buttonPressed,
            actionInFlight && styles.actionDisabled,
          ]}
          onPress={onConfirm}
          disabled={actionInFlight}
          accessibilityRole="button"
        >
          <Text style={styles.confirmButtonText}>{CONFIRM_ACTION}</Text>
        </Pressable>
        {variant === 'pending' && onDispute && (
          <Pressable
            style={({ pressed }) => [
              styles.disputeButton,
              pressed && styles.buttonPressed,
              actionInFlight && styles.actionDisabled,
            ]}
            onPress={onDispute}
            disabled={actionInFlight}
            accessibilityRole="button"
          >
            <Text style={styles.disputeButtonText}>{DISPUTE_ACTION}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Final banner (HIRED / REJECTED / WITHDRAWN / EXPIRED)
// ---------------------------------------------------------------------------

function FinalBanner({
  icon,
  title,
  body,
  tone,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  tone: 'success' | 'neutral';
}) {
  return (
    <View
      style={[
        styles.finalBanner,
        tone === 'success'
          ? styles.finalBannerSuccess
          : styles.finalBannerNeutral,
      ]}
    >
      <View style={styles.finalBannerIcon}>{icon}</View>
      <View style={styles.finalBannerText}>
        <Text style={styles.finalBannerTitle}>{title}</Text>
        <Text style={styles.finalBannerBody}>{body}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

function TimelineCard({
  history,
  currentStage,
}: {
  history: CandidateHistoryItem[];
  currentStage: ApplicationStage;
}) {
  const items = [...history]
    .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at))
    .map((event) => ({
      label: eventTitle(event.kind, event.to_stage),
      sub: boardDate(event.occurred_at, true),
      state:
        event.to_stage === currentStage &&
        !isActiveStage(currentStage) &&
        currentStage !== 'HIRED'
          ? 'ended'
          : 'done',
    }));
  if (!items.length) return null;
  return (
    <View style={styles.timelineCard}>
      <Text style={styles.timelineTitle}>{WHERE_THINGS_STAND}</Text>
      <View style={styles.timelineList}>
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <View
              key={`${item.label}-${idx}`}
              style={isLast ? styles.timelineStepLast : styles.timelineStep}
            >
              <View style={styles.stepNodeCol}>
                {item.state === 'done' ? (
                  <CheckCircle size={20} color="#1F6B45" weight="fill" />
                ) : (
                  <XCircle size={20} color="#8A3E2A" weight="fill" />
                )}
                {!isLast && (
                  <View
                    style={[
                      styles.connectorLine,
                      item.state === 'done'
                        ? styles.lineGreen
                        : styles.lineBeige,
                    ]}
                  />
                )}
              </View>
              <View
                style={isLast ? styles.stepContentLast : styles.stepContent}
              >
                <Text style={styles.stepTitle}>{item.label}</Text>
                <Text style={styles.stepSub}>{item.sub}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Employer messages card
// ---------------------------------------------------------------------------

async function handleOpenMessageLink(rawUrl: string | null | undefined) {
  if (!rawUrl) return;
  const trimmed = rawUrl.trim();
  if (!trimmed) return;
  const fullUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const supported = await Linking.canOpenURL(fullUrl);
    if (supported) {
      await Linking.openURL(fullUrl);
    } else {
      AppAlert.alert('Cannot open link', 'Invalid URL link provided.');
    }
  } catch {
    AppAlert.alert('Could not open link', 'Unable to open the external link.');
  }
}

function EmployerMessagesCard({
  applicationId,
  employer,
  messages,
}: {
  applicationId: string;
  employer: string;
  messages: CandidateApplicationMessage[];
}) {
  if (!messages || messages.length === 0) return null;

  const countText = `${messages.length} ${
    messages.length === 1 ? 'update' : 'updates'
  }`;

  return (
    <View style={styles.employerMessagesCard}>
      {/* Header */}
      <View style={styles.messagesHeader}>
        <Text style={styles.messagesTitle}>Employer messages</Text>
        <Text style={styles.messagesCount}>{countText}</Text>
      </View>

      {/* Messages list */}
      <View style={styles.messagesList}>
        {messages.map((message, index) => {
          const isInterview = message.kind === 'INTERVIEW';
          const isAssessment = message.kind === 'ASSESSMENT';
          const label = isInterview
            ? 'Interview'
            : isAssessment
              ? 'Assessment'
              : 'Message';
          const isLast = index === messages.length - 1;

          return (
            <View
              key={message.id || String(index)}
              style={[styles.messageItem, isLast && styles.messageItemLast]}
            >
              {/* Kind badge and date */}
              <View style={styles.messageMetaRow}>
                <Text style={styles.messageKindText}>{label}</Text>
                {message.created_at ? (
                  <Text style={styles.messageDateText}>
                    {formatMessageDateTime(message.created_at)}
                  </Text>
                ) : null}
              </View>

              {/* Message body */}
              {message.body ? (
                <Text style={styles.messageBodyText}>{message.body}</Text>
              ) : null}

              {/* Scheduled date */}
              {message.scheduled_at ? (
                <View style={styles.scheduledRow}>
                  <CalendarBlank size={14} color="#5F6B80" weight="regular" />
                  <Text style={styles.scheduledText}>
                    <Text style={styles.scheduledPrefix}>Scheduled: </Text>
                    {formatMessageDateTime(message.scheduled_at)}
                  </Text>
                </View>
              ) : null}

              {/* Link action */}
              {message.link ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.messageLinkButton,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => void handleOpenMessageLink(message.link)}
                  accessibilityRole="link"
                  accessibilityLabel={
                    isInterview
                      ? 'Open invitation'
                      : isAssessment
                        ? 'Open assessment'
                        : 'Open link'
                  }
                >
                  <Text style={styles.messageLinkText}>
                    {isInterview
                      ? 'Open invitation'
                      : isAssessment
                        ? 'Open assessment'
                        : 'Open link'}
                  </Text>
                  <ArrowSquareOut size={14} color="#5F4DB2" weight="bold" />
                </Pressable>
              ) : null}
              <ReportMessage source={{
                type: 'employer',
                applicationId,
                messageId: message.id,
                employer: message.employer_name || employer,
                body: message.body,
              }} />
            </View>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFCF7',
  },
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxl,
    gap: 16,
    flexGrow: 1,
    maxWidth: Layout.maxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBarTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: Colors.navy,
  },
  changedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F7EFD6',
    borderRadius: 12,
    padding: 12,
  },
  changedBannerText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 16,
    color: '#7A5C0E',
  },
  loadingContainer: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 12,
  },
  errorText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    color: '#993A22',
    textAlign: 'center',
  },
  retryButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: '#5F4DB2',
  },
  retryButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  companyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 16,
  },
  companyBadge: {
    width: 48,
    height: 48,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  companyBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 15,
    lineHeight: 20,
  },
  companyInfo: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  companyTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: -0.4,
    color: Colors.navy,
  },
  companySub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 16,
    color: '#5F6B80',
  },
  stageBadgePill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD6C7',
  },
  stageBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 12,
    color: Colors.navy,
  },
  interviewCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eyebrowText: {
    fontFamily: Platform.select({
      ios: 'SpaceMono-Bold',
      android: 'SpaceMono-Bold',
      default: 'monospace',
    }),
    fontSize: 11,
    lineHeight: 12,
    letterSpacing: 1.2,
    color: '#5E4DB2',
  },
  interviewTitleText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.4,
    color: Colors.navy,
  },
  interviewDescText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  joinButton: {
    backgroundColor: '#5F4DB2',
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  hirePanel: {
    backgroundColor: '#F1EAF7',
    borderWidth: 1,
    borderColor: '#5F4DB2',
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },
  hirePanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  hirePanelIcon: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  hirePanelTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    color: '#4A3E8F',
  },
  hirePanelBody: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#3A4761',
  },
  hireButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  confirmButton: {
    flex: 1,
    backgroundColor: '#5F4DB2',
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmButtonText: {
    textAlign: 'center',
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  disputeButton: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD6C7',
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disputeButtonText: {
    textAlign: 'center',
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.navy,
  },
  finalBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderRadius: 20,
    padding: 16,
  },
  finalBannerSuccess: {
    backgroundColor: '#E6F1EA',
  },
  finalBannerNeutral: {
    backgroundColor: '#F4EFE4',
  },
  finalBannerIcon: {
    marginTop: 2,
  },
  finalBannerText: {
    flex: 1,
    gap: 4,
  },
  finalBannerTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: Colors.navy,
  },
  finalBannerBody: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#3A4761',
  },
  timelineCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 16,
    gap: 16,
  },
  timelineTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: Colors.navy,
  },
  timelineList: {
    gap: 0,
  },
  timelineStep: {
    flexDirection: 'row',
    gap: 12,
  },
  stepNodeCol: {
    alignItems: 'center',
    flexBasis: 20,
  },
  connectorLine: {
    width: 2,
    flex: 1,
    minHeight: 22,
  },
  lineGreen: {
    backgroundColor: '#1F6B45',
  },
  lineBeige: {
    backgroundColor: '#E7E0D4',
  },
  stepContent: {
    flex: 1,
    gap: 2,
    paddingBottom: 16,
  },
  stepTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.navy,
  },
  stepSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#5F6B80',
  },
  stepSubActive: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#5E4DB2',
  },
  timelineStepLast: {
    flexDirection: 'row',
    gap: 12,
  },
  circleNode: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#DDD6C7',
  },
  stepContentLast: {
    flex: 1,
    gap: 2,
  },
  stepTitleMuted: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: '#566073',
  },
  jobDescription: { marginTop: 24, gap: 12 },
  jobDescriptionHeading: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    lineHeight: 24,
    color: '#0A1931',
  },
  jobDescriptionNote: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 21,
    color: '#5F6B80',
  },
  jobDescriptionRetry: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: '#5F4DB2',
  },
  withdrawButton: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingVertical: 16,
  },
  withdrawButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: '#3A4761',
  },
  actionDisabled: {
    opacity: 0.5,
  },
  buttonPressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },
  employerMessagesCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },
  messagesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  messagesTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: '#0A1931',
  },
  messagesCount: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#5F6B80',
  },
  messagesList: {
    borderTopWidth: 1,
    borderTopColor: '#EEE9F3',
  },
  messageItem: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE9F3',
    gap: 8,
  },
  messageItemLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  messageMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  messageKindText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    lineHeight: 16,
    color: '#5F4DB2',
  },
  messageDateText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 14,
    color: '#5F6B80',
  },
  messageBodyText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#3A4761',
  },
  scheduledRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  scheduledText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 16,
    color: '#3A4761',
  },
  scheduledPrefix: {
    fontFamily: 'GeneralSans-Regular',
    color: '#5F6B80',
  },
  messageLinkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 4,
    paddingVertical: 4,
  },
  messageLinkText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    lineHeight: 16,
    color: '#5F4DB2',
  },
});
