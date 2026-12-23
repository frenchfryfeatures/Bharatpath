/**
 * BharatPath - Foundation Preview & Authentication Flow
 * Seamlessly connects Candidate Auth (Cognito-aligned) with the Onboarding & Core App.
 */
import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Redirect, useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';

import { SplashScreen } from '@/screens/splash/SplashScreen';
import { IntroScreen } from '@/screens/onboarding/IntroScreen';
import { CollegeReferralConsentScreen } from '@/screens/onboarding/CollegeReferralConsentScreen';
import type { SignUpDraft } from '@/screens/auth/SignUpScreen';
import {
  SignUpScreen,
  LoginScreen,
  EmailVerificationScreen,
  ForgotPasswordScreen,
} from '@/screens/auth';
import { SubscribeScreen } from '@/screens/subscription/SubscribeScreen';
import { LanguageSelectScreen } from '@/screens/onboarding/LanguageSelectScreen';
import { LANGUAGE_CHOICE_ENABLED, isLocaleCode, saveLocale, syncSavedLocale } from '@/services/storage/locale';
import { HowItWorksScreen } from '@/screens/onboarding/HowItWorksScreen';
import type {
  UploadedFileMeta,
  ResumeIntakePayload,
} from '@/screens/onboarding/ResumeIntakeScreen';
import { ParsingScreen } from '@/screens/onboarding/ParsingScreen';
import { PasteTextModal } from '@/screens/onboarding/PasteTextModal';
import { CareerDetailsScreen } from '@/screens/profile/CareerDetailsScreen';
import { ResumeUploadRequiredScreen } from '@/screens/onboarding/ResumeUploadRequiredScreen';
import { ResumeBuilderScreen } from '@/screens/onboarding/ResumeBuilderScreen';
import { nextAfterProfile } from '@/services/profile/onboarding';
import { isTemporaryFailure, opensHome } from '@/services/profile/signUpProgress';
import {
  getCareerProfile,
  saveCareerProfile,
  type CareerDetails,
} from '@/services/api/career';
import { AppAlert } from '@/components/feedback/AppAlert';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ScoringScreen } from '@/screens/onboarding/ScoringScreen';
import { PaidScoringScreen } from '@/screens/onboarding/PaidScoringScreen';
import { ScoreRevealScreen } from '@/screens/onboarding/ScoreRevealScreen';
import { NotificationPermissionScreen } from '@/screens/onboarding/NotificationPermissionScreen';
import { ShareResultScreen } from '@/screens/onboarding/ShareResultScreen';
import { shareBharatpathCard } from '@/services/share/shareCard';
import {
  ResumeVersionDetailResponse,
  getResumeVersionDetails,
  listResumeVersions,
} from '@/services/api/resume';
import { extractCandidateResumeInfo } from '@/services/profile/extractedResume';
import {
  CandidateScoreResponse,
  bandLabel,
  getMyScore,
  UI_SCORE_MAX,
} from '@/services/api/scoring';
import { useAuthContext } from '@/context/AuthContext';
import { getCandidateSubscription } from '@/services/api/subscription';
import { claimPendingResume, clearPendingResume, getPendingResume, keepPendingResume, updatePendingResume } from '@/services/storage/pendingResume';
import { resumeFileError } from '@/services/profile/resumeFile';
import {
  confirmSignUpWithCode,
  signInWithEmail,
  updateCandidateName,
  resendConfirmationCode,
  getCurrentSession,
} from '@/services/api/auth';
import { logger } from '@/utils/logger';

type AppStep =
  | 'splash'
  | 'intro'
  | 'signup'
  | 'login'
  | 'forgot-password'
  | 'verify-email'
  | 'referral'
  | 'language'
  | 'howItWorks'
  | 'subscribe'
  | 'paid-scoring'
  | 'intake'
  | 'parsing'
  | 'review'
  | 'resume-required'
  | 'resume-builder'
  | 'scoring'
  | 'score'
  | 'breakdown'
  | 'suggestions'
  | 'recalculated'
  | 'notifications'
  | 'share';

