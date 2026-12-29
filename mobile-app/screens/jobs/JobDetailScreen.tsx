import {postingRows} from '@/utils/postingRows';
/**
 * BharatPath - JobDetailScreen
 *
 * Implements S18 (Job detail) from `docs/screen-flows.md`, wired to the real
 * backend `GET /candidate/jobs/{id}` and `POST /candidate/applications`.
 *
 * ONE state-driven screen keyed on `eligibility` + `alreadyApplied`. The top
 * panel and bottom CTA vary by eligibility; everything else is shared.
 *
 * Key rules enforced here (R11 / invariants):
 *  - NO score benchmark slider, NO "+26"/"−14" delta pills, NO "ONE FIX
 *    CLOSES THE GAP" card. The score is never explained.
 *  - ELIGIBLE → "You can apply to this job" + "Apply with my profile" CTA.
 *  - BELOW_THRESHOLD → "Not eligible for this job yet" (neutral, not red) +
 *    "Keep looking" CTA (no apply).
 *  - SCORE_PENDING → there is no score: `scoreForJob` says why, and what to do.
 *  - Already applied → "You've applied" state, no second apply.
 *  - Apply sheet → POST /candidate/applications with full error handling:
 *      403 → re-render as not eligible
 *      409 score_pending → the same words as SCORE_PENDING above
 *      409 application_unavailable → "This job isn't open to applications"
 *      404 → back to feed
 *      402 → paywall (subscription required)
 */
import { JobDescriptionLinks, openJobWebsite } from '@/components/jobs/JobDescriptionLinks';
import { EmployerSafety } from '@/components/support/EmployerSafety';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'expo-router';
import { RecommendedJobsSection } from '@/components/jobs/RecommendedJobsSection';
import { ApplyResumePreview } from '@/components/jobs/ApplyResumePreview';
import { AiInterviewNotice } from '@/components/ai-interview/AiInterviewLabel';
import { isActiveStage, stageLabel, type ApplicationStage } from '@/types/application';
import {
  View,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  ActivityIndicator,
  Image,

  useWindowDimensions,
} from 'react-native';
import { Text } from '@/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  Buildings,
  CaretRight,
  ChartBar,
  CheckCircle,
  CurrencyInr,
  Clock,
  Handshake,
  Laptop,
  Lightning,
  MapPin,
  Paperclip,
  Star,
  XCircle,
  Info,
  Briefcase,
  ArrowSquareOut,
  GraduationCap,
  Gift,
  Translate,
  CalendarBlank,
} from 'phosphor-react-native';
import { Colors, Radii } from '@/theme/tokens';
import { JobBriefcaseArt, JobFooterWave, JobHeroBackdrop } from '@/components/jobs/JobHeroArt';
import { JobFeedback } from '@/components/jobs/JobFeedback';
import { getMyScore } from '@/services/api/scoring';
import { scoreForJob } from '@/screens/score/score-view';
import { uniqueLocations } from '@/utils/jobLocations';
import { BoardJobDetail, EligibilityStatus } from '@/types/job';
import {
  formatSalaryRangePaise,
  formatExperienceMonths,
  workModeLabel,
  getInitials,
} from '@/utils/helpers';
import {
  applyToJob,
  applyErrorMessage,
  classifyApplyError,
  getJobDetail,
  isEligibilityError,
  isJobGoneError,
  PROFILE_REVIEW_MESSAGE,
  PROFILE_REVIEW_SUPPORT_ROUTE,
} from '@/services/api/jobs';
import { AppToast } from '@/components/feedback/AppToast';
import { useSavedJob } from '@/services/api/savedJobs';
import { ApiError } from '@/services/api/client';
import { ScreeningQuestionsSheet } from '@/components/jobs/ScreeningQuestionsSheet';
import {
  carryOverAnswers,
  toSubmission,
  type CandidateScreening,
  type ScreeningAnswers,
} from '@/utils/screening';

// Label constants for structured job details from backend
const JOB_TYPE_LABELS: Record<string, string> = {
  BOTH: 'Full-time or part-time',
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  FREELANCE: 'Freelance',
};

const EMPLOYMENT_TYPE_LABELS: Record<string, string> = {
  PERMANENT: 'Permanent',
  TEMPORARY: 'Temporary',
  FIXED_TERM: 'Fixed term',
  APPRENTICESHIP: 'Apprenticeship',
};

const EDUCATION_LABELS: Record<string, string> = {
  NONE: 'No formal requirement',
  CLASS_10: '10th pass',
  CLASS_12: '12th pass',
  ITI: 'ITI',
  BELOW_10: 'Below Class 10',
  DIPLOMA: 'Diploma',
  GRADUATE: 'Graduate / Bachelor’s',
  POST_GRADUATE: 'Post Graduate / Master’s',
  DOCTORATE: 'Doctorate / PhD',
};

const NOTICE_PERIOD_LABELS: Record<string, string> = {
  IMMEDIATE: 'Immediate joiner',
  '15_DAYS': '15 days or less',
  '30_DAYS': '30 days or less',
  '60_DAYS': '60 days or less',
  '90_DAYS': '90 days or less',
  ANY: 'Flexible notice period',
};

const RELOCATION_LABELS: Record<string, string> = {
  REQUIRED: 'Relocation required',
  PREFERRED: 'Relocation preferred',
  NOT_REQUIRED: 'No relocation',
};

