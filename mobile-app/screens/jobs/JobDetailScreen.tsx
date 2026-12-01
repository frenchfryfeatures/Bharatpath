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
 *  - SCORE_PENDING → "We're still reading your resume" + disabled CTA.
 *  - Already applied → "You've applied" state, no second apply.
 *  - Apply sheet → POST /candidate/applications with full error handling:
 *      403 → re-render as not eligible
 *      409 score_pending → "We're still reading your resume"
 *      409 application_unavailable → "This job isn't open to applications"
 *      404 → back to feed
 *      402 → paywall (subscription required)
 */
import React, { useState, useCallback, useRef } from 'react';
import { useRouter } from 'expo-router';
import { RecommendedJobsSection } from '@/components/jobs/RecommendedJobsSection';
import { ApplyResumePreview } from '@/components/jobs/ApplyResumePreview';
import { isActiveStage, stageLabel, type ApplicationStage } from '@/types/application';
import { AppAlert } from "@/components/feedback/AppAlert";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  Platform,
  ActivityIndicator,
  Image,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  ArrowLeft,
  BookmarkSimple,
  CheckCircle,
  CurrencyInr,
  Clock,
  MapPin,
  Check,
  XCircle,
  SpinnerGap,
  Briefcase,
  Wrench,
  Bell,
  ArrowSquareOut,
  GraduationCap,
  Gift,
  Translate,
  Users,
  CalendarBlank,
} from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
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

// Text strings extracted as constants so the JSX contains no literal
// apostrophes (react/no-unescaped-entities).
const TXT_APPLIED_TITLE = "You've applied to this job";
const TXT_APPLIED_SUB =
  "The employer will see your profile. You'll hear back on the Application Board.";
const TXT_ELIGIBLE_TITLE = 'You can apply to this job';
const TXT_BELOW_TITLE = 'Not eligible for this job yet';
const TXT_BELOW_SUB =
  'Keep building your profile and check back. You can still see the details.';
const TXT_PENDING_TITLE = "We're still reading your resume";
const TXT_PENDING_SUB =
  "Once your Bharatpath Score is ready we'll tell you whether you can apply.";