export default function FoundationPreview() {
  const router = useRouter();
  const params = useLocalSearchParams<{ step?: string }>();
  const {
    session,
    candidateFullName,
    candidateScore: authCandidateScore,
    setCandidateScore: setAuthCandidateScore,
    updateCandidateScore,
    refreshScore,
    rememberCandidate,
    signOut,
    isLoading: authLoading,
  } = useAuthContext();
  const [step, setStep] = useState<AppStep>(
    params.step &&
      params.step !== 'review' &&
      params.step !== 'intake' &&
      params.step !== 'splash' &&
      params.step !== 'resume-builder' &&
      params.step !== 'resume-decision'
      ? params.step as AppStep
      : 'splash',
  );
  const [fileMeta, setFileMeta] = useState<UploadedFileMeta | undefined>();
  const [parsingOrigin, setParsingOrigin] = useState<'signup' | 'resume-required'>('signup');
  const [parsingAttempt, setParsingAttempt] = useState(0);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [reviewFromParsing, setReviewFromParsing] = useState(false);
  const [intakePayload, setIntakePayload] = useState<
    ResumeIntakePayload | undefined
  >();
  const [userEmail, setUserEmail] = useState<string>('');
  const [userName, setUserName] = useState<string>('');
  const [userPassword, setUserPassword] = useState<string>('');
  const [collegeReferralCode, setCollegeReferralCode] = useState('');
  const [onboardingDraft, setOnboardingDraft] = useState<CareerDetails | null>(
    null,
  );
  const [onboardingSection, setOnboardingSection] = useState(0);
  // What was typed on Sign Up, so leaving it (Back, Log in) and returning
  // keeps the phone and the rest. Passwords are never kept.
  const [signupDraft, setSignupDraft] = useState<SignUpDraft | null>(null);

  const [resumeVersionId, setResumeVersionId] = useState<string | undefined>();
  const [resumeVersionDetails, setResumeVersionDetails] =
    useState<ResumeVersionDetailResponse | null>(null);
  const [localCandidateScore, setLocalCandidateScore] =
    useState<CandidateScoreResponse | null>(null);
  const [confirmedAtTimestamp, setConfirmedAtTimestamp] = useState<
    string | null
  >(null);
  const [subscriptionGateReady, setSubscriptionGateReady] = useState(false);
  const [gateAttempt, setGateAttempt] = useState(0);
  const [splashDone, setSplashDone] = useState(false);
  const splashRestoreStarted = useRef(false);
  const appliedStepParam = useRef<string | null>(null);

  // Synchronize score with AuthContext
  const candidateScore = authCandidateScore || localCandidateScore;

  const prevStepRef = useRef<AppStep>(step);
  useEffect(() => {
    if (prevStepRef.current !== step) {
      logger.step('OnboardingFlow', `Step transition: ${prevStepRef.current} -> ${step}`, {
        userEmail: userEmail || session?.email || null,
        resumeVersionId: resumeVersionId || null,
        onboardingSection,
        hasFileMeta: Boolean(fileMeta),
      });
      prevStepRef.current = step;
    }
  }, [step, userEmail, session?.email, resumeVersionId, onboardingSection, fileMeta]);

  // Refresh candidate score on screen focus so newly scored resumes are reflected
  useFocusEffect(
    useCallback(() => {
      if (session && (step === 'score' || step === 'share')) {
        refreshScore().catch(() => undefined);
      }
    }, [refreshScore, session, step]),
  );

  useEffect(() => {
    if (params.step && !authLoading && appliedStepParam.current !== params.step) {
      appliedStepParam.current = params.step;
      if (params.step === 'review' || params.step === 'intake' ||
          params.step === 'resume-required' || params.step === 'resume-builder' ||
          params.step === 'resume-decision') {
        if (!session) {
          setStep('intro');
          return;
        }
      }
      if (params.step === 'review') {
        // The home page sends someone here who has not finished signing up:
        // take them to the step they stopped at, without the opening logo.
        splashRestoreStarted.current = false;
        setSplashDone(true);
        setStep('splash');
        return;
      }
      setStep(params.step === 'resume-builder' || params.step === 'resume-decision'
        ? 'resume-required' : params.step as AppStep);
      if (params.step === 'intro' || params.step === 'login' || params.step === 'intake') {
        if (params.step === 'intro' || params.step === 'login') {
          setUserEmail('');
          setUserName('');
          setSignupDraft(null);
        }
        setUserPassword('');
        setResumeVersionId(undefined);
        setResumeVersionDetails(null);
        setLocalCandidateScore(null);
        setFileMeta(undefined);
        setIntakePayload(undefined);
        setOnboardingDraft(null);
      }
    }
  }, [params.step, session, authLoading]);

  // Membership requires a completed profile with an owned uploaded resume.
  useEffect(() => {
    if (step !== 'subscribe') {
      setSubscriptionGateReady(false);
      return;
    }
    let cancelled = false;
    setSubscriptionGateReady(false);
    (async () => {
      const active = session || await getCurrentSession();
      if (cancelled) return;
      if (!active) { setStep('login'); return; }
      const profile = await getCareerProfile();
      if (cancelled) return;
      const destination = nextAfterProfile(profile, false);
      if (destination === 'review') { setOnboardingSection(1); setStep('review'); return; }
      if (destination === 'resume-required') { setStep('resume-required'); return; }
      setResumeVersionId(profile.resume_version_id ?? undefined);
      setSubscriptionGateReady(true);
    })().catch((error) => {
      if (cancelled) return;
      console.warn('Membership gate failed:', error);
      if ((error as { status?: number } | null)?.status === 401) { setStep('login'); return; }
      // Nothing says that a detail is missing, so nobody is sent back to the forms.
      AppAlert.alert(
        'Could not check your profile',
        'Check your connection and try again.',
        [
          { text: 'Try again', onPress: () => setGateAttempt((value) => value + 1) },
          {
            text: 'Log out',
            style: 'secondary',
            onPress: () => { void signOut().catch(() => undefined).finally(() => setStep('intro')); },
          },
        ],
        { cancelable: false },
      );
    });
    return () => { cancelled = true; };
  }, [session, step, gateAttempt, signOut]);

  useEffect(() => {
    if (step === 'paid-scoring' && !resumeVersionId) setStep('review');
  }, [resumeVersionId, step]);

  const resumeInfo = useMemo(() => {
    return extractCandidateResumeInfo(
      resumeVersionDetails,
      userName || candidateFullName || undefined,
    );
  }, [resumeVersionDetails, userName, candidateFullName]);

  const continueAfterProfile = async (profile: Awaited<ReturnType<typeof getCareerProfile>>) => {
    const beforePayment = nextAfterProfile(profile, false);
    logger.step('OnboardingFlow', `continueAfterProfile evaluated`, {
      completed: profile.completed,
      resume_version_id: profile.resume_version_id,
      resume_file_id: profile.resume_file_id,
      beforePaymentDecision: beforePayment,
    });
    if (beforePayment === 'review') {
      setOnboardingSection(1);
      setStep('review');
      return;
    }
    if (beforePayment === 'resume-required') {
      setStep('resume-required');
      return;
    }
    setResumeVersionId(profile.resume_version_id ?? undefined);
    try {
      const subscription = await getCandidateSubscription();
      const afterSubDecision = nextAfterProfile(profile, Boolean(subscription?.has_access));
      logger.info('OnboardingFlow', 'Subscription check after profile', {
        state: subscription?.state,
        has_access: subscription?.has_access,
        decision: afterSubDecision,
      });
      if (afterSubDecision === 'paid-scoring') {
        setStep('paid-scoring');
        return;
      }
    } catch (error) {
      logger.warn('OnboardingFlow', 'Could not check membership; showing payment page', error);
    }
    setStep(collegeReferralCode ? 'referral' : 'subscribe');
  };

  /** Each new file or pasted text is read from the start. */
  const startParsing = (origin: typeof parsingOrigin, payload: ResumeIntakePayload) => {
    setParsingOrigin(origin);
    setFileMeta(payload.fileMeta);
    setIntakePayload(payload);
    setResumeVersionId(undefined);
    setParsingAttempt((value) => value + 1);
    setStep('parsing');
  };

  const chooseResume = async (origin: typeof parsingOrigin) => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const fileError = resumeFileError(asset);
      if (fileError) {
        AppAlert.alert('Cannot use this file', fileError);
        return;
      }
      const pending = await keepPendingResume({
        fileName: asset.name,
        fileUri: asset.uri,
        fileSizeBytes: asset.size,
        fileSize: asset.size ? `${Math.round(asset.size / 1024)} KB` : '',
        mimeType: asset.mimeType,
      });
      await updatePendingResume({
        email: session?.email.toLowerCase(),
        origin,
        // Reopening the app saves these details, which must not undo a finished profile.
        ...(origin === 'signup' && {
          fullName: userName,
          details: onboardingDraft ?? undefined,
          referralCode: collegeReferralCode,
        }),
      });
      startParsing(origin, { source: 'upload', fileMeta: pending.file });
    } catch (error) {
      console.warn('Could not select resume:', error);
      AppAlert.alert('File selection failed', 'Please choose your resume again.');
    }
  };

  const readPastedText = (text: string) => {
    setPasteOpen(false);
    void clearPendingResume().catch(() => undefined);
    startParsing('signup', {
      source: 'paste',
      fileMeta: { fileName: 'Pasted_Resume.txt', fileSize: `${text.length} chars` },
      pastedText: text,
    });
  };

  /** On to the profile form, with nothing kept that would bring the file back. */
  const goOnWithoutCv = () => {
    void clearPendingResume().catch(() => undefined);
    setFileMeta(undefined);
    setIntakePayload(undefined);
    setOnboardingSection(1);
    setStep('review');
  };

  const restoreOnboarding = async (email?: string) => {
    logger.step('OnboardingFlow', 'restoreOnboarding starting');
    try {
      const [versions, profile, matchingPending] = await Promise.all([
        listResumeVersions(),
        getCareerProfile(),
        // Only this account's own pending resume; anyone else's is deleted.
        claimPendingResume(email),
      ]);
      const latest = versions.find((version) => version.current) ?? versions.find((version) => !version.superseded);
      if (!matchingPending) {
        // A file restored on the splash screen (picked before signing in)
        // must not ride into this account's parsing step.
        setFileMeta(undefined);
        setIntakePayload(undefined);
      }
      const shouldFetchScore = Boolean(profile.completed || matchingPending?.versionId);
      const score = shouldFetchScore
        ? await getMyScore().catch((err) => {
            logger.warn('OnboardingFlow', 'restoreOnboarding: getMyScore not ready (non-fatal)', err);
            return null;
          })
        : null;
      const currentVersionId = profile.resume_version_id || latest?.resume_version_id;
      logger.info('OnboardingFlow', 'restoreOnboarding fetched state', {
        scoreStatus: score?.status,
        scoreValue: score?.value,
        versionsCount: versions.length,
        latestVersionId: latest?.resume_version_id,
        profileCompleted: profile.completed,
        profileResumeVersionId: profile.resume_version_id,
        profileResumeFileId: profile.resume_file_id,
        hasMatchingPendingResume: Boolean(matchingPending),
      });
      if (matchingPending) {
        const pendingOrigin = matchingPending.origin === 'signup' || !matchingPending.origin
          ? 'signup' : 'resume-required';
        setParsingOrigin(pendingOrigin);
        setFileMeta(matchingPending.file);
        setIntakePayload({ source: 'upload', fileMeta: matchingPending.file });
        setResumeVersionId(matchingPending.versionId);
        if (matchingPending.fullName) setUserName(matchingPending.fullName);
        if (matchingPending.details) setOnboardingDraft(matchingPending.details);
        if (matchingPending.referralCode) setCollegeReferralCode(matchingPending.referralCode);
        if (!matchingPending.versionId) {
          if (matchingPending.details) {
            try {
              await saveCareerProfile(matchingPending.details, null, false, matchingPending.file.fileName);
            } catch (error) {
              console.warn('Could not sync saved signup draft before parsing:', error);
            }
          }
          setStep('parsing');
          return;
        }
        try {
          const details = await getResumeVersionDetails(matchingPending.versionId);
          setResumeVersionDetails(details);
          if (details.confirmed_at) {
            setConfirmedAtTimestamp(details.confirmed_at);
            const scoredAt = score?.computed_at ? Date.parse(score.computed_at) : 0;
            if (score?.status === 'READY' && scoredAt >= Date.parse(details.confirmed_at)) {
              await clearPendingResume();
              router.replace('/home');
            } else setStep('scoring');
          } else {
            if (pendingOrigin === 'resume-required') {
              const saved = await saveCareerProfile(
                profile.details, matchingPending.versionId, true, matchingPending.file.fileName,
              );
              await continueAfterProfile(saved);
              return;
            }
            setOnboardingSection(1);
            setReviewFromParsing(true);
            setStep('review');
          }
          return;
        } catch (stalePendingErr) {
          logger.warn('OnboardingFlow', `Pending resume version ${matchingPending.versionId} is stale or missing; clearing pending resume`, stalePendingErr);
          await clearPendingResume().catch(() => undefined);
          setFileMeta(undefined);
          setIntakePayload(undefined);
          setResumeVersionId(currentVersionId);
        }
      }
      if (!profile.completed) {
        setResumeVersionId(currentVersionId);
        setOnboardingSection(1);
        setStep('review');
        return;
      }
      // Signed up: home, whatever the score or the membership is (2026-12-22).
      if (opensHome(profile, versions, score)) {
        setResumeVersionId(currentVersionId);
        router.replace('/home');
        return;
      }
      if (!profile.resume_file_id) {
        setStep('resume-required');
        return;
      }
      if (!score || score.status !== 'READY' || score.value == null) {
        setResumeVersionId(currentVersionId);
        setOnboardingSection(1);
        if (profile.completed && currentVersionId) {
          const details = await getResumeVersionDetails(currentVersionId);
          setResumeVersionDetails(details);
          if (details.confirmed_at) {
            setConfirmedAtTimestamp(details.confirmed_at);
            setStep('scoring');
          } else {
            const subscription = await getCandidateSubscription().catch(() => null);
            setStep(subscription?.has_access ? 'paid-scoring' : 'subscribe');
          }
        } else setStep('review');
        return;
      }
      setOnboardingSection(0);
      setOnboardingDraft(null);
      setIntakePayload(undefined);
      setFileMeta(undefined);
      setResumeVersionId(currentVersionId);
      
      refreshScore().catch(() => undefined);
      router.replace('/home');

      if (currentVersionId) {
        getResumeVersionDetails(currentVersionId)
          .then(setResumeVersionDetails)
          .catch(() => setResumeVersionDetails(null));
      } else {
        setResumeVersionDetails(null);
      }
    } catch (restoreErr) {
      const isOfflineOrTimeout =
        restoreErr != null &&
        typeof restoreErr === 'object' &&
        'status' in restoreErr &&
        (restoreErr as { status?: number }).status === 0;
      const hasCachedReadyScore =
        candidateScore?.status === 'READY' && candidateScore.value != null;
      if (isOfflineOrTimeout && hasCachedReadyScore) {
        logger.warn('OnboardingFlow', 'restoreOnboarding timed out; routing scored user to /home using cached score', restoreErr);
        router.replace('/home');
        return;
      }
      if (isTemporaryFailure(restoreErr)) {
        // Nothing is known about this person, so nobody is sent to sign-up.
        logger.warn('OnboardingFlow', 'restoreOnboarding could not reach the server', restoreErr);
        AppAlert.alert(
          'Could not load your account',
          'Check your connection and try again.',
          [
            { text: 'Try again', onPress: () => { void restoreOnboarding(email); } },
            {
              text: 'Log out',
              style: 'secondary',
              onPress: () => { void signOut().catch(() => undefined).finally(() => setStep('intro')); },
            },
          ],
          { cancelable: false },
        );
        return;
      }
      if ((restoreErr as { status?: number } | null)?.status === 401) {
        logger.warn('OnboardingFlow', 'restoreOnboarding: the login has ended', restoreErr);
        if (email) setUserEmail(email);
        setStep('login');
        return;
      }
      logger.error('OnboardingFlow', 'restoreOnboarding failed; falling back to review step', restoreErr);
      setOnboardingSection(1);
      setOnboardingDraft(null);
      setStep('review');
    }
  };

  useEffect(() => {
    if (!splashDone || authLoading || step !== 'splash') return;
    if (splashRestoreStarted.current) return;
    splashRestoreStarted.current = true;
    let cancelled = false;
    (async () => {
      const activeSession = session || (await getCurrentSession());
      if (cancelled) return;
      if (activeSession) {
        await restoreOnboarding(activeSession.email);
        return;
      }
      const pending = await getPendingResume();
      if (cancelled) return;
      if (pending) {
        setParsingOrigin(pending.origin && pending.origin !== 'signup' ? 'resume-required' : 'signup');
        setFileMeta(pending.file);
        setIntakePayload({ source: 'upload', fileMeta: pending.file });
        if (pending.email) setUserEmail(pending.email);
        if (pending.fullName) setUserName(pending.fullName);
        if (pending.details) setOnboardingDraft(pending.details);
        if (pending.referralCode) setCollegeReferralCode(pending.referralCode);
      }
      setStep(pending?.email ? 'login' : 'intro');
    })().catch((error) => {
      console.warn('Could not restore onboarding:', error);
      if (!cancelled) setStep(session ? 'review' : 'intro');
    });
    return () => { cancelled = true; };
  }, [splashDone, authLoading, session, step]);

  if (step === 'splash') {
    return splashDone
      ? <LoadingState />
      : <SplashScreen onFinish={() => setSplashDone(true)} />;
  }

  // 1. Initial Intro Screen with "Get started free" & "I already have an account"
  if (step === 'intro') {
    return (
      <IntroScreen
        onGetStarted={() => setStep(LANGUAGE_CHOICE_ENABLED ? 'language' : 'signup')}
        onAlreadyHaveAccount={() => setStep('login')}
      />
    );
  }

  // 2. Candidate Sign Up Screen (Full Name, Email, Password, Confirm Password)
  if (step === 'signup') {
    return (
      <SignUpScreen
        initialFullName={userName || signupDraft?.fullName || ''}
        initialEmail={userEmail || signupDraft?.email || ''}
        initialPhone={typeof onboardingDraft?.phone === 'string' && onboardingDraft.phone ? onboardingDraft.phone : signupDraft?.phone || ''}
        initialCity={typeof onboardingDraft?.current_city === 'string' && onboardingDraft.current_city ? onboardingDraft.current_city : signupDraft?.currentCity || ''}
        initialWorkStatus={typeof onboardingDraft?.work_status === 'string' && onboardingDraft.work_status ? onboardingDraft.work_status : signupDraft?.workStatus || ''}
        initialReferralCode={collegeReferralCode || signupDraft?.referralCode || ''}
        onDraftChange={setSignupDraft}
        initialFileMeta={fileMeta}
        initialCareerDetails={onboardingDraft ?? undefined}
        onResumeSelected={(meta) => {
          setParsingOrigin('signup');
          setFileMeta(meta);
          setIntakePayload(meta ? { source: 'upload', fileMeta: meta } : undefined);
          setResumeVersionId(undefined);
        }}
        onBack={() => setStep(LANGUAGE_CHOICE_ENABLED ? 'language' : 'intro')}
        onNavigateToLogin={() => setStep('login')}
        onSubmit={async (data, isUnconfirmed) => {
          await updatePendingResume({
            email: data.email.toLowerCase(),
            fullName: data.fullName,
            details: data.details,
            referralCode: data.referralCode,
          });
          setCollegeReferralCode(data.referralCode ?? '');
          setOnboardingDraft(data.details);
          setOnboardingSection(1);
          setUserEmail(data.email);
          setUserName(data.fullName);
          setUserPassword(data.password);
          if (isUnconfirmed) {
            setStep('verify-email');
          } else {
            // Account created: proceed to resume intake/parsing -> review (steps 1,2,3,4) -> payment!
            try {
              if (data.details) {
                await saveCareerProfile(
                  data.details,
                  null,
                  false,
                  fileMeta?.fileName,
                );
              }
            } catch (err) {
              console.warn('Initial profile draft save error:', err);
            }
            if (fileMeta || intakePayload) {
              setParsingOrigin('signup');
              setStep('parsing');
            } else {
              setOnboardingSection(1);
              setStep('review');
            }
          }
        }}
      />
    );
  }

  // 3. Candidate Login Screen (Email, Password, Forgot Password)
  if (step === 'login') {
    return (
      <LoginScreen
        initialEmail={userEmail}
        onBack={() => setStep('intro')}
        onNavigateToSignUp={() => setStep('signup')}
        onNavigateToVerification={async (email, pass) => {
          setUserEmail(email);
          if (pass) setUserPassword(pass);
          try {
            await resendConfirmationCode(email);
          } catch (e) {
            console.warn('Could not resend confirmation code on login redirect:', e);
          }
          setStep('verify-email');
        }}
        onForgotPassword={(typedEmail) => {
          if (typedEmail) setUserEmail(typedEmail);
          setStep('forgot-password');
        }}
        onSubmit={async (data) => {
          setUserEmail(data.session.email);
          const name = data.profile?.full_name?.trim();
          if (name) {
            setUserName(name);
          }
          // Recover the pending resume draft after verification required a manual login.
          if (onboardingDraft && !fileMeta && data.session.email.toLowerCase() === userEmail.toLowerCase()) {
            if (userName) await updateCandidateName(userName);
            try {
              await saveCareerProfile(onboardingDraft, null, false);
            } catch (err) {
              console.warn('Draft save error:', err);
            }
            setUserPassword('');
            if (fileMeta || intakePayload) {
              setStep('parsing');
            } else {
              setOnboardingSection(1);
              setStep('review');
            }
            return;
          }
          try {
            await restoreOnboarding(data.session.email);
          } catch (e) {
            console.warn('Could not check existing resume versions:', e);
            setOnboardingSection(0);
            setStep('review');
          }
        }}
      />
    );
  }

  // 3b. Forgot Password Screen (Reset password with email verification code)
  if (step === 'forgot-password') {
    return (
      <ForgotPasswordScreen
        initialEmail={userEmail}
        onBack={() => setStep('login')}
        onSuccess={(resetEmail) => {
          if (resetEmail) setUserEmail(resetEmail);
          setStep('login');
        }}
      />
    );
  }

  // 4. Email Verification Screen (6-digit code sent by Cognito)
  if (step === 'verify-email') {
    return (
      <EmailVerificationScreen
        email={userEmail}
        onBack={() => setStep('signup')}
        onVerify={async (code) => {
          // 1. Confirm code in AWS Cognito Candidate User Pool
          await confirmSignUpWithCode(userEmail, code);

          // 2. Sign in with candidate credentials
          if (userPassword) {
            try {
              const { session, profile } = await signInWithEmail({
                email: userEmail,
                password: userPassword,
              });
              rememberCandidate(session, profile, userName);
              setUserPassword('');
            } catch (authErr) {
              console.warn('Auto sign-in after verification failed:', authErr);
              setUserPassword('');
              setStep('login');
              return;
            }
          } else {
            setStep('login');
            return;
          }

          // 3. Save candidate full name if available
          if (userName) {
            try {
              await updateCandidateName(userName);
            } catch (e) {
              console.warn(
                'Could not update candidate name after verification:',
                e,
              );
            }
          }

          if (onboardingDraft) {
            try {
              await saveCareerProfile(
                onboardingDraft,
                null,
                false,
                fileMeta?.fileName,
              );
            } catch (err) {
              console.warn('Draft save error:', err);
            }
          }
          if (fileMeta || intakePayload) {
            setParsingOrigin('signup');
            setStep('parsing');
          } else {
            setOnboardingSection(1);
            setStep('review');
          }
        }}
        onResendCode={async () => {
          await resendConfirmationCode(userEmail);
        }}
      />
    );
  }

  // 5. Onboarding: Referral Consent
  if (step === 'referral') {
    return (
      <CollegeReferralConsentScreen
        code={collegeReferralCode}
        onDone={() => {
          setCollegeReferralCode('');
          setStep('subscribe');
        }}
      />
    );
  }
  if (step === 'language') {
    return (
      <LanguageSelectScreen
        onBack={() => setStep(session ? 'review' : 'intro')}
        onSelectLanguage={async (locale) => {
          // BP-22: the choice is kept, then written to the account.
          if (isLocaleCode(locale)) {
            await saveLocale(locale).catch(() => undefined);
            if (session) void syncSavedLocale().catch(() => undefined);
          }
          setStep(session ? 'howItWorks' : 'signup');
        }}
      />
    );
  }

  // 6. Onboarding: How It Works
  if (step === 'howItWorks') {
    return (
      <HowItWorksScreen
        onBack={() => setStep('language')}
        onGotIt={() => {
          setOnboardingSection(1);
          setStep('review');
        }}
      />
    );
  }

  // 7. Membership / Payment Screen (after completing Step 1, 2, 3, 4)
  if (step === 'subscribe') {
    if (!subscriptionGateReady) {
      return (
        <View
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          <ActivityIndicator size="large" color="#5F4DB2" />
        </View>
      );
    }
    return (
      <SubscribeScreen
        candidateName={userName}
        onSubscribed={async () => {
          try {
            const saved = await getCareerProfile();
            if (!saved.completed || !saved.resume_file_id || !saved.resume_version_id) {
              setStep(saved.completed ? 'resume-required' : 'review');
              return;
            }
            setResumeVersionId(saved.resume_version_id);
          } catch {
            AppAlert.alert('Could not continue', 'Your profile could not be checked. Please try again.');
            return;
          }
          setStep('paid-scoring');
        }}
        onBack={() => {
          setOnboardingSection(1);
          setStep('review');
        }}
      />
    );
  }

  // Payment is complete. As on the website, confirmation is its own stage;
  // this is the first action that is allowed to start score computation.
  if (step === 'paid-scoring') {
    if (!resumeVersionId) {
      return (
        <View
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          <ActivityIndicator size="large" color="#5F4DB2" />
        </View>
      );
    }
    return (
      <PaidScoringScreen
        onContinue={() => { void clearPendingResume(); router.replace('/home'); }}
        versionId={resumeVersionId}
        onConfirmed={(confirmedAt) => {
          setConfirmedAtTimestamp(confirmedAt);
          setStep('scoring');
        }}
        onBack={() => {
          setOnboardingSection(1);
          setStep('review');
        }}
      />
    );
  }

  // 8. Onboarding: Resume Intake (Upload or Structured Input) - redirect to review mode selection
  if (step === 'intake') {
    setOnboardingSection(1);
    setStep('review');
    return null;
  }

  // 9. Onboarding: Resume Parsing
  if (step === 'parsing') {
    const signingUp = parsingOrigin === 'signup';
    return (
      <>
        <ParsingScreen
          key={parsingAttempt}
          fileMeta={fileMeta}
          payload={intakePayload}
          initialDetails={fileMeta ? onboardingDraft ?? undefined : undefined}
          existingVersionId={resumeVersionId}
          onBack={session && signingUp ? goOnWithoutCv : () => setStep(parsingOrigin)}
          onTryAnother={() => void chooseResume(parsingOrigin)}
          // Where a resume file is still asked for, pasted text would not be enough.
          onPasteInstead={signingUp ? () => setPasteOpen(true) : undefined}
          onWithoutCv={signingUp ? goOnWithoutCv : undefined}
          onReviewFound={async (verId, details) => {
            setResumeVersionId(verId);
            setResumeVersionDetails(details);
            if (parsingOrigin === 'resume-required') {
              const current = await getCareerProfile();
              const saved = await saveCareerProfile(
                current.details, verId, true, fileMeta?.fileName,
              );
              if (!saved.resume_file_id) throw new Error('The uploaded resume was not linked to your profile. Try again.');
              await continueAfterProfile(saved);
              return;
            }
            const extracted = extractCandidateResumeInfo(details);
            if (extracted.name && !userName) {
              setUserName(extracted.name);
            }
            setOnboardingSection(1);
            setReviewFromParsing(true);
            setStep('review');
          }}
        />
        <PasteTextModal
          visible={pasteOpen}
          onClose={() => setPasteOpen(false)}
          onSubmit={readPastedText}
        />
      </>
    );
  }

  // 10. Onboarding: Review Parsed Details (The confirm gate before payment & scoring)
  if (step === 'review') {
    return (
      <CareerDetailsScreen
        onboarding
        initialSection={onboardingSection}
        resumeFilename={fileMeta?.fileName}
        versionId={resumeVersionId}
        onBack={() => {
          if (!session) setStep(reviewFromParsing ? 'parsing' : 'signup');
        }}
        onDone={async (profile) => {
          const verId = profile.resume_version_id ?? resumeVersionId;
          if (verId) setResumeVersionId(verId);
          setOnboardingSection(1);
          setOnboardingDraft(null);
          await continueAfterProfile(profile);
        }}
      />
    );
  }

  // A completed profile needs a real uploaded or built resume before membership.
  if (step === 'resume-required') {
    return (
      <ResumeUploadRequiredScreen
        onBack={() => {
          setOnboardingSection(1);
          setStep('review');
        }}
        onBuildResume={() => {
          logger.step('OnboardingFlow', 'User selected Create / Build your resume from resume-required step');
          setStep('resume-builder');
        }}
        onUpload={() => chooseResume('resume-required')}
      />
    );
  }

  // 10b. Onboarding: Build a resume from profile answers (templates + PDF preview/download + push)
  if (step === 'resume-builder') {
    return (
      <ResumeBuilderScreen
        onBack={() => setStep('resume-required')}
        onUploadCv={() => setStep('resume-required')}
        onDone={async (builtVersionId) => {
          logger.step('OnboardingFlow', `ResumeBuilder finished pushing built resume version: ${builtVersionId}`);
          // It takes the place of any file chosen before.
          void clearPendingResume().catch(() => undefined);
          setResumeVersionId(builtVersionId);
          try {
            const updatedProfile = await getCareerProfile();
            await continueAfterProfile(updatedProfile);
          } catch (err) {
            logger.error('OnboardingFlow', 'Failed to read career profile after building resume', err);
            setStep(collegeReferralCode ? 'referral' : 'subscribe');
          }
        }}
      />
    );
  }

  // 11. Scoring - polls GET /candidate/score/me for a real number.
  // Shows a pending state, never a stand-in score. See ScoringScreen.tsx for
  // the worker and Layer 1 configuration this needs to produce one.
  if (step === 'scoring') {
    return (
      <ScoringScreen
        minComputedAt={confirmedAtTimestamp}
        onReady={(score) => {
          void getPendingResume()
            .then((pending) => {
              if (pending && pending.versionId === resumeVersionId &&
                  pending.email === session?.email.toLowerCase()) {
                return clearPendingResume();
              }
            })
            .catch((error) => console.warn('Could not clear completed resume copy:', error));
          setLocalCandidateScore(score);
          setAuthCandidateScore(score);
          if (score.value != null) {
            updateCandidateScore(score.value, score.band, score.computed_at);
          }
          setStep('score');
        }}
        onContinueWithoutScore={() => setStep('notifications')}
      />
    );
  }

  // 12. Score Reveal
  if (step === 'score') {
    return (
      <ScoreRevealScreen
        score={candidateScore?.value ?? undefined}
        band={candidateScore?.band}
        onContinue={() => setStep('notifications')}
        onShare={() => setStep('share')}
      />
    );
  }

  // 16. Notification Permissions
  if (step === 'notifications') {
    const afterNotifications = () => {
      if (candidateScore?.value != null) setStep('share');
      else router.replace('/home');
    };
    return (
      <NotificationPermissionScreen
        onAllow={afterNotifications}
        onNotNow={afterNotifications}
      />
    );
  }

  // 17. Share Result Screen
  if (step === 'share') {
    return (
      <ShareResultScreen
        score={candidateScore?.value ?? undefined}
        maxScore={UI_SCORE_MAX}
        bandName={bandLabel(candidateScore?.band) || undefined}
        candidateName={resumeInfo.name || userName || undefined}
        candidateField={resumeInfo.field || undefined}
        candidateCity={resumeInfo.city || undefined}
        scoreDate={resumeInfo.scoreDate}
        onBack={() => {
          refreshScore().catch(() => undefined);
          router.replace('/home');
        }}
        onShare={async (showExact, imageUri) => {
          await shareBharatpathCard({
            imageUri,
            showExact,
            score: candidateScore?.value ?? undefined,
            band: bandLabel(candidateScore?.band) || undefined,
          });
          refreshScore().catch(() => undefined);
          router.replace('/home');
        }}
      />
    );
  }

  // Any other step has no page of its own: the home page is `app/home.tsx`.
  return <Redirect href="/home" />;
}