function formatDeadline(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

const SALARY_PERIOD: Record<string, string> = {
  HOURLY: 'per hour',
  DAILY: 'per day',
  MONTHLY: 'per month',
  ANNUAL: 'per year',
};

const SALARY_TYPE: Record<string, string> = {
  STIPEND: 'Internship stipend',
  INCENTIVE_ONLY: 'Incentive only',
  FIXED: 'Fixed',
  FIXED_PLUS_VARIABLE: 'Fixed + variable',
  PERFORMANCE_BASED: 'Performance-based',
};

const HIRING_TIMELINE: Record<string, string> = {
  WITHIN_1_WEEK: 'Within 1 week',
  WITHIN_2_WEEKS: 'Within 2 weeks',
  WITHIN_1_MONTH: 'Within 1 month',
  WITHIN_3_MONTHS: 'Within 3 months',
  FLEXIBLE: 'Flexible',
};

// The screen's palette (2026-12-01 mockup).
const NAVY = Colors.navy;
const MUTED = '#5F6B80';
const ICON = '#4A3E8F';
const LAVENDER = '#ECE7FA';
/** How far the lavender shapes reach below the safe area. */
const HERO_BACKDROP_HEIGHT = 300;

/** "Freshers welcome", "2 yrs - 5 yrs experience", or nothing. */
function experienceLabel(job: JobDisplay): string | null {
  if (job.experience_min_months == null) return null;
  const max = job.details?.compensation?.experience_max_months;
  if (job.experience_min_months === 0 && !max) return 'Freshers welcome';
  return [formatExperienceMonths(job.experience_min_months), max ? formatExperienceMonths(max) : null]
    .filter(Boolean)
    .join(' – ') + ' experience';
}

// Text strings extracted as constants so the JSX contains no literal
// apostrophes (react/no-unescaped-entities).
const TXT_APPLIED_TITLE = "You've applied to this job";
const TXT_APPLIED_SUB =
  "The employer will see your profile. You'll hear back under Track, Applications.";
const TXT_ELIGIBLE_TITLE = 'You can apply to this job';
const TXT_BELOW_TITLE = 'Not eligible for this job yet';
const TXT_BELOW_SUB =
  'Keep building your profile and check back. You can still see the details.';
const TXT_APPLIED_CTA_SUB = 'See it under Track, Applications';
const TXT_BELOW_CTA_SUB = 'There are other jobs that fit your profile';
const TXT_EXTERNAL_CTA_SUB = 'Opens employer application in your browser';

export interface JobDetailScreenProps {
  /** Full job detail from GET /candidate/jobs/{id}. */
  job: BoardJobDetail;
  /** Pull-to-refresh (2026-11-23). */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** True if the candidate already has an application for this job. */
  alreadyApplied?: boolean;
  applicationStage?: ApplicationStage | null;
  onViewApplication?: () => void;
  onBack?: () => void;
  /** Called after a successful apply, with the employer name. */
  onApplied?: (employerName: string, application: { id: string; created_at: string; job_title: string | null }) => void;
  /** Called when the job is gone (404) - usually navigate back. */
  onJobGone?: () => void;
  /** Called when subscription is required (402). */
  onSubscriptionRequired?: () => void;
}

type ApplyState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'done' }
  | { kind: 'gone' }
  | { kind: 'held' }
  | { kind: 'error'; message: string };

