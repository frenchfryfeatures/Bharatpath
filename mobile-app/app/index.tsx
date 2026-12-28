/**
 * BharatPath - Foundation Preview & Authentication Flow
 * Seamlessly connects Candidate Auth (Cognito-aligned) with the Onboarding & Core App.
 */
import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Redirect, useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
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
import { resumeStep, stepFor } from '@/services/profile/signUpProgress';
import { approveResume, finishOnboarding, getOnboardingState, type OnboardingState } from '@/services/api/onboardingState';
import { fillDraftFromResume } from '@/services/api/resumeBuilder';
import { saveCareerProfile, type CareerDetails } from '@/services/api/career';
import { AppAlert } from '@/components/feedback/AppAlert';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ScoreRevealScreen } from '@/screens/onboarding/ScoreRevealScreen';
import { NotificationPermissionScreen } from '@/screens/onboarding/NotificationPermissionScreen';
import { ShareResultScreen } from '@/screens/onboarding/ShareResultScreen';
import { shareBharatpathCard } from '@/services/share/shareCard';
import type { ResumeVersionDetailResponse } from '@/services/api/resume';
import { extractCandidateResumeInfo } from '@/services/profile/extractedResume';
import { bandLabel, UI_SCORE_MAX } from '@/services/api/scoring';
import { useAuthContext } from '@/context/AuthContext';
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
  | 'parsing'
  | 'your-resume'
  | 'resume-builder'
  | 'quick'
  | 'check-details'
  | 'score'
  | 'notifications'
  | 'share';

/** Pages a link may name. Anything else is wherever the server says they are. */
const LINKED_STEPS: readonly string[] = ['intro', 'login', 'signup', 'subscribe', 'score', 'notifications', 'share'];