const TXT_APPLIED_CTA_SUB = 'See it on your Application Board';
const TXT_BELOW_CTA_SUB = 'There are other jobs that fit your profile';
const TXT_PENDING_CTA_SUB = "We'll notify you";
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
  const [logoFailed, setLogoFailed] = useState(false);
  // Local eligibility can flip to BELOW_THRESHOLD if the apply returns 403.
  const [eligibility, setEligibility] = useState<EligibilityStatus>(
    job.eligibility,
  );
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
  const initials = getInitials(employerName);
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

  const jobTypeLabel = job.details?.basics?.job_type
    ? JOB_TYPE_LABELS[job.details.basics.job_type] || job.details.basics.job_type
    : null;
  const employmentTypeLabel = job.details?.basics?.employment_type
    ? EMPLOYMENT_TYPE_LABELS[job.details.basics.employment_type] || job.details.basics.employment_type
    : null;

  const isExternalApply = Boolean(
    job.can_apply_externally && job.details?.application?.external_url,
  );

  const submitApplication = useCallback(async (screening: CandidateScreening | null, answersNow: ScreeningAnswers) => {
    // A ref, not state: two taps inside one render both saw 'idle' before.
    if (submittingRef.current || applyState.kind === 'submitting' || applied) return;
    submittingRef.current = true;
    setApplyState({ kind: 'submitting' });
    try {
      const application = await applyToJob(job.id, screening ? toSubmission(screening, answersNow) : null);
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
        setApplyState({ kind: 'error', message: PROFILE_REVIEW_MESSAGE });
        AppToast.errorWithAction(PROFILE_REVIEW_MESSAGE, {
          label: 'Contact support',
          onPress: () => router.push(PROFILE_REVIEW_SUPPORT_ROUTE as never),
        });
        return;
      }
      if (isJobGoneError(err)) {
        setApplyState({
          kind: 'error',
          message: 'This job is no longer open.',
        });
        onJobGone?.();
        return;
      }
      if (err instanceof ApiError && err.status === 402) {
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
        setApplyState({ kind: 'idle' });
        return;
      }
      if (err instanceof ApiError && err.code === 'score_pending') {
        setEligibility('SCORE_PENDING');
        setPreviewOpen(false);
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
    onJobGone,
    router,
    onSubscriptionRequired,
  ]);

  const handleApply = useCallback(async () => {
    if (isExternalApply && job.details?.application?.external_url) {
      try {
        const canOpen = await Linking.canOpenURL(job.details.application.external_url);
        if (canOpen) {
          await Linking.openURL(job.details.application.external_url);
          setPreviewOpen(false);
        } else {
          AppAlert.alert('External Link', 'Could not open the application link.');
        }
      } catch {
        AppAlert.alert('External Link', 'Could not open the application link.');
      }
      return;
    }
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

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#5F4DB2" colors={['#5F4DB2']} />
          ) : undefined
        }
      >
        {/* Role and company overview */}
        <View style={styles.navyHero}>
          <SafeAreaView edges={['top']} style={styles.heroSafeArea}>
            {/* Top Bar Actions */}
            <View style={styles.topNavRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.navCircleBtn,
                  pressed && styles.buttonPressed,
                ]}
                onPress={onBack}
                accessibilityRole="button"
                accessibilityLabel="Back to jobs"
              >
                <ArrowLeft size={20} color="#0A1931" weight="bold" />
              </Pressable>
              <Text style={styles.navTitle}>Job details</Text>
              <View style={styles.navRightActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.bookmarkBtn,
                    bookmark.saved && styles.bookmarkBtnActive,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => void toggleSaved()}
                  disabled={bookmark.pending}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={bookmark.saved ? 'Remove from saved jobs' : 'Save this job'}
                  accessibilityState={{ selected: bookmark.saved, busy: bookmark.pending }}
                >
                  <BookmarkSimple
                    size={20}
                    color={bookmark.saved ? '#5F4DB2' : '#0A1931'}
                    weight={bookmark.saved ? 'fill' : 'bold'}
                  />
                </Pressable>
              </View>
            </View>

            {/* Role & Company Header */}
            <View style={styles.roleHeaderRow}>
              <View style={styles.companyBadge}>
                {job.employer_logo_url && !logoFailed ? (
                  <Image source={{ uri: job.employer_logo_url }} accessibilityLabel={`${employerName} logo`} resizeMode="contain" onError={() => setLogoFailed(true)} style={{ width: 48, height: 48, borderRadius: 10, backgroundColor: '#FFFFFF' }} />
                ) : <Text style={styles.companyBadgeText}>{initials}</Text>}
              </View>
              <View style={styles.roleInfo}>
                <Text style={styles.roleTitleText}>{job.title}</Text>
                <View style={styles.companySubRow}>
                  <Text style={styles.companyNameText}>{employerName}</Text>
                </View>
                {jobTypeLabel || employmentTypeLabel || job.details?.basics?.department ? (
                  <View style={styles.heroTagsRow}>
                    {jobTypeLabel ? (
                      <View style={styles.heroTag}>
                        <Text style={styles.heroTagText}>{jobTypeLabel}</Text>
                      </View>
                    ) : null}
                    {employmentTypeLabel ? (
                      <View style={styles.heroTag}>
                        <Text style={styles.heroTagText}>{employmentTypeLabel}</Text>
                      </View>
                    ) : null}
                    {job.details?.basics?.department ? (
                      <View style={styles.heroTag}>
                        <Text style={styles.heroTagText}>
                          {job.details.basics.department}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>

            {/* Eligibility panel - varies by eligibility */}
            <EligibilityPanel eligibility={eligibility} applied={applied} />
            {!!applicationStage && <Pressable accessibilityRole="button" onPress={onViewApplication}><Text style={styles.applicationLink}>{applicationStage === 'SUBMITTED' ? 'Applied' : stageLabel(applicationStage)} · View application</Text></Pressable>}
          </SafeAreaView>
        </View>

        {/* Job details */}
        <View style={styles.detailsBody}>
          <Text accessibilityRole="header" style={styles.detailsHeading}>Job details</Text>
          <JobDescriptionSections job={job} />

          <RecommendedJobsSection kind="matching-profile" limit={5} excludeJobId={job.id} heading="Recommended jobs" onJobPress={id => router.push({ pathname: '/job-detail', params: { id } } as any)} onBrowseJobs={() => router.push('/jobs' as any)} />
        </View>
      </ScrollView>
          <SafeAreaView edges={[]} style={styles.stickyFooter}>
          <View style={styles.bottomCtaContainer}>
            <BottomCTA
              eligibility={eligibility}
              applied={applied}
              applyState={applyState}
              isExternal={isExternalApply}
              onApply={() => { setApplyState({ kind: 'idle' }); setPreviewOpen(true); }}
              onBack={onBack}
              onViewApplication={onViewApplication}
            />
            {applyState.kind === 'error' && (
              <Text style={styles.applyErrorText}>{applyState.message}</Text>
            )}
          </View>
          </SafeAreaView>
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
      <ApplyResumePreview visible={previewOpen} jobTitle={job.title} companyName={employerName} external={isExternalApply} submitting={applyState.kind === 'submitting'} submitError={applyState.kind === 'error' ? applyState.message : undefined} onClose={() => setPreviewOpen(false)} onConfirm={handleApply} onEditResume={() => { setPreviewOpen(false); router.push('/resume-details' as any); }}/>
    </View>
  );
}

// ─── Job description (shared, 2026-11-23) ─────────────────────────
/**
 * Everything the employer wrote about the job: facts, highlights,
 * responsibilities, skills, qualifications, education, requirements and
 * benefits. Shown on the job screen and, under "Withdraw application", on
 * the application detail, so both read exactly the same.
 */
export function JobDescriptionSections({ job }: { job: BoardJobDetail }) {
  const isSalaryDisclosed =
    job.salary_disclosed !== false &&
    job.details?.compensation?.disclosed !== false;


  const jobTypeLabel = job.details?.basics?.job_type
    ? JOB_TYPE_LABELS[job.details.basics.job_type] || job.details.basics.job_type
    : null;

  const employmentTypeLabel = job.details?.basics?.employment_type
    ? EMPLOYMENT_TYPE_LABELS[job.details.basics.employment_type] || job.details.basics.employment_type
    : null;

  const preferredSkills = [
    ...(job.details?.content?.nice_to_have_skills || []),
    ...(job.details?.skills?.preferred || []),
    ...(job.details?.skills?.tools || []),
  ].filter(
    (s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx && !job.skills.includes(s),
  );

  const responsibilities = job.details?.content?.responsibilities || [];
  const reqQualifications = job.details?.content?.required_qualifications || [];
  const prefQualifications = job.details?.content?.preferred_qualifications || [];
  const benefits = job.details?.content?.benefits || [];
  const eduMinimum = job.details?.education?.minimum
    ? EDUCATION_LABELS[job.details.education.minimum] || job.details.education.minimum
    : null;
  const ugInfo = job.details?.education?.ug_qualification
    ? `${job.details.education.ug_qualification}${
        job.details.education.ug_specialization
          ? ` (${job.details.education.ug_specialization})`
          : ''
      }`
    : null;
  const pgInfo = job.details?.education?.pg_qualification
    ? `${job.details.education.pg_qualification}${
        job.details.education.pg_specialization
          ? ` (${job.details.education.pg_specialization})`
          : ''
      }`
    : null;
  const certs = job.details?.education?.certifications || [];
  const hasEducation = Boolean(eduMinimum || ugInfo || pgInfo || certs.length > 0);

  const noticePeriod = job.details?.requirements?.notice_period
    ? NOTICE_PERIOD_LABELS[job.details.requirements.notice_period] ||
      job.details.requirements.notice_period
    : null;
  const relocation = job.details?.requirements?.relocation
    ? RELOCATION_LABELS[job.details.requirements.relocation] ||
      job.details.requirements.relocation
    : null;
  const languages = job.details?.requirements?.languages || [];
  const workAuth = job.details?.requirements?.work_authorization || null;
  const hasRequirements = Boolean(
    noticePeriod || relocation || languages.length > 0 || workAuth,
  );

  const deadline = formatDeadline(job.details?.application?.deadline);

  return (
    <>
      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <Briefcase size={18} color="#5F6B80" />
          <Text style={styles.metricValueSans}>{jobTypeLabel || 'Employment'}{employmentTypeLabel ? ' · ' + employmentTypeLabel : ''}{job.work_mode ? ' · ' + workModeLabel(job.work_mode) : ''}</Text>
        </View>
        {job.experience_min_months != null && <View style={styles.metricCard}>
          <Clock size={18} color="#5F6B80" />
          <Text style={styles.metricValueSans}>{job.experience_min_months === 0 && !job.details?.compensation?.experience_max_months ? 'Freshers welcome' : [formatExperienceMonths(job.experience_min_months), job.details?.compensation?.experience_max_months ? formatExperienceMonths(job.details.compensation.experience_max_months) : null].filter(Boolean).join(' – ') + ' experience'}</Text>
        </View>}
        {job.details?.basics?.openings ? <View style={styles.metricCard}>
          <Users size={18} color="#5F6B80" /><Text style={styles.metricValueSans}>{job.details.basics.openings} {job.details.basics.openings === 1 ? 'opening' : 'openings'}</Text>
        </View> : null}
        {job.location && <View style={styles.metricCard}>
          <MapPin size={18} color="#5F6B80" /><Text style={styles.metricValueSans}>{[job.location, ...(job.details?.location?.additional_locations || [])].join(' · ')}</Text>
        </View>}
        <View style={styles.metricCard}>
          <CurrencyInr size={18} color="#5F6B80" />
          <Text style={styles.metricValueSans}>{isSalaryDisclosed ? formatSalaryRangePaise(job.salary_min_minor,job.salary_max_minor) + ' / month' : 'Salary not disclosed'}{isSalaryDisclosed && job.details?.compensation?.negotiable ? ' · Negotiable' : ''}</Text>
        </View>
      </View>

      {/* APPLICATION DEADLINE (if set) */}
      {deadline ? (
        <View style={styles.deadlineContainer}>
          <CalendarBlank size={16} color="#5F4DB2" weight="bold" />
          <Text style={styles.deadlineText}>
            Application deadline:{' '}
            <Text style={styles.deadlineBold}>{deadline}</Text>
          </Text>
        </View>
      ) : null}

      {/* WHAT YOU WOULD DO */}
      {job.description ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionEyebrow}>Job highlights</Text>
          <Text style={styles.bodyDescription}>{job.description}</Text>
        </View>
      ) : null}

      {/* KEY RESPONSIBILITIES */}
      {responsibilities.length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionEyebrow}>Key responsibilities</Text>
          <View style={styles.bulletList}>
            {responsibilities.map((resp, idx) => (
              <View key={idx} style={styles.bulletRow}>
                <View style={styles.bulletDot} />
                <Text style={styles.bulletText}>{resp}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* SKILLS THEY ASKED FOR */}
      {job.skills.length > 0 ? (
        <View style={styles.sectionBlock}>
          <View style={styles.skillsEyebrowRow}>
            <Text style={styles.sectionEyebrow}>Must-have skills</Text>
          </View>
          <View style={styles.skillsChipsWrap}>
            {job.skills.map((skill) => (
              <View key={skill} style={styles.skillChip}>
                <Wrench size={11} color="#5F6B80" weight="bold" />
                <Text style={styles.skillChipText}>{skill}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* PREFERRED & NICE-TO-HAVE SKILLS */}
      {preferredSkills.length > 0 ? (
        <View style={styles.sectionBlock}>
          <View style={styles.skillsEyebrowRow}>
            <Text style={styles.sectionEyebrow}>Additional skills</Text>
          </View>
          <View style={styles.skillsChipsWrap}>
            {preferredSkills.map((skill) => (
              <View key={skill} style={styles.skillChipSecondary}>
                <Wrench size={11} color="#5F4DB2" weight="bold" />
                <Text style={styles.skillChipSecondaryText}>{skill}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* REQUIRED QUALIFICATIONS */}
      {reqQualifications.length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionEyebrow}>Required qualifications</Text>
          <View style={styles.bulletList}>
            {reqQualifications.map((item, idx) => (
              <View key={idx} style={styles.bulletRow}>
                <View style={styles.bulletDot} />
                <Text style={styles.bulletText}>{item}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* PREFERRED QUALIFICATIONS */}
      {prefQualifications.length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionEyebrow}>Preferred qualifications</Text>
          <View style={styles.bulletList}>
            {prefQualifications.map((item, idx) => (
              <View key={idx} style={styles.bulletRow}>
                <View style={styles.bulletDot} />
                <Text style={styles.bulletText}>{item}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* EDUCATION & CERTIFICATIONS */}
      {hasEducation ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionEyebrow}>Education and certifications</Text>
          <View style={styles.cardBlock}>
            {eduMinimum ? (
              <View style={styles.factRow}>
                <GraduationCap size={16} color="#5F6B80" weight="duotone" />
                <Text style={styles.factLabel}>Minimum Education:</Text>
                <Text style={styles.factValue}>{eduMinimum}</Text>
              </View>
            ) : null}
            {ugInfo ? (
              <View style={styles.factRow}>
                <GraduationCap size={16} color="#5F6B80" weight="duotone" />
                <Text style={styles.factLabel}>Undergraduate:</Text>
                <Text style={styles.factValue}>{ugInfo}</Text>
              </View>
            ) : null}
            {pgInfo ? (
              <View style={styles.factRow}>
                <GraduationCap size={16} color="#5F6B80" weight="duotone" />
                <Text style={styles.factLabel}>Postgraduate:</Text>
                <Text style={styles.factValue}>{pgInfo}</Text>
              </View>
            ) : null}
            {certs.length > 0 ? (
              <View style={styles.certRow}>
                <Text style={styles.factLabel}>Certifications:</Text>
                <View style={styles.skillsChipsWrap}>
                  {certs.map((c) => (
                    <View key={c} style={styles.certChip}>
                      <Text style={styles.certChipText}>{c}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* CANDIDATE REQUIREMENTS */}
      {hasRequirements ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionEyebrow}>Candidate requirements</Text>
          <View style={styles.cardBlock}>
            {noticePeriod ? (
              <View style={styles.factRow}>
                <Clock size={16} color="#5F6B80" weight="duotone" />
                <Text style={styles.factLabel}>Notice Period:</Text>
                <Text style={styles.factValue}>{noticePeriod}</Text>
              </View>
            ) : null}
            {languages.length > 0 ? (
              <View style={styles.factRow}>
                <Translate size={16} color="#5F6B80" weight="duotone" />
                <Text style={styles.factLabel}>Languages:</Text>
                <Text style={styles.factValue}>{languages.join(', ')}</Text>
              </View>
            ) : null}
            {relocation ? (
              <View style={styles.factRow}>
                <MapPin size={16} color="#5F6B80" weight="duotone" />
                <Text style={styles.factLabel}>Relocation:</Text>
                <Text style={styles.factValue}>{relocation}</Text>
              </View>
            ) : null}
            {workAuth ? (
              <View style={styles.factRow}>
                <Briefcase size={16} color="#5F6B80" weight="duotone" />
                <Text style={styles.factLabel}>Work Authorization:</Text>
                <Text style={styles.factValue}>{workAuth}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* BENEFITS & PERKS */}
      {benefits.length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionEyebrow}>Benefits</Text>
          <View style={styles.skillsChipsWrap}>
            {benefits.map((benefit, idx) => (
              <View key={idx} style={styles.benefitChip}>
                <Gift size={13} color="#1F6B45" weight="duotone" />
                <Text style={styles.benefitChipText}>{benefit}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </>
  );
}

// ─── Eligibility Panel (top, below the overview) ─────────────────

interface EligibilityPanelProps {
  eligibility: EligibilityStatus;
  applied: boolean;
}

function EligibilityPanel({ eligibility, applied }: EligibilityPanelProps) {
  if (applied) {
    return (
      <View style={styles.scoreClearanceCard}>
        <View style={styles.clearanceHeaderRow}>
          <View style={styles.clearanceCheckCircle}>
            <Check size={8} color="#5F4DB2" weight="bold" />
          </View>
          <Text style={styles.clearanceTitleText}>{TXT_APPLIED_TITLE}</Text>
        </View>
        <Text style={styles.clearanceSubtext}>{TXT_APPLIED_SUB}</Text>
      </View>
    );
  }

  switch (eligibility) {
    case 'ELIGIBLE':
      return (
        <View style={styles.scoreClearanceCard}>
          <View style={styles.eligibleTag}>
            <CheckCircle size={15} color={Colors.green.fg} weight="fill" />
            <Text style={styles.eligibleTagText}>{TXT_ELIGIBLE_TITLE}</Text>
          </View>
        </View>
      );
    case 'BELOW_THRESHOLD':
      // Neutral, not red (R11 - never shame the score).
      return (
        <View style={styles.scoreClearanceCard}>
          <View style={styles.clearanceHeaderRow}>
            <View style={styles.clearanceCheckCircle}>
              <XCircle size={10} color="#9DA9BE" weight="bold" />
            </View>
            <Text style={styles.clearanceTitleText}>{TXT_BELOW_TITLE}</Text>
          </View>
          <Text style={styles.clearanceSubtext}>{TXT_BELOW_SUB}</Text>
        </View>
      );
    case 'SCORE_PENDING':
      return (
        <View style={styles.scoreClearanceCard}>
          <View style={styles.clearanceHeaderRow}>
            <View style={styles.clearanceCheckCircle}>
              <SpinnerGap size={10} color="#9DA9BE" weight="bold" />
            </View>
            <Text style={styles.clearanceTitleText}>{TXT_PENDING_TITLE}</Text>
          </View>
          <Text style={styles.clearanceSubtext}>{TXT_PENDING_SUB}</Text>
        </View>
      );
    default:
      return null;
  }
}

// ─── Bottom CTA (varies by eligibility + applied) ───────────────

interface BottomCTAProps {
  eligibility: EligibilityStatus;
  applied: boolean;
  applyState: ApplyState;
  isExternal?: boolean;
  onApply: () => void;
  onBack?: () => void;
  onViewApplication?: () => void;
}

function BottomCTA({
  eligibility,
  applied,
  applyState,
  isExternal,
  onApply,
  onBack,
  onViewApplication,
}: BottomCTAProps) {
  if (applied) {
    return (
      <>
        <Pressable accessibilityRole="button" onPress={onViewApplication} style={styles.appliedBtn}>
          <CheckCircle size={18} color="#FFFFFF" weight="fill" />
          <Text style={styles.applyBtnText}>View application</Text>
        </Pressable>
        <Text style={styles.applySubtext}>{TXT_APPLIED_CTA_SUB}</Text>
      </>
    );
  }

  if (eligibility === 'BELOW_THRESHOLD') {
    return (
      <>
        <Pressable
          style={({ pressed }) => [
            styles.keepLookingBtn,
            pressed && styles.buttonPressed,
          ]}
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
    return (
      <>
        <View style={styles.disabledBtn}>
          <Bell size={17} color="#9DA9BE" weight="bold" />
          <Text style={styles.disabledBtnText}>
            Bharatpath Score being prepared
          </Text>
        </View>
        <Text style={styles.applySubtext}>{TXT_PENDING_CTA_SUB}</Text>
      </>
    );
  }

  // ELIGIBLE
  const submitting = applyState.kind === 'submitting';

  if (isExternal) {
    return (
      <>
        <Pressable
          style={({ pressed }) => [
            styles.applyBtn,
            pressed && styles.buttonPressed,
          ]}
          onPress={onApply}
          accessibilityRole="button"
          accessibilityLabel="Review resume before applying on company site"
        >
          <Text style={styles.applyBtnText}>Apply on company site</Text>
          <ArrowSquareOut size={16} color="#FFFFFF" weight="bold" />
        </Pressable>
        <Text style={styles.applySubtext}>{TXT_EXTERNAL_CTA_SUB}</Text>
      </>
    );
  }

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
        <Text style={styles.applyBtnText}>Review resume & apply</Text>
      )}
    </Pressable>
  );
}

// ─── Styles ────────────────────────────────────────────────────

const styles = StyleSheet.create({
  detailsHeading: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 23, color: '#0A1931' },
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  scrollContent: {
    flexGrow: 1,
  },
  navyHero: { backgroundColor: '#FFFFFF', paddingBottom: 24 },
  heroSafeArea: { paddingHorizontal: 20, gap: 20 },
  topNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
  },
  navRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bookmarkBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bookmarkBtnActive: {
    borderColor: '#5F4DB2',
    backgroundColor: '#F1EAF7',
  },
  navCircleBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'flex-start' },
  roleHeaderRow: { alignItems: 'flex-start', gap: 12 },
  companyBadge: {
    width: 48, height: 48, borderRadius: 14, backgroundColor: '#F1EAF7', justifyContent: 'center', alignItems: 'center',
  },
  companyBadgeText: {
    fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 22, color: '#5F4DB2',
  },
  roleInfo: { width: '100%', gap: 6 },
  roleTitleText: { fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: '#0A1931' },
  companySubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  companyNameText: {
    fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: '#5F6B80',
  },
  verifiedLabelText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 16,
    color: '#9DA9BE',
  },
  scoreClearanceCard: { paddingVertical: 10, gap: 6 },
  eligibleTag: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.opt6,
    paddingVertical: Spacing.opt6,
    paddingHorizontal: Spacing.md,
    borderRadius: Radii.pill,
    backgroundColor: Colors.green.bg,
  },
  eligibleTagText: {
    flexShrink: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.green.fg,
  },
  clearanceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  clearanceCheckCircle: {
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: '#FFFCF7',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  clearanceTitleText: {
    flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: '#4A3E8F',
  },
  clearanceSubtext: {
    fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#5F6B80',
  },
  detailsBody: { paddingHorizontal: 20, paddingBottom: 24, gap: 20, borderTopWidth: 1, borderTopColor: '#E7E0D4', paddingTop: 20 },
  metricsRow: { gap: 14 },
  metricCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  metricCardWide: {
    flexBasis: '100%',
  },
  metricLabel: {
    fontFamily: Platform.select({
      ios: 'SpaceMono-Bold',
      android: 'SpaceMono-Bold',
      default: 'monospace',
    }),
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 1.2,
    color: '#5F6B80',
    fontWeight: '700',
  },
  metricValueMono: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 21,
    color: Colors.navy,

  },
  metricValueSans: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: '#0A1931' },
  sectionBlock: { gap: 12, paddingTop: 20, borderTopWidth: 1, borderTopColor: '#EEEAE3' },
  sectionEyebrow: {
    fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, letterSpacing: 0, color: '#0A1931',
  },
  bodyDescription: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    lineHeight: 23,
    color: Colors.text.primary,
  },
  skillsEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  skillsChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  skillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: Colors.surface.tint,
    borderWidth: 1,
    borderColor: Colors.surface.hairline,
  },
  skillChipText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 16,
    color: Colors.text.primary,
  },
  heroTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  heroTag: { paddingVertical: 2, paddingRight: 8 },
  heroTagText: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 18, color: '#5F6B80' },
  metricSubLabel: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 14,
    color: '#5F6B80',
    marginTop: 2,
  },
  bulletList: {
    gap: 10,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#5F4DB2',
    marginTop: 8,
  },
  bulletText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 21,
    color: Colors.text.primary,
  },
  skillChipSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#EFEBFA',
    borderWidth: 1,
    borderColor: 'rgba(95, 77, 178, 0.2)',
  },
  skillChipSecondaryText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 16,
    color: '#5F4DB2',
  },
  cardBlock: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.surface.border,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  factLabel: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  factValue: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.navy,
  },
  certRow: {
    gap: 8,
  },
  certChip: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: Colors.surface.tint,
    borderWidth: 1,
    borderColor: Colors.surface.hairline,
  },
  certChipText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 16,
    color: Colors.navy,
  },
  benefitChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#E6F1EA',
    borderWidth: 1,
    borderColor: 'rgba(31, 107, 69, 0.2)',
  },
  benefitChipText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 16,
    color: '#1F6B45',
  },
  deadlineContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#EFEBFA',
    borderWidth: 1,
    borderColor: 'rgba(95, 77, 178, 0.2)',
  },
  deadlineText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F4DB2',
  },
  deadlineBold: {
    fontFamily: 'GeneralSans-Bold',
    color: '#5F4DB2',
  },
  stickyFooter: { backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E7E0D4', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  navTitle: { flex: 1, marginLeft: 12, fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 24, color: '#0A1931' },
  applicationLink: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: '#5F4DB2' },
  bottomCtaContainer: {
    gap: 8,
    paddingTop: 8,
  },
  applyBtn: {
    backgroundColor: '#5F4DB2',
    borderRadius: 999,
    paddingVertical: 18,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  applyBtnSubmitting: {
    opacity: 0.7,
  },
  applyBtnText: {
    flexShrink: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  appliedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1F6B45',
    borderRadius: 999,
    paddingVertical: 18,
  },
  keepLookingBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.surface.borderSecondary,
    borderRadius: 999,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keepLookingBtnText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: Colors.navy,
  },
  disabledBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F0EBDF',
    borderWidth: 1,
    borderColor: Colors.surface.hairline,
    borderRadius: 999,
    paddingVertical: 18,
  },
  disabledBtnText: {
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: '#5F6B80',
  },
  applySubtext: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
    textAlign: 'center',
  },
  applyErrorText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.red.fg,
    textAlign: 'center',
  },
  buttonPressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },
});