export function JobDetailScreen({
  job,
  alreadyApplied = false,
  applicationStage,
  onViewApplication,
  onBack,
  onApplied,
  onJobGone,
  onSubscriptionRequired,
  refreshing = false,
  onRefresh,
}: JobDetailScreenProps) {
  const router = useRouter();
  const [previewOpen, setPreviewOpen] = useState(false);
  // Local eligibility can flip to BELOW_THRESHOLD if the apply returns 403.
  const [eligibility, setEligibility] = useState<EligibilityStatus>(
    job.eligibility,
  );
  // The page opens on the copy the phone kept; the job is then read again.
  useEffect(() => {
    setEligibility(job.eligibility);
  }, [job]);
  // Why there is no score, asked only when that is what is in the way.
  const [scoreStatus, setScoreStatus] = useState<string>();
  useEffect(() => {
    if (eligibility !== 'SCORE_PENDING') return;
    let active = true;
    getMyScore()
      .then((score) => { if (active) setScoreStatus(score.status); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [eligibility, job]);
  const noScore = scoreForJob(scoreStatus);
  const [submitted, setSubmitted] = useState(false);
  const applied = submitted || alreadyApplied || !!applicationStage && (isActiveStage(applicationStage) || applicationStage === 'HIRED');
  const [applyState, setApplyState] = useState<ApplyState>({ kind: 'idle' });
  const submittingRef = useRef(false);
  // The screening form (2026-11-26): the questions being answered, kept
  // apart from `job` so a refresh never swaps them without saying so.
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [asked, setAsked] = useState<CandidateScreening | null>(null);
  const [answers, setAnswers] = useState<ScreeningAnswers>({});
  const [highlight, setHighlight] = useState<string[]>([]);
  const [serverProblems, setServerProblems] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const employerName = job.employer_name || 'Employer';
  // The bookmark (saved jobs, 2026-12-01): flips at once, and goes back with
  // a message if the server refuses.
  const bookmark = useSavedJob(job.id, job.saved);
  const toggleSaved = useCallback(async () => {
    if (bookmark.pending) return;
    const wasSaved = bookmark.saved;
    try {
      const now = await bookmark.toggle();
      if (now !== wasSaved) AppToast.success(now ? 'Saved to your jobs' : 'Removed from saved jobs');
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        AppToast.error('A membership is needed to save jobs.');
      } else if (err instanceof ApiError && err.code === 'job_not_found') {
        AppToast.error('This job is no longer open, so it cannot be saved.');
      } else if (err instanceof ApiError && err.status === 404) {
        // A 404 with no code is a route the server does not have: the API it
        // talks to predates saved jobs. Never blame the job for that.
        AppToast.error('Saving jobs is not available yet. Please try again later.');
      } else {
        AppToast.error(wasSaved ? 'Could not remove this job. Try again.' : 'Could not save this job. Try again.');
      }
    }
  }, [bookmark]);

  const isExternalApply = Boolean(
    job.can_apply_externally && job.details?.application?.external_url,
  );

  const reviewedResumeId = useRef<string | undefined>(undefined);
  const submitApplication = useCallback(async (screening: CandidateScreening | null, answersNow: ScreeningAnswers) => {
    // A ref, not state: two taps inside one render both saw 'idle' before.
    if (submittingRef.current || applyState.kind === 'submitting' || applied) return;
    submittingRef.current = true;
    setApplyState({ kind: 'submitting' });
    try {
      const application = await applyToJob(job.id, screening ? toSubmission(screening, answersNow) : null, reviewedResumeId.current);
      setSubmitted(true);
      setApplyState({ kind: 'done' });
      setPreviewOpen(false);
      setQuestionsOpen(false);
      onApplied?.(employerName, application);
    } catch (err) {
      const failure = classifyApplyError(err);
      if (failure.kind === 'questions_changed') {
        // The employer edited the questions while they were answering: show
        // the new ones, keeping every answer that still fits.
        try {
          const fresh = (await getJobDetail(job.id)).screening ?? { version: '', questions: [] };
          const carried = carryOverAnswers(screening?.questions ?? [], fresh.questions, answersNow);
          setAsked(fresh);
          setAnswers(carried.answers);
          setHighlight(carried.changed);
          setServerProblems({});
          setNotice(fresh.questions.length
            ? 'The employer updated these questions. Review your answers, then submit again.'
            : 'The employer removed their questions. Submit again to apply.');
          setPreviewOpen(false);
          setQuestionsOpen(true);
          setApplyState({ kind: 'idle' });
        } catch (reload) {
          setApplyState({ kind: 'error', message: applyErrorMessage(reload, 'We could not load the updated questions. Try again.') });
        }
        return;
      }
      if (failure.kind === 'answers_invalid') {
        setServerProblems(failure.problems);
        setApplyState({ kind: 'error', message: 'Some answers need another look.' });
        return;
      }
      if (failure.kind === 'under_review') {
        // Held for a review (2026-11-26): say so, and where to get help.
        // Never "the job is closed" -- the job is open; the profile is not.
        setPreviewOpen(false);
        setQuestionsOpen(false);
        setApplyState({ kind: 'held' });
        return;
      }
      if (isJobGoneError(err)) {
        setPreviewOpen(false);
        setQuestionsOpen(false);
        setApplyState({ kind: 'gone' });
        return;
      }
      if (err instanceof ApiError && err.status === 402) {
        setPreviewOpen(false);
        setQuestionsOpen(false);
        setApplyState({
          kind: 'error',
          message: 'A membership is required to apply.',
        });
        onSubscriptionRequired?.();
        return;
      }
      if (isEligibilityError(err)) {
        // 403 → re-render as not eligible.
        setEligibility('BELOW_THRESHOLD');
        setPreviewOpen(false);
        setQuestionsOpen(false);
        setApplyState({ kind: 'idle' });
        return;
      }
      if (err instanceof ApiError && err.code === 'score_pending') {
        setEligibility('SCORE_PENDING');
        setPreviewOpen(false);
        setQuestionsOpen(false);
      }
      const message = applyErrorMessage(
        err,
        'We could not submit your application. Try again.',
      );
      setApplyState({ kind: 'error', message });
    } finally {
      submittingRef.current = false;
    }
  }, [
    applyState.kind,
    applied,
    job.id,
    onApplied,
    employerName,
    onSubscriptionRequired,
  ]);

  // Once the windows have closed: a message shown over one closes with it.
  useEffect(() => {
    if (applyState.kind === 'gone') {
      setApplyState({ kind: 'error', message: 'This job is no longer open.' });
      onJobGone?.();
    } else if (applyState.kind === 'held') {
      setApplyState({ kind: 'error', message: PROFILE_REVIEW_MESSAGE });
      AppToast.errorWithAction(PROFILE_REVIEW_MESSAGE, {
        label: 'Contact support',
        onPress: () => router.push(PROFILE_REVIEW_SUPPORT_ROUTE as never),
      });
    }
  }, [applyState.kind, onJobGone, router]);

  // A company's own career-site job skips the resume check and just opens the
  // site, so it passes no resume; the in-app path always passes one.
  const handleApply = useCallback(async (resumeId?: string) => {
    if (isExternalApply && job.details?.application?.external_url) {
      await openJobWebsite(job.details.application.external_url);
      return;
    }
    reviewedResumeId.current = resumeId;
    if ((job.screening?.questions.length ?? 0) > 0) {
      // The employer's questions come after the resume check; the answers
      // are sent with the application in one request.
      if (!asked) setAsked(job.screening ?? null);
      setPreviewOpen(false);
      setApplyState({ kind: 'idle' });
      setQuestionsOpen(true);
      return;
    }
    await submitApplication(null, {});
  }, [isExternalApply, job.details?.application?.external_url, job.screening, asked, submitApplication]);

  // An application that is no longer active (withdrawn, rejected, expired)
  // still has a page worth opening; an active one is the banner itself.
  const pastApplication = !!applicationStage && !applied;

  return (
    <JobDetailLayout
      job={job}
      refreshing={refreshing}
      onRefresh={onRefresh}
      onBack={onBack}
      bookmark={
        <Pressable
          style={({ pressed }) => [
            styles.roundBtn,
            bookmark.saved && styles.roundBtnActive,
            pressed && styles.buttonPressed,
          ]}
          onPress={() => void toggleSaved()}
          disabled={bookmark.pending}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={bookmark.saved ? 'Remove from saved jobs' : 'Save this job'}
          accessibilityState={{ selected: bookmark.saved, busy: bookmark.pending }}
        >
          <BookmarkSimple
            size={20}
            color={bookmark.saved ? Colors.brandAccent : Colors.navy}
            weight={bookmark.saved ? 'fill' : 'bold'}
          />
        </Pressable>
      }
      banner={
        <>
          <EligibilityBanner
            eligibility={eligibility}
            noScore={noScore}
            experienceMet={job.experience_met !== false}
            applied={applied}
            stage={applicationStage ?? null}
            onApply={isExternalApply || eligibility !== 'ELIGIBLE' ? undefined : () => { setApplyState({ kind: 'idle' }); setPreviewOpen(true); }}
            onViewApplication={onViewApplication}
          />
          {pastApplication ? (
            <Pressable accessibilityRole="button" onPress={onViewApplication} hitSlop={6}>
              <Text style={styles.applicationLink}>
                {stageLabel(applicationStage as ApplicationStage)}: view your application
              </Text>
            </Pressable>
          ) : null}
        </>
      }
      footer={
        <>
          <BottomCTA
            eligibility={eligibility}
            noScore={noScore}
            onGetScore={() => router.push('/resume-details' as never)}
            experienceMet={job.experience_met !== false}
            applied={applied}
            applyState={applyState}
            isExternal={isExternalApply}
            onApply={() => {
              setApplyState({ kind: 'idle' });
              if (isExternalApply) void handleApply();
              else setPreviewOpen(true);
            }}
            onBack={onBack}
            onViewApplication={onViewApplication}
          />
          {applyState.kind === 'error' && (
            <Text style={styles.applyErrorText}>{applyState.message}</Text>
          )}
        </>
      }
    >
      <ScreeningQuestionsSheet
        visible={questionsOpen}
        jobTitle={job.title}
        companyName={employerName}
        screening={asked}
        answers={answers}
        onAnswersChange={setAnswers}
        highlight={highlight}
        serverProblems={serverProblems}
        notice={notice}
        submitting={applyState.kind === 'submitting'}
        submitError={applyState.kind === 'error' ? applyState.message : undefined}
        onClose={() => setQuestionsOpen(false)}
        onSubmit={() => void submitApplication(asked && asked.questions.length ? asked : null, answers)}
      />
      <ApplyResumePreview key={job.id} visible={previewOpen} jobTitle={job.title} companyName={employerName} external={isExternalApply} submitting={applyState.kind === 'submitting'} submitError={applyState.kind === 'error' ? applyState.message : undefined} onClose={() => setPreviewOpen(false)} onConfirm={handleApply} onEditResume={() => { setPreviewOpen(false); router.push('/resume-details' as any); }}/>
    </JobDetailLayout>
  );
}

export type JobDisplay = Pick<BoardJobDetail,
  'id' | 'title' | 'employer_name' | 'employer_logo_url' | 'skills' | 'description' |
  'details' | 'location' | 'work_mode' | 'experience_min_months' | 'salary_min_minor' |
  'salary_max_minor' | 'salary_disclosed'
> & Partial<Pick<BoardJobDetail, 'ai_interview'>> & { salaryLabel?: string };

export function JobDetailLayout({
  job, refreshing = false, onRefresh, onBack, bookmark, banner, footer, children, source,
}: {
  job: JobDisplay;
  refreshing?: boolean;
  onRefresh?: () => void;
  onBack?: () => void;
  bookmark?: React.ReactNode;
  banner?: React.ReactNode;
  footer: React.ReactNode;
  children?: React.ReactNode;
  source?: React.ReactNode;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [logoFailed, setLogoFailed] = useState(false);
  const employerName = job.employer_name || 'Employer';
  const initials = getInitials(employerName);
  const jobTypeLabel = job.details?.basics?.job_type
    ? JOB_TYPE_LABELS[job.details.basics.job_type] || job.details.basics.job_type
    : null;
  const employmentTypeLabel = job.details?.basics?.employment_type
    ? EMPLOYMENT_TYPE_LABELS[job.details.basics.employment_type] || job.details.basics.employment_type
    : null;

  const department = job.details?.basics?.department?.trim() || null;
  const urgent = job.details?.hiring?.priority === 'URGENT';


  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={Colors.brandAccent}
              colors={[Colors.brandAccent]}
              progressViewOffset={insets.top + 48}
            />
          ) : undefined
        }
      >
        <JobHeroBackdrop width={width} height={insets.top + HERO_BACKDROP_HEIGHT} />
        <View style={[styles.briefcase, { top: insets.top + 48 }]}>
          <JobBriefcaseArt size={Math.min(140, width * 0.34)} />
        </View>

        {/* Who is hiring, for what */}
        <View style={[styles.hero, { paddingTop: insets.top + 62 }]}>
          <View style={styles.logoTile}>
            {job.employer_logo_url && !logoFailed ? (
              <Image
                source={{ uri: job.employer_logo_url }}
                accessibilityLabel={`${employerName} logo`}
                resizeMode="contain"
                onError={() => setLogoFailed(true)}
                style={styles.logoImage}
              />
            ) : (
              <Text style={styles.logoInitials}>{initials}</Text>
            )}
          </View>
          <Text accessibilityRole="header" style={styles.title}>{job.title}</Text>
          <Text style={styles.company}>{employerName}</Text>
          <EmployerSafety
            jobId={job.id}
            name={employerName}
            content={job.title + '\n' + (job.description ?? '')}
            onChange={(blocked) => { if (blocked) onBack?.(); }}
          />

          {jobTypeLabel || employmentTypeLabel || department || urgent ? (
            <View style={styles.chipRow}>
              {jobTypeLabel ? (
                <View style={styles.chip}>
                  <Briefcase size={14} color={Colors.brandAccent} weight="fill" />
                  <Text style={styles.chipText}>{jobTypeLabel}</Text>
                </View>
              ) : null}
              {employmentTypeLabel ? (
                <View style={styles.chip}>
                  <Handshake size={14} color={Colors.brandAccent} weight="fill" />
                  <Text style={styles.chipText}>{employmentTypeLabel}</Text>
                </View>
              ) : null}
              {department ? (
                <View style={styles.chip}>
                  <Buildings size={14} color={Colors.brandAccent} weight="duotone" />
                  <Text style={styles.chipText}>{department}</Text>
                </View>
              ) : null}
              {urgent ? (
                <View style={[styles.chip, styles.chipUrgent]}>
                  <Lightning size={14} color={Colors.amber.fg} weight="fill" />
                  <Text style={[styles.chipText, { color: Colors.amber.fg }]}>Hiring urgently</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        <View style={styles.content}>
          {banner}

          {job.ai_interview ? <AiInterviewNotice kind={job.ai_interview} /> : null}

          <JobDescriptionSections job={job} />

          {source}
          {!source && (
            <RecommendedJobsSection kind="matching-profile" limit={5} excludeJobId={job.id} heading="Recommended jobs" onJobPress={(id, exposure) => router.push({ pathname: '/job-detail', params: { id, exposure } } as any)} onBrowseJobs={() => router.push('/jobs' as any)} />
          )}
          <JobFeedback />
        </View>
      </ScrollView>

      {/* Back and bookmark float over the backdrop and stay put */}
      <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable
          style={({ pressed }) => [styles.roundBtn, pressed && styles.buttonPressed]}
          onPress={onBack}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Back to jobs"
        >
          <ArrowLeft size={20} color={Colors.navy} weight="bold" />
        </Pressable>
        {bookmark}
      </View>

      <View style={styles.stickyFooter}>
        <JobFooterWave width={width} />
        <View style={styles.bottomCtaContainer}>
          {footer}
        </View>
      </View>
      {children}
    </View>
  );
}

export function CompanyApplyButton({ onApply }: { onApply: () => void }) {
  return (
    <>
      <Pressable
        style={({ pressed }) => [styles.applyBtn, pressed && styles.buttonPressed]}
        onPress={onApply}
        accessibilityRole="button"
        accessibilityLabel="Apply on company site"
      >
        <Text style={styles.applyBtnText}>Apply on company site</Text>
        <ArrowSquareOut size={20} color="#FFFFFF" weight="bold" />
      </Pressable>
      <Text style={styles.applySubtext}>{TXT_EXTERNAL_CTA_SUB}</Text>
    </>
  );
}

// ─── Job description (shared, 2026-11-23; redesigned 2026-12-01) ──
/**
 * Everything the employer wrote about the job: the "Job details" card
 * (work type, experience, openings, places, pay, industry), the deadline,
 * then the role, skills, qualifications, education, requirements, hiring
 * process and benefits. Shown on the job screen and, under "Withdraw
 * application", on the application detail, so both read exactly the same.
 *
 * Never shows `min_score`, a gap, or anything about age or gender: the
 * candidate projection carries none of them (invariant 5, R11).
 */
export function JobDescriptionSections({ job }: { job: JobDisplay }) {
  const details = job.details;

  const primarySkill = details?.skills?.primary?.trim() || null;
  const skillYears = new Map(
    (details?.skills?.experience ?? []).map((e) => [e.skill.toLowerCase(), e.years]),
  );
  const mustHave = job.skills;
  const preferredSkills = [
    ...(details?.content?.nice_to_have_skills || []),
    ...(details?.skills?.preferred || []),
    ...(details?.skills?.tools || []),
  ].filter(
    (s, idx, arr) =>
      Boolean(s) &&
      arr.findIndex((o) => o.toLowerCase() === s.toLowerCase()) === idx &&
      !mustHave.some((m) => m.toLowerCase() === s.toLowerCase()),
  );

  const responsibilities = details?.content?.responsibilities || [];
  const reqQualifications = details?.content?.required_qualifications || [];
  const prefQualifications = details?.content?.preferred_qualifications || [];
  const benefits = details?.content?.benefits || [];

  const eduMinimum = details?.education?.minimum
    ? EDUCATION_LABELS[details.education.minimum] || details.education.minimum
    : null;
  const withSpecialisation = (q?: string, sp?: string) =>
    q ? `${q}${sp ? ` (${sp})` : ''}` : null;
  const ugInfo = withSpecialisation(details?.education?.ug_qualification, details?.education?.ug_specialization);
  const pgInfo = withSpecialisation(details?.education?.pg_qualification, details?.education?.pg_specialization);
  const certs = details?.education?.certifications || [];
  const hasEducation = Boolean(eduMinimum || ugInfo || pgInfo || certs.length > 0);

  const noticePeriod = details?.requirements?.notice_period
    ? NOTICE_PERIOD_LABELS[details.requirements.notice_period] || details.requirements.notice_period
    : null;
  const relocation = details?.requirements?.relocation
    ? RELOCATION_LABELS[details.requirements.relocation] || details.requirements.relocation
    : null;
  const languages = details?.requirements?.languages || [];
  const workAuth = details?.requirements?.work_authorization || null;
  const relocationHelp = details?.location?.relocation_assistance === true;
  const shift = details?.requirements?.shift?.toLowerCase();
  const travel = details?.requirements?.travel?.replace('_',' ').toLowerCase();
  const hasRequirements = Boolean(shift || travel || noticePeriod || relocation || languages.length > 0 || workAuth || relocationHelp);

  const rounds = details?.hiring?.interview_rounds || [];
  const timeline = details?.hiring?.timeline ? HIRING_TIMELINE[details.hiring.timeline] : null;
  const joining = formatDeadline(details?.hiring?.expected_joining_date);
  const extraDocs = [
    details?.application?.cover_letter_required ? 'a cover letter' : null,
    details?.application?.portfolio_required ? 'a portfolio' : null,
  ].filter(Boolean) as string[];
  const hasHiring = rounds.length > 0 || Boolean(timeline || joining) || extraDocs.length > 0;

  const deadline = formatDeadline(details?.application?.deadline);

  return (
    <View style={styles.sections}>
      <JobDetailsCard job={job} />

      {deadline ? (
        <View style={styles.deadlineStrip} accessible accessibilityLabel={`Application deadline: ${deadline}`}>
          <CalendarBlank size={20} color={Colors.brandAccent} weight="duotone" />
          <Text style={styles.deadlineText}>
            Application deadline: <Text style={styles.deadlineBold}>{deadline}</Text>
          </Text>
        </View>
      ) : null}

{details?.posting&&postingRows(details.posting,details.compensation?.period).length>0?<Section title="Work and interview details">{postingRows(details.posting,details.compensation?.period).map(([k,v])=><Text key={k} style={styles.bodyText}><Text style={{fontWeight:'700'}}>{k}</Text>{" · "+v}</Text>)}{details.posting.latitude!=null&&details.posting.longitude!=null?<Text accessibilityRole="link" style={{color:'#2751a4'}} onPress={()=>void openJobWebsite('https://www.openstreetmap.org/?mlat='+details.posting?.latitude+'&mlon='+details.posting?.longitude)}>View office on map</Text>:null}</Section>:null}
      {job.description ? (
        <Section title="About the role">
          <JobDescriptionLinks formatted={details?.posting?.formatted_description} text={job.description} style={styles.bodyText} />
        </Section>
      ) : null}

      {responsibilities.length > 0 ? (
        <Section title="What you'll do">
          <BulletList items={responsibilities} />
        </Section>
      ) : null}

      {mustHave.length > 0 || preferredSkills.length > 0 ? (
        <Section title="Skills">
          {mustHave.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.subheading}>Must have</Text>
              <View style={styles.chipWrap}>
                {mustHave.map((skill) => {
                  const isPrimary = primarySkill?.toLowerCase() === skill.toLowerCase();
                  const years = skillYears.get(skill.toLowerCase());
                  return (
                    <View key={skill} style={[styles.skillChip, isPrimary && styles.skillChipPrimary]}>
                      {isPrimary ? <Star size={12} color="#FFFFFF" weight="fill" /> : null}
                      <Text style={[styles.skillChipText, isPrimary && styles.skillChipPrimaryText]}>
                        {skill}
                        {years ? `, ${years}+ ${years === 1 ? 'yr' : 'yrs'}` : ''}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}
          {preferredSkills.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.subheading}>Good to have</Text>
              <View style={styles.chipWrap}>
                {preferredSkills.map((skill) => (
                  <View key={skill} style={styles.skillChipOutline}>
                    <Text style={styles.skillChipOutlineText}>{skill}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </Section>
      ) : null}

      {reqQualifications.length > 0 || prefQualifications.length > 0 ? (
        <Section title="Qualifications">
          {reqQualifications.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.subheading}>Required</Text>
              <BulletList items={reqQualifications} />
            </View>
          ) : null}
          {prefQualifications.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.subheading}>Preferred</Text>
              <BulletList items={prefQualifications} muted />
            </View>
          ) : null}
        </Section>
      ) : null}

      {hasEducation ? (
        <Section title="Education">
          <View style={styles.pairList}>
            {eduMinimum ? <Pair icon={<GraduationCap size={18} color={ICON} />} label="Minimum" value={eduMinimum} /> : null}
            {ugInfo ? <Pair icon={<GraduationCap size={18} color={ICON} />} label="Undergraduate" value={ugInfo} /> : null}
            {pgInfo ? <Pair icon={<GraduationCap size={18} color={ICON} />} label="Postgraduate" value={pgInfo} /> : null}
          </View>
          {certs.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.subheading}>Certifications</Text>
              <View style={styles.chipWrap}>
                {certs.map((c) => (
                  <View key={c} style={styles.skillChipOutline}>
                    <Text style={styles.skillChipOutlineText}>{c}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </Section>
      ) : null}

      {hasRequirements ? (
        <Section title="Before you apply">
          <View style={styles.pairList}>
            {shift ? <Pair icon={<Clock size={18} color={ICON} />} label="Work shift" value={shift}/> : null}
            {travel ? <Pair icon={<Briefcase size={18} color={ICON} />} label="Work travel" value={travel}/> : null}
            {noticePeriod ? <Pair icon={<Clock size={18} color={ICON} />} label="Notice period" value={noticePeriod} /> : null}
            {languages.length > 0 ? <Pair icon={<Translate size={18} color={ICON} />} label="Languages" value={languages.join(', ')} /> : null}
            {relocation ? <Pair icon={<MapPin size={18} color={ICON} />} label="Relocation" value={relocation + (relocationHelp ? ', with assistance' : '')} /> : null}
            {!relocation && relocationHelp ? <Pair icon={<MapPin size={18} color={ICON} />} label="Relocation" value="Assistance offered" /> : null}
            {workAuth ? <Pair icon={<Briefcase size={18} color={ICON} />} label="Work authorisation" value={workAuth} /> : null}
          </View>
        </Section>
      ) : null}

      {hasHiring ? (
        <Section title="How hiring works">
          {timeline || joining ? (
            <View style={styles.pairList}>
              {timeline ? <Pair icon={<Clock size={18} color={ICON} />} label="Timeline" value={timeline} /> : null}
              {joining ? <Pair icon={<CalendarBlank size={18} color={ICON} />} label="Expected joining" value={joining} /> : null}
            </View>
          ) : null}
          {rounds.length > 0 ? (
            <View>
              {rounds.map((round, idx) => (
                <View key={`${idx}-${round}`} style={styles.roundRow}>
                  <View style={styles.roundRail}>
                    <View style={styles.roundDot}>
                      <Text style={styles.roundNumber}>{idx + 1}</Text>
                    </View>
                    {idx < rounds.length - 1 ? <View style={styles.roundLine} /> : null}
                  </View>
                  <Text style={styles.roundText}>{round}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {extraDocs.length > 0 ? (
            <View style={styles.docsNote}>
              <Paperclip size={16} color={MUTED} weight="bold" />
              <Text style={styles.docsNoteText}>The employer also asks for {extraDocs.join(' and ')}.</Text>
            </View>
          ) : null}
        </Section>
      ) : null}

      {benefits.length > 0 ? (
        <Section title="Benefits">
          <View style={styles.chipWrap}>
            {benefits.map((benefit, idx) => (
              <View key={idx} style={styles.benefitChip}>
                <Gift size={14} color={Colors.green.fg} weight="duotone" />
                <Text style={styles.benefitChipText}>{benefit}</Text>
              </View>
            ))}
          </View>
        </Section>
      ) : null}
    </View>
  );
}

/** The "Job details" card: the facts a candidate scans first. */
function JobDetailsCard({ job }: { job: JobDisplay }) {
  const details = job.details;
  const jobType = details?.basics?.job_type
    ? JOB_TYPE_LABELS[details.basics.job_type] || details.basics.job_type
    : null;
  const employmentType = details?.basics?.employment_type
    ? EMPLOYMENT_TYPE_LABELS[details.basics.employment_type] || details.basics.employment_type
    : null;
  const typeLine = [jobType, employmentType, job.work_mode ? workModeLabel(job.work_mode) : null]
    .filter(Boolean)
    .join(' · ');
  const experience = experienceLabel(job);
  const openings = details?.basics?.openings ?? null;
  const places = uniqueLocations(job);
  const isSalaryDisclosed = job.salary_disclosed !== false && details?.compensation?.disclosed !== false;
  const salary = job.salaryLabel ?? (isSalaryDisclosed
    ? details?.compensation?.salary_type==="INCENTIVE_ONLY"?"Incentive only":[
        `${formatSalaryRangePaise(job.salary_min_minor, job.salary_max_minor)} ${SALARY_PERIOD[details?.compensation?.period || 'MONTHLY'] ?? 'per month'}`,
        details?.compensation?.salary_type ? SALARY_TYPE[details.compensation.salary_type] : null,
        details?.compensation?.negotiable ? 'Negotiable' : null,
      ].filter(Boolean).join(' · ')
    : 'Salary not disclosed');
  const field = [details?.basics?.category, details?.basics?.industry]
    .map((part) => part?.trim())
    .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
    .join(' / ');

  return (
    <View style={styles.detailsCard}>
      <View style={styles.detailsHead}>
        <Briefcase size={24} color={Colors.brandAccent} weight="duotone" />
        <Text accessibilityRole="header" style={styles.detailsTitle}>Job details</Text>
      </View>
      {typeLine ? <DetailRow icon={<Laptop size={20} color={ICON} />} text={typeLine} /> : null}
      {experience ? <DetailRow icon={<Clock size={20} color={ICON} />} text={experience} /> : null}
      {openings ? <DetailRow icon={<Star size={20} color={ICON} />} text={`${openings} ${openings === 1 ? 'opening' : 'openings'}`} /> : null}
      {places.length > 0 ? <DetailRow icon={<MapPin size={20} color={ICON} />} text={places.join(' · ')} /> : null}
      <DetailRow icon={<CurrencyInr size={20} color={ICON} />} text={salary} />
      {field ? <DetailRow icon={<ChartBar size={20} color={ICON} />} text={field} /> : null}
    </View>
  );
}

function DetailRow({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <View style={styles.detailRow}>
      <View style={styles.detailIcon}>{icon}</View>
      <Text style={styles.detailText}>{text}</Text>
    </View>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Pair({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <View style={styles.pair}>
      {icon}
      <Text style={styles.pairText}>
        <Text style={styles.pairLabel}>{label}  </Text>
        {value}
      </Text>
    </View>
  );
}

function BulletList({ items, muted }: { items: string[]; muted?: boolean }) {
  return (
    <View style={styles.bulletList}>
      {items.map((item, idx) => (
        <View key={idx} style={styles.bulletRow}>
          <View style={[styles.bulletDot, muted && styles.bulletDotMuted]} />
          <Text style={styles.bulletText}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

// ─── Eligibility banner (below the chips) ────────────────────────

function EligibilityBanner({
  eligibility,
  noScore,
  experienceMet = true,
  applied,
  stage,
  onApply,
  onViewApplication,
}: {
  eligibility: EligibilityStatus;
  noScore: ReturnType<typeof scoreForJob>;
  experienceMet?: boolean;
  applied: boolean;
  stage: ApplicationStage | null;
  onApply?: () => void;
  onViewApplication?: () => void;
}) {
  if (applied) {
    const title = stage && stage !== 'SUBMITTED' ? `Application: ${stageLabel(stage)}` : TXT_APPLIED_TITLE;
    return (
      <Pressable
        onPress={onViewApplication}
        accessibilityRole="button"
        accessibilityLabel={`${title}. View application`}
        style={({ pressed }) => [styles.banner, styles.bannerApplied, pressed && styles.buttonPressed]}
      >
        <CheckCircle size={22} color={Colors.brandAccent} weight="fill" />
        <View style={styles.bannerBody}>
          <Text style={[styles.bannerTitle, { color: '#4A3E8F' }]}>{title}</Text>
          <Text style={styles.bannerSub}>{TXT_APPLIED_SUB}</Text>
        </View>
        <CaretRight size={18} color="#4A3E8F" weight="bold" />
      </Pressable>
    );
  }

  if (!experienceMet) {
    return (
      <View style={[styles.banner, styles.bannerNeutral]}>
        <XCircle size={26} color={MUTED} weight="fill" />
        <View style={styles.bannerBody}>
          <Text style={styles.bannerTitle}>Experience requirement unmet</Text>
          <Text style={styles.bannerSub}>Your profile does not match the experience required for this role.</Text>
        </View>
      </View>
    );
  }

  switch (eligibility) {
    case 'ELIGIBLE':
      return (
        <Pressable
          onPress={onApply}
          disabled={!onApply}
          accessibilityRole={onApply ? 'button' : undefined}
          accessibilityLabel={onApply ? `${TXT_ELIGIBLE_TITLE}. Review resume and apply` : TXT_ELIGIBLE_TITLE}
          style={({ pressed }) => [styles.banner, styles.bannerEligible, pressed && onApply && styles.buttonPressed]}
        >
          <CheckCircle size={22} color={Colors.green.fg} weight="fill" />
          <Text style={[styles.bannerTitle, styles.bannerBody, { color: Colors.green.fg }]}>{TXT_ELIGIBLE_TITLE}</Text>
          {onApply ? <CaretRight size={18} color={NAVY} weight="bold" /> : null}
        </Pressable>
      );
    case 'BELOW_THRESHOLD':
      // Neutral, not red (R11 - never shame the score).
      return (
        <View style={[styles.banner, styles.bannerNeutral]}>
          <XCircle size={26} color={MUTED} weight="fill" />
          <View style={styles.bannerBody}>
            <Text style={styles.bannerTitle}>{TXT_BELOW_TITLE}</Text>
            <Text style={styles.bannerSub}>{TXT_BELOW_SUB}</Text>
          </View>
        </View>
      );
    case 'SCORE_PENDING':
      return (
        <View style={[styles.banner, styles.bannerNeutral]}>
          <Info size={26} color={MUTED} weight="fill" />
          <View style={styles.bannerBody}>
            <Text style={styles.bannerTitle}>{noScore.title}</Text>
            <Text style={styles.bannerSub}>{noScore.message}</Text>
          </View>
        </View>
      );
    default:
      return null;
  }
}

// ─── Bottom CTA (varies by eligibility + applied) ───────────────

interface BottomCTAProps {
  eligibility: EligibilityStatus;
  noScore: ReturnType<typeof scoreForJob>;
  onGetScore: () => void;
  applied: boolean;
  applyState: ApplyState;
  isExternal?: boolean;
  onApply: () => void;
  onBack?: () => void;
  onViewApplication?: () => void;
}

function BottomCTA({
  eligibility,
  noScore,
  onGetScore,
  experienceMet = true,
  applied,
  applyState,
  isExternal,
  onApply,
  onBack,
  onViewApplication,
}: BottomCTAProps & { experienceMet?: boolean }) {
  if (applied) {
    return (
      <>
        <Pressable accessibilityRole="button" onPress={onViewApplication} style={({ pressed }) => [styles.appliedBtn, pressed && styles.buttonPressed]}>
          <CheckCircle size={20} color="#FFFFFF" weight="fill" />
          <Text style={styles.applyBtnText}>View application</Text>
        </Pressable>
        <Text style={styles.applySubtext}>{TXT_APPLIED_CTA_SUB}</Text>
      </>
    );
  }

  if (!experienceMet) {
    return (
      <>
        <Pressable
          style={({ pressed }) => [styles.keepLookingBtn, pressed && styles.buttonPressed]}
          onPress={onBack}
          accessibilityRole="button"
        >
          <Text style={styles.keepLookingBtnText}>Experience requirement unmet</Text>
        </Pressable>
      </>
    );
  }

  if (eligibility === 'BELOW_THRESHOLD') {
    return (
      <>
        <Pressable
          style={({ pressed }) => [styles.keepLookingBtn, pressed && styles.buttonPressed]}
          onPress={onBack}
          accessibilityRole="button"
        >
          <Text style={styles.keepLookingBtnText}>Keep looking</Text>
        </Pressable>
        <Text style={styles.applySubtext}>{TXT_BELOW_CTA_SUB}</Text>
      </>
    );
  }

  if (eligibility === 'SCORE_PENDING') {
    // The banner above says why; the button is there when there is a next step.
    return noScore.action ? (
      <Pressable
        style={({ pressed }) => [styles.applyBtn, pressed && styles.buttonPressed]}
        onPress={onGetScore}
        accessibilityRole="button"
      >
        <Text style={styles.applyBtnText}>{noScore.action}</Text>
      </Pressable>
    ) : (
      <View style={styles.disabledBtn}>
        <Text style={styles.disabledBtnText}>{noScore.title}</Text>
      </View>
    );
  }

  // ELIGIBLE
  const submitting = applyState.kind === 'submitting';

  if (isExternal) return <CompanyApplyButton onApply={onApply} />;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.applyBtn,
        pressed && styles.buttonPressed,
        submitting && styles.applyBtnSubmitting,
      ]}
      onPress={onApply}
      disabled={submitting}
      accessibilityRole="button"
      accessibilityLabel="Review resume and apply"
    >
      {submitting ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <>
          <Text style={styles.applyBtnText}>Review resume & apply</Text>
          <ArrowRight size={19} color="#FFFFFF" weight="bold" />
        </>
      )}
    </Pressable>
  );
}

// ─── Styles ────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.offWhite },
  scrollContent: { flexGrow: 1, paddingBottom: 28 },
  briefcase: { position: 'absolute', right: 10 },

  // Back and bookmark
  topBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  roundBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    shadowColor: '#5F4DB2',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  roundBtnActive: { backgroundColor: LAVENDER },

  // Hero
  hero: { paddingHorizontal: 20, paddingBottom: 18, gap: 4 },
  logoTile: {
    width: 52,
    height: 52,
    borderRadius: 15,
    backgroundColor: '#ECE7FA',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: 10,
  },
  logoImage: { width: 52, height: 52, backgroundColor: '#FFFFFF' },
  logoInitials: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 24, color: '#4A3E8F' },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 22, lineHeight: 28, letterSpacing: -0.3, color: NAVY },
  company: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: MUTED },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radii.pill,
    backgroundColor: '#EFEBFA',
  },
  chipUrgent: { backgroundColor: Colors.amber.bg },
  chipText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 12.5, lineHeight: 16, color: '#4A3E8F' },

  content: { paddingHorizontal: 16, gap: 12 },
  applicationLink: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.brandAccent, marginTop: -6, paddingHorizontal: 4 },

  // Eligibility banner
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  bannerEligible: { backgroundColor: '#EAF5EE', borderWidth: 1, borderColor: 'rgba(31, 107, 69, 0.08)' },
  bannerApplied: { backgroundColor: LAVENDER },
  bannerNeutral: { backgroundColor: Colors.surface.tint, borderWidth: 1, borderColor: Colors.surface.hairline, alignItems: 'flex-start' },
  bannerBody: { flex: 1, gap: 2 },
  bannerTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: NAVY },
  bannerSub: { fontFamily: 'GeneralSans-Regular', fontSize: 12.5, lineHeight: 18, color: MUTED },

  // The description, shared with the application detail
  sections: { gap: 12 },
  detailsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#EFEBF7',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
    shadowColor: '#5F4DB2',
    shadowOpacity: 0.07,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  detailsHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  detailsTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 22, color: NAVY },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  detailIcon: { width: 22, alignItems: 'center' },
  detailText: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: NAVY },
  deadlineStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: Radii.pill,
    backgroundColor: '#EEEAFB',
  },
  deadlineText: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: '#5F4DB2' },
  deadlineBold: { fontFamily: 'GeneralSans-Semibold', color: '#4A3E8F' },

  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#EFEBF7',
    padding: 16,
    gap: 10,
  },
  sectionTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: NAVY },
  subheading: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: MUTED },
  bodyText: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: Colors.text.primary },
  group: { gap: 8 },

  bulletList: { gap: 10 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  bulletDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.brandAccent, marginTop: 8 },
  bulletDotMuted: { backgroundColor: '#B8AFE0' },
  bulletText: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: Colors.text.primary },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skillChip: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radii.pill,
    backgroundColor: '#F4F1FC',
  },
  skillChipText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 17, color: NAVY },
  skillChipPrimary: { backgroundColor: Colors.brandAccent },
  skillChipPrimaryText: { color: '#FFFFFF' },
  skillChipOutline: {
    maxWidth: '100%',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: '#DED7F3',
  },
  skillChipOutlineText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 17, color: Colors.text.primary },

  pairList: { gap: 10 },
  pair: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pairText: { flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: NAVY },
  pairLabel: { fontFamily: 'GeneralSans-Regular', color: MUTED },

  roundRow: { flexDirection: 'row', gap: 12 },
  roundRail: { alignItems: 'center', width: 26 },
  roundDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: LAVENDER, alignItems: 'center', justifyContent: 'center' },
  roundNumber: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 16, color: '#4A3E8F' },
  roundLine: { flex: 1, width: 2, minHeight: 12, backgroundColor: LAVENDER },
  roundText: { flex: 1, paddingTop: 3, paddingBottom: 14, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: NAVY },
  docsNote: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  docsNoteText: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: MUTED },

  benefitChip: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radii.pill,
    backgroundColor: Colors.green.bg,
  },
  benefitChipText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 17, color: Colors.green.fg },

  // Footer: the apply button stays put, on a soft wave
  stickyFooter: {
    backgroundColor: '#F1EDFB',
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 10,
  },
  bottomCtaContainer: { gap: 8 },
  applyBtn: {
    backgroundColor: Colors.brandAccent,
    borderRadius: Radii.pill,
    minHeight: 52,
    paddingVertical: 14,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    shadowColor: '#5F4DB2',
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  applyBtnSubmitting: { opacity: 0.7 },
  applyBtnText: { flexShrink: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 21, color: '#FFFFFF', textAlign: 'center' },
  appliedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.green.fg,
    borderRadius: Radii.pill,
    minHeight: 52,
    paddingVertical: 14,
  },
  keepLookingBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.surface.borderSecondary,
    borderRadius: Radii.pill,
    minHeight: 52,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keepLookingBtnText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: NAVY },
  disabledBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.surface.hairline,
    borderRadius: Radii.pill,
    minHeight: 52,
    paddingVertical: 14,
  },
  disabledBtnText: { flexShrink: 1, textAlign: 'center', fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: MUTED },
  applySubtext: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: MUTED, textAlign: 'center' },
  applyErrorText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Colors.red.fg, textAlign: 'center' },
  buttonPressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
});