export default function FoundationPreview() {
  const router = useRouter();
  const params = useLocalSearchParams<{ step?: string }>();
  const {
    session,
    candidateFullName,
    candidateScore,
    refreshScore,
    rememberCandidate,
    signOut,
    isLoading: authLoading,
  } = useAuthContext();
  const [step, setStep] = useState<AppStep>(
    params.step && LINKED_STEPS.includes(params.step) ? params.step as AppStep : 'splash',
  );
  // The server's last answer about this student.
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [fileMeta, setFileMeta] = useState<UploadedFileMeta | undefined>();
  const [parsingAttempt, setParsingAttempt] = useState(0);
  const [pasteOpen, setPasteOpen] = useState(false);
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
  // What was typed on Sign Up, so leaving it (Back, Log in) and returning
  // keeps the phone and the rest. Passwords are never kept.
  const [signupDraft, setSignupDraft] = useState<SignUpDraft | null>(null);

  const [resumeVersionId, setResumeVersionId] = useState<string | undefined>();
  const [resumeVersionDetails, setResumeVersionDetails] =
    useState<ResumeVersionDetailResponse | null>(null);
  const [subscriptionGateReady, setSubscriptionGateReady] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const splashRestoreStarted = useRef(false);
  const appliedStepParam = useRef<string | null>(null);

  const prevStepRef = useRef<AppStep>(step);
  useEffect(() => {
    if (prevStepRef.current !== step) {
      logger.step('OnboardingFlow', `Step transition: ${prevStepRef.current} -> ${step}`, {
        userEmail: userEmail || session?.email || null,
        resumeVersionId: resumeVersionId || null,
        hasFileMeta: Boolean(fileMeta),
      });
      prevStepRef.current = step;
    }
  }, [step, userEmail, session?.email, resumeVersionId, fileMeta]);

  // Refresh candidate score on screen focus so newly scored resumes are reflected
  useFocusEffect(
    useCallback(() => {
      if (session && (step === 'score' || step === 'share')) {
        refreshScore().catch(() => undefined);
      }
    }, [refreshScore, session, step]),
  );

  useEffect(() => {
    if (!params.step || authLoading || appliedStepParam.current === params.step) return;
    appliedStepParam.current = params.step;
    if (!LINKED_STEPS.includes(params.step)) {
      // The gate, or a button on Home, sent them here: ask the server, without
      // the opening logo.
      splashRestoreStarted.current = false;
      setSplashDone(true);
      setStep('splash');
      return;
    }
    setStep(params.step as AppStep);
    if (params.step === 'intro' || params.step === 'login') {
      setUserEmail('');
      setUserName('');
      setSignupDraft(null);
      setUserPassword('');
      setOnboarding(null);
      setResumeVersionId(undefined);
      setResumeVersionDetails(null);
      setFileMeta(undefined);
      setIntakePayload(undefined);
      setOnboardingDraft(null);
    }
  }, [params.step, authLoading]);

  /** Where the server says this student is. */
  const follow = (state: OnboardingState) => {
    setOnboarding(state);
    const next = stepFor(state);
    setSubscriptionGateReady(next === 'subscribe');
    if (next === 'home') router.replace('/home');
    else setStep(next);
  };

  /** Nothing is known about this person, so nobody is moved. */
  const couldNotAsk = (error: unknown, again: () => void) => {
    logger.warn('OnboardingFlow', 'Could not ask the server where this student is', error);
    if ((error as { status?: number } | null)?.status === 401) { setStep('login'); return; }
    // Their score was kept on this phone, so they have been a member: Home is
    // always open to them, and says itself what could not be loaded.
    if ((error as { status?: number } | null)?.status === 0 && candidateScore?.status === 'READY') {
      router.replace('/home');
      return;
    }
    AppAlert.alert(
      'Could not load your account',
      'Check your connection and try again.',
      [
        { text: 'Try again', onPress: again },
        {
          text: 'Log out',
          style: 'secondary',
          onPress: () => { void signOut().catch(() => undefined).finally(() => setStep('intro')); },
        },
      ],
      { cancelable: false },
    );
  };

  // The plans are asked about each time they are shown: a college may have
  // given this student a seat, or they may have paid on another device.
  useEffect(() => {
    if (step !== 'subscribe') { setSubscriptionGateReady(false); return; }
    if (subscriptionGateReady) return;
    let cancelled = false;
    const ask = async () => {
      const active = session || await getCurrentSession();
      if (cancelled) return;
      if (!active) { setStep('login'); return; }
      const state = await getOnboardingState();
      if (!cancelled) follow(state);
    };
    const run = () => { ask().catch((error) => { if (!cancelled) couldNotAsk(error, run); }); };
    run();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `follow` and `couldNotAsk` are made on every draw.
  }, [session, step]);

  const resumeInfo = useMemo(() => {
    return extractCandidateResumeInfo(
      resumeVersionDetails,
      userName || candidateFullName || undefined,
    );
  }, [resumeVersionDetails, userName, candidateFullName]);

  /** Each new file or pasted text is read from the start. */
  const startParsing = (payload: ResumeIntakePayload) => {
    setFileMeta(payload.fileMeta);
    setIntakePayload(payload);
    setResumeVersionId(undefined);
    setParsingAttempt((value) => value + 1);
    setStep('parsing');
  };

  const chooseResume = async () => {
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
      // The file is its owner's, so a shared phone never mixes people up.
      await updatePendingResume({ email: session?.email.toLowerCase() });
      startParsing({ source: 'upload', fileMeta: pending.file });
    } catch (error) {
      console.warn('Could not select resume:', error);
      AppAlert.alert('File selection failed', 'Please choose your resume again.');
    }
  };

  const readPastedText = (text: string) => {
    setPasteOpen(false);
    void clearPendingResume().catch(() => undefined);
    startParsing({
      source: 'paste',
      fileMeta: { fileName: 'Pasted_Resume.txt', fileSize: `${text.length} chars` },
      pastedText: text,
    });
  };

  /** Back to "Your resume", with nothing kept that would bring the file back. */
  const goOnWithoutCv = () => {
    void clearPendingResume().catch(() => undefined);
    setFileMeta(undefined);
    setIntakePayload(undefined);
    setResumeVersionId(undefined);
    setStep('your-resume');
  };

  /** Saves what was typed on Sign Up, now that there is an account to save it to. */
  const saveTyped = async (email: string) => {
    if (!onboardingDraft || email.toLowerCase() !== userEmail.toLowerCase()) return;
    if (userName) await updateCandidateName(userName).catch((error) => console.warn('Could not save the name:', error));
    await saveCareerProfile(onboardingDraft, null, false, fileMeta?.fileName)
      .catch((error) => console.warn('Could not save the sign-up details:', error));
    setOnboardingDraft(null);
  };

  /** A signed-in student: a file still to be read first, then the server's answer. */
  const openAccount = async (email?: string) => {
    logger.step('OnboardingFlow', 'openAccount starting');
    try {
      const [state, pending] = await Promise.all([
        getOnboardingState(),
        // Only this account's own pending resume; anyone else's is deleted.
        claimPendingResume(email),
      ]);
      setOnboarding(state);
      const fromHome = params.step === 'resume' && state.resume_state !== 'SAVED';
      if (pending && !pending.versionId && (state.next_step !== 'HOME' || fromHome)) {
        startParsing({ source: 'upload', fileMeta: pending.file });
        return;
      }
      // Read already, or no longer needed: the server knows about it.
      if (pending) await clearPendingResume().catch(() => undefined);
      setFileMeta(undefined);
      setIntakePayload(undefined);
      setResumeVersionId(state.review_version_id ?? undefined);
      // "Add your resume" on Home, for a member with none saved.
      if (fromHome && state.next_step === 'HOME') setStep(resumeStep(state));
      else follow(state);
    } catch (error) {
      if (email) setUserEmail(email);
      couldNotAsk(error, () => { void openAccount(email); });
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
        await openAccount(activeSession.email);
        return;
      }
      const pending = await getPendingResume();
      if (cancelled) return;
      if (pending?.email) setUserEmail(pending.email);
      setStep(pending?.email ? 'login' : 'intro');
    })().catch((error) => {
      console.warn('Could not restore onboarding:', error);
      if (!cancelled) setStep('intro');
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `openAccount` is made on every draw.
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
          setUserEmail(data.email);
          setUserName(data.fullName);
          setUserPassword(data.password);
          if (isUnconfirmed) {
            setStep('verify-email');
          } else {
            if (userName !== data.fullName) await updateCandidateName(data.fullName).catch(() => undefined);
            await saveCareerProfile(data.details, null, false, fileMeta?.fileName)
              .catch((error) => console.warn('Could not save the sign-up details:', error));
            setOnboardingDraft(null);
            await openAccount(data.email);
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
          // The code was entered, and the login after it had to be typed.
          await saveTyped(data.session.email);
          setUserPassword('');
          await openAccount(data.session.email);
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

          // 3. What they typed, then wherever the server says they are.
          await saveTyped(userEmail);
          await openAccount(userEmail);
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
        onBack={() => setStep('intro')}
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
        onGotIt={() => { void openAccount(session?.email); }}
      />
    );
  }

  // 7. Membership / Payment Screen (after completing Step 1, 2, 3, 4)
  if (step === 'subscribe') {
    if (!subscriptionGateReady) {
      return (
        <LoadingState />
      );
    }
    return (
      <SubscribeScreen
        candidateName={userName}
        onSubscribed={async () => {
          // The approved resume goes to be scored. Home asks again if this fails.
          await finishOnboarding().catch((error) =>
            logger.warn('OnboardingFlow', 'The score could not be asked for yet', error));
          router.replace('/home');
        }}
        onBack={() => setStep('check-details')}
      />
    );
  }

  // 9. Onboarding: Resume Parsing
  if (step === 'parsing') {
    return (
      <>
        <ParsingScreen
          key={parsingAttempt}
          fileMeta={fileMeta}
          payload={intakePayload}
          existingVersionId={resumeVersionId}
          onBack={goOnWithoutCv}
          onTryAnother={() => void chooseResume()}
          onPasteInstead={() => setPasteOpen(true)}
          onWithoutCv={goOnWithoutCv}
          onReviewFound={async (versionId, details) => {
            // A failure here stays on this page, which offers it again.
            const state = await getOnboardingState();
            setOnboarding(state);
            setResumeVersionId(state.review_version_id ?? versionId);
            setResumeVersionDetails(details);
            void clearPendingResume().catch(() => undefined);
            setStep('check-details');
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

  // 10. Check your details: what we read, or what they typed.
  if (step === 'check-details') {
    return (
      <CareerDetailsScreen
        onboarding
        initialSection={1}
        resumeFilename={fileMeta?.fileName}
        versionId={resumeVersionId}
        onBack={() => setStep('your-resume')}
        onDone={async (profile) => {
          const versionId = resumeVersionId ?? profile.resume_version_id;
          if (!versionId) { setStep('your-resume'); return; }
          const { draft } = await fillDraftFromResume(versionId, true);
          follow(await approveResume({ expected_updated_at: draft.updated_at }));
        }}
      />
    );
  }

  // 10a. Your resume: upload one, or build one.
  if (step === 'your-resume' || step === 'quick') {
    return (
      <ResumeUploadRequiredScreen
        onBack={onboarding?.next_step === 'HOME' ? () => router.replace('/home') : undefined}
        onBuildResume={() => setStep('resume-builder')}
        onUpload={() => chooseResume()}
      />
    );
  }

  // 10b. Onboarding: build a resume from profile answers.
  if (step === 'resume-builder') {
    return (
      <ResumeBuilderScreen
        onBack={() => setStep('your-resume')}
        onUploadCv={() => setStep('your-resume')}
        onDone={async () => {
          // It takes the place of any file chosen before.
          void clearPendingResume().catch(() => undefined);
          await openAccount(session?.email);
        }}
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
