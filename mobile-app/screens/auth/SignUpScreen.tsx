import { FieldSkeleton } from '@/components/feedback/FieldSkeleton';
import { IndianCityDropdown } from '@/components/inputs/IndianCityDropdown';
import Svg, { Path } from 'react-native-svg';
import React, { useState, useRef, useEffect } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import type { UploadedFileMeta } from '@/screens/onboarding/ResumeIntakeScreen';
import { previewSignupResume, type CareerDetails } from '@/services/api/career';
import { OnboardingProgress } from '@/screens/onboarding/OnboardingProgress';
import { passwordRequirements } from '@/services/profile/onboarding';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  ActivityIndicator,
  AccessibilityInfo,
  findNodeHandle,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { beginInvite, captureInvite, readInvite } from '@/services/api/referrals';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CloudArrowUp,
  FileText,
  Gift,
  GraduationCap,
  User,
  EnvelopeSimple,
  Lock,
  Eye,
  EyeSlash,
  WarningCircle,
  Check,
  X,
} from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import { signUpWithEmail } from '@/services/api/auth';
import { ApiError } from '@/services/api/client';
import { codeErrorMessage } from '@/services/api/errorMessages';
import { useAuthContext } from '@/context/AuthContext';
import { PhoneNumberInput } from '@/components/inputs/PhoneNumberInput';
import { clearPendingResume, keepPendingResume } from '@/services/storage/pendingResume';
import { resumeFileError } from '@/services/profile/resumeFile';
import { cleanName, nameProblem } from '@/utils/fullName';
import { logger } from '@/utils/logger';

export interface SignUpFormData {
  referralCode?: string;
  details: CareerDetails;
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface SignUpScreenProps {
  onResumeSelected?: (file: UploadedFileMeta | undefined) => void;
  onBack?: () => void;
  onNavigateToLogin?: () => void;
  onSubmit?: (
    data: SignUpFormData,
    isUnconfirmed?: boolean,
  ) => void | Promise<void>;
  initialFullName?: string;
  initialEmail?: string;
  initialPhone?: string;
  initialCity?: string;
  initialWorkStatus?: string;
  initialReferralCode?: string;
  initialFileMeta?: UploadedFileMeta | null;
  initialCareerDetails?: CareerDetails;
  /** Everything typed so far except passwords, reported as it changes so
   *  Back and forward again restores it (2026-11-23: the phone was lost). */
  onDraftChange?: (draft: SignUpDraft) => void;
}

export interface SignUpDraft {
  fullName: string;
  email: string;
  phone: string;
  currentCity: string;
  workStatus: string;
  referralCode: string;
}

/** Said when nothing is known to be wrong with the file, so reading it again can work. */
const READ_AGAIN = 'We could not read your resume. Fill in your details yourself, or try reading it again.';

type SignUpField =
  | 'fullName'
  | 'email'
  | 'phone'
  | 'currentCity'
  | 'workStatus'
  | 'password'
  | 'confirmPassword';

export function SignUpScreen({
  onBack,
  onNavigateToLogin,
  onSubmit,
  onResumeSelected,
  initialFullName,
  initialEmail,
  initialPhone,
  initialCity,
  initialWorkStatus,
  initialReferralCode,
  initialFileMeta,
  initialCareerDetails,
  onDraftChange,
}: SignUpScreenProps) {
  const { rememberCandidate } = useAuthContext();
  const [fullName, setFullName] = useState(initialFullName || '');
  const [resumeName, setResumeName] = useState(initialFileMeta?.fileName || '');
  const [resumeDetails, setResumeDetails] = useState<CareerDetails>(
    initialCareerDetails || {},
  );
  const [phone, setPhone] = useState(initialPhone || '');
  const [currentCity, setCurrentCity] = useState(
    initialCity ||
    (typeof initialCareerDetails?.current_city === 'string'
      ? initialCareerDetails.current_city
      : ''),
  );
  const [workStatus, setWorkStatus] = useState(initialWorkStatus || '');
  const [referralCode, setReferralCode] = useState(initialReferralCode || '');
  const params = useLocalSearchParams();
  const linkedCode = typeof params.ref === 'string' ? params.ref.trim().toUpperCase().slice(0, 40) : '';
  const [inviteCode, setInviteCode] = useState(linkedCode);
  const captured = useRef('');
  const editedInvite = useRef(false);
  useEffect(() => {
    if (linkedCode && captured.current !== linkedCode) {
      captured.current = linkedCode;
      setInviteCode(linkedCode);
      const tags: Record<string, string> = {};
      for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
        const value = params[name];
        if (typeof value === 'string') tags[name] = value.slice(0, 128);
      }
      captureInvite(linkedCode, typeof params.journey === 'string' ? params.journey : undefined, tags);
    }
  }, [linkedCode, params]);
  useEffect(() => {
    let active = true;
    if (!linkedCode) {
      void readInvite().then((saved) => {
        if (active && saved && !editedInvite.current) setInviteCode(saved.code);
      });
    }
    return () => { active = false; };
  }, [linkedCode]);
  const [readingResume, setReadingResume] = useState(false);
  const [resumeReadError, setResumeReadError] = useState<string | null>(null);
  const [identityNotice, setIdentityNotice] = useState<string | null>(null);
  // Only the newest CV's answer may land (pick A, then B: A's late reply is
  // dropped), and a new CV replaces only what the previous CV filled in --
  // never what the person typed themselves.
  const readToken = useRef(0);
  const autoFilled = useRef(new Set<string>());
  const pendingFileRef = useRef<any>(null);
  const careerDetails = (): CareerDetails => ({
    ...resumeDetails,
    phone,
    current_city: currentCity.trim().replace(/\s+/g, ' '),
    work_status: workStatus,
    ...(workStatus === 'FRESHER'
      ? { experience_years: 0, experience_months: 0, currently_employed: 'NO' }
      : {}),
  });
  const [email, setEmail] = useState(initialEmail || '');
  const draftReporter = useRef(onDraftChange);
  draftReporter.current = onDraftChange;
  useEffect(() => {
    draftReporter.current?.({ fullName, email, phone, currentCity, workStatus, referralCode });
  }, [fullName, email, phone, currentCity, workStatus, referralCode]);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // The field `errorMsg` is about, when it is about one: the message is shown
  // under that field, which is scrolled to and focused (BP-20). Null for a
  // server error, which keeps the box above the form.
  const [invalidField, setInvalidField] = useState<SignUpField | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Explicit input refs for clean, controlled keyboard navigation
  const fullNameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  // The city is a picker, not a text field: "focus" moves the screen
  // reader's focus to it, so the error is read out where it applies.
  const cityViewRef = useRef<View>(null);
  const currentCityRef = useRef({
    focus: () => {
      const node = cityViewRef.current ? findNodeHandle(cityViewRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    },
  });
  const scrollRef = useRef<ScrollView>(null);
  const fieldOffsets = useRef<Record<string, { y: number; height: number }>>({});
  // How much of the form shows: all of it, less the keyboard while that is open.
  const viewHeight = useRef(Infinity);
  const formYRef = useRef<number>(0);
  const activeFieldKey = useRef<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        const height = e.endCoordinates?.height || 280;
        setKeyboardHeight(height);
        if (activeFieldKey.current) {
          scrollToField(activeFieldKey.current);
        }
      },
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardHeight(0);
        activeFieldKey.current = null;
      },
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const onFieldLayout = (key: string, event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    const grew = height > (fieldOffsets.current[key]?.height ?? height);
    fieldOffsets.current[key] = { y, height };
    // The password's rules open under it while it is being typed.
    if (grew && activeFieldKey.current === key) scrollToField(key);
  };

  const scrollToField = (key: string) => {
    activeFieldKey.current = key;
    const performScroll = () => {
      const field = fieldOffsets.current[key];
      if (field && scrollRef.current) {
        const top = formYRef.current + field.y;
        // Near the top, or higher when what is under the field would not fit.
        const end = top + field.height + 12 - viewHeight.current;
        scrollRef.current.scrollTo({ y: Math.max(0, top - 70, Math.min(top, end)), animated: true });
      }
    };
    performScroll();
    setTimeout(performScroll, 80);
    setTimeout(performScroll, 200);
    setTimeout(performScroll, 350);
  };

  // Validation rules according to backend invariants:
  // - full_name: the server's own rule (utils/fullName.ts)
  // - candidate pool: 8 characters, uppercase, lowercase and a number
  const validate = (): boolean => {
    setErrorMsg(null);
    setInvalidField(null);
    if (readingResume) return false;
    // The first problem in the order the form reads, shown at its field,
    // scrolled into view and focused -- not a message at the top of the form
    // while the button stays on screen (BP-20).
    const fail = (
      key: SignUpField,
      message: string,
      ref?: { current: { focus?: () => void } | null },
    ): false => {
      setErrorMsg(message);
      setInvalidField(key);
      scrollToField(key);
      if (ref) requestAnimationFrame(() => ref.current?.focus?.());
      return false;
    };

    const wrongName = nameProblem(fullName);
    if (wrongName) return fail('fullName', wrongName, fullNameRef);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) return fail('email', 'Please enter your email address.', emailRef);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return fail('email', 'Please enter a valid email address.', emailRef);
    }

    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      return fail('phone', 'Enter a valid mobile number for the selected country.', phoneRef);
    }

    const normalizedCity = currentCity.replace(/[\u2018\u2019\u02BC]/g, "'").trim().replace(/\s+/g, ' ');
    if (!normalizedCity) return fail('currentCity', 'Please enter your current city.', currentCityRef);
    if (
      normalizedCity.length > 100 ||
      !/\p{L}/u.test(normalizedCity) ||
      !/^[\p{L}\p{M} .'-]+$/u.test(normalizedCity)
    ) {
      return fail(
        'currentCity',
        'Current city can only contain letters, spaces, dots, hyphens, and apostrophes.',
        currentCityRef,
      );
    }

    if (!workStatus) return fail('workStatus', 'Choose experienced or fresher.');

    if (password.length < 8) {
      return fail('password', 'Password must be at least 8 characters long.', passwordRef);
    }
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
      return fail(
        'password',
        'Password must include uppercase, lowercase and a number. Symbols are optional.',
        passwordRef,
      );
    }

    if (password !== confirmPassword) {
      return fail('confirmPassword', 'Passwords do not match.', confirmPasswordRef);
    }

    return true;
  };

  const requirements = passwordRequirements(password);
  const canReadAgain = resumeReadError === READ_AGAIN;

  const readResume = async (file: any) => {
    const token = ++readToken.current;
    setReadingResume(true);
    setResumeReadError(null);
    setIdentityNotice(null);
    try {
      logger.step('SignUpScreen', 'Calling previewSignupResume (/auth/resume-preview)');
      const facts = await previewSignupResume(file);
      if (token !== readToken.current) return; // a newer CV was chosen
      setResumeDetails(facts.details);
      // Fill a field when it is empty or holds the previous CV's value.
      const fill = (key: string, value: unknown, current: string, set: (v: string) => void) => {
        const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
        if (!text) return;
        if (!current.trim() || autoFilled.current.has(key)) {
          set(text);
          autoFilled.current.add(key);
        }
      };
      fill('fullName', facts.full_name, fullName, setFullName);
      fill('email', facts.email, email, setEmail);
      fill('phone', facts.details?.phone, phone, setPhone);
      fill('currentCity', facts.details?.current_city, currentCity, setCurrentCity);
      fill('workStatus', facts.details?.work_status, workStatus, setWorkStatus);
      // Someone else's CV: say so, and change nothing the person typed.
      const cvName = (facts.full_name || '').trim();
      if (cvName && fullName.trim() && !autoFilled.current.has('fullName') &&
          cvName.toLowerCase() !== fullName.trim().toLowerCase()) {
        setIdentityNotice(`This resume names ${cvName}. Your own details were kept as you entered them; check that the resume is yours.`);
      }
    } catch (err) {
      if (token !== readToken.current) return;
      logger.warn('SignUpScreen', 'Resume preview failed', err);
      setResumeReadError(codeErrorMessage(err instanceof ApiError && err.code) ?? READ_AGAIN);
    } finally {
      if (token === readToken.current) setReadingResume(false);
    }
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
      if (result.canceled) return;
      const asset = result.assets[0];
      logger.step('SignUpScreen', `Document picked: ${asset.name}`, {
        size: asset.size,
        mimeType: asset.mimeType,
        uri: asset.uri,
      });
      const fileError = resumeFileError(asset);
      if (fileError) {
        logger.warn('SignUpScreen', `Picked resume rejected by validation: ${fileError}`, asset);
        setErrorMsg(fileError);
        return;
      }
      const pending = await keepPendingResume({
        fileName: asset.name,
        fileUri: asset.uri,
        fileSizeBytes: asset.size,
        fileSize: asset.size
          ? `${Math.round(asset.size / 1024)} KB`
          : '',
        mimeType: asset.mimeType,
      });
      setResumeName(asset.name);
      onResumeSelected?.(pending.file);
      setErrorMsg(null);
      pendingFileRef.current = pending.file;
      await readResume(pending.file);
    } catch (pickerErr) {
      console.warn('Document picker error:', pickerErr);
      setErrorMsg('Could not save this resume on your device. Please choose it again.');
    }
  };

  /** The person typed in a field: a later CV must not replace it. */
  const typed = (key: string) => autoFilled.current.delete(key);

  const handleSubmit = async () => {
    logger.step('SignUpScreen', 'Submit button pressed', { hasResumeSelected: Boolean(resumeName) });
    if (!validate()) {
      logger.warn('SignUpScreen', 'Client-side validation failed before submit', { readingResume });
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      await beginInvite(inviteCode, email);
      const result = await signUpWithEmail({
        fullName: cleanName(fullName),
        email: email.trim().toLowerCase(),
        password,
      });

      if ('unconfirmed' in result && result.unconfirmed) {
        if (onSubmit) {
          await onSubmit(
            {
              fullName: cleanName(fullName),
              email: email.trim().toLowerCase(),
              password,
              confirmPassword,
              details: careerDetails(),
              referralCode: referralCode.trim().toUpperCase(),
            },
            true,
          );
        }
        return;
      }

      rememberCandidate(
        result as any,
        {
          full_name: cleanName(fullName),
          city: null,
          state_code: null,
          updated_at: null,
        },
        fullName.trim(),
      );

      if (onSubmit) {
        await onSubmit(
          {
            fullName: cleanName(fullName),
            email: email.trim().toLowerCase(),
            password,
            confirmPassword,
            details: careerDetails(),
            referralCode: referralCode.trim().toUpperCase(),
          },
          false,
        );
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'user_not_confirmed') {
        if (onSubmit) {
          await onSubmit(
            {
              fullName: cleanName(fullName),
              email: email.trim().toLowerCase(),
              password,
              confirmPassword,
              details: careerDetails(),
              referralCode: referralCode.trim().toUpperCase(),
            },
            true,
          );
          return;
        }
      }
      if (err instanceof ApiError) {
        logger.warn('SignUpScreen', 'Sign-up failed', { code: err.code, status: err.status });
        if (err.code === 'invalid_personal_referral') {
          setErrorMsg("Check your friend's referral code or remove it to continue.");
        } else if (err.code === 'account_contact_in_use' && err.status === 403) {
          // Ours, not Cognito's: the address belongs to the other kind of account.
          setErrorMsg('This email is already used for an employer or college account. Use a different email for your candidate account.');
        } else if (err.code === 'account_contact_in_use' || err.code === 'UsernameExistsException') {
          setErrorMsg(
            'An account with this email already exists. Please sign in instead.',
          );
        } else if (err.code === 'network_error' || err.code === 'request_timeout') {
          setErrorMsg(
            err.problem?.title ||
              'Cannot reach BharatPath. Check your connection and try again.',
          );
        } else {
          setErrorMsg(
            err.problem?.title || err.message || 'Failed to create account.',
          );
        }
      } else {
        logger.error('SignUpScreen', 'Sign-up failed', err);
        setErrorMsg(
          err?.message ||
          'Failed to create account. Please check your connection.',
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.keyboardAvoid}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
        >
          {/* Top Navigation Bar */}
          <View style={styles.topBar}>
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <ArrowLeft size={18} color={Colors.navy} weight="bold" />
            </Pressable>
            <Text style={styles.navTitle}>Create your profile</Text>
            <View style={styles.navPlaceholder} />
          </View>

          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.scrollContent,
              {
                paddingBottom:
                  keyboardHeight > 0 ? keyboardHeight + 120 : Spacing.xxl,
              },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onLayout={(e) => { viewHeight.current = e.nativeEvent.layout.height; }}
          >
            {/* Header / Intro */}
            <View style={styles.headerSection}>
              <OnboardingProgress step={0} />
              <View style={styles.intro}>
                <View style={styles.introText}>
                  <Text style={styles.title}>Basic details</Text>
                  <Text style={styles.subtitle}>
                    {onResumeSelected ? 'Use your resume to fill in your details or enter them below.' : 'Enter your contact and work details.'}
                  </Text>
                </View>
                <Svg width={88} height={72} viewBox="0 0 96 76" accessible={false}>
                  <Path d="M2 60C25 77 43 55 29 50S25 78 56 46" fill="none" stroke={Colors.purple} strokeWidth={1.6} strokeDasharray="4 4" />
                  <Path d="M31 26L89 7 73 54 55 40 47 49 47 35Z" fill={Colors.indigoSemantic.bg} stroke={Colors.indigoSemantic.fg} strokeWidth={1.5} strokeLinejoin="round" />
                  <Path d="M47 35L89 7 55 40 47 49Z" fill={Colors.purple} />
                  <Path d="M55 40L89 7 73 54Z" fill={Colors.goldWarm} stroke={Colors.indigoSemantic.fg} strokeWidth={1.5} strokeLinejoin="round" />
                  <Path d="M20 12L22 19 29 21 22 23 20 30 18 23 11 21 18 19ZM84 53L86 58 91 60 86 62 84 67 82 62 77 60 82 58Z" fill={Colors.goldWarm} />
                </Svg>
              </View>
            </View>

            {onResumeSelected && (
              <View style={styles.resumeSection}>
                <View style={styles.resumeCardRow}>
                  <Pressable
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.resumeCard, pressed && styles.buttonPressed]}
                    disabled={readingResume || isLoading}
                    onPress={() => void chooseResume()}
                  >
                    <View style={styles.uploadIcon}>
                      {resumeName ? <FileText size={23} color={Colors.purple} /> : <CloudArrowUp size={24} color={Colors.purple} weight="duotone" />}
                    </View>
                    <View style={styles.uploadText}>
                      <Text style={styles.uploadTitle} numberOfLines={1}>{resumeName || 'Upload your resume'}</Text>
                      <Text style={styles.inputHint}>{resumeName ? 'Tap to replace' : 'Choose PDF or DOCX'}</Text>
                    </View>
                    <ArrowRight size={18} color={Colors.purple} weight="bold" />
                  </Pressable>
                  {resumeName ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove resume"
                      disabled={readingResume || isLoading}
                      onPress={async () => {
                        logger.step('SignUpScreen', 'User removed selected resume');
                        readToken.current += 1;
                        setReadingResume(false);
                        setResumeReadError(null);
                        setIdentityNotice(null);
                        pendingFileRef.current = null;
                        setResumeName('');
                        setResumeDetails({});
                        onResumeSelected?.(undefined);
                        await clearPendingResume().catch(() => undefined);
                      }}
                      style={styles.removeResumeBtn}
                      hitSlop={8}
                    >
                      <X size={18} color={Colors.navy} weight="bold" />
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.inputHint}>
                  {readingResume
                    ? 'Reading your resume/CV and filling your details… The fields unlock when it is done.'
                    : 'Scoring starts once you have a plan or a college seat.'}
                </Text>
                {resumeReadError ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    <Text style={[styles.inputHint, { color: Colors.red.fg, flexShrink: 1 }]}>{resumeReadError}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={canReadAgain ? 'Read resume again' : 'Choose another file'}
                      disabled={isLoading}
                      onPress={() => {
                        if (!canReadAgain) void chooseResume();
                        else if (pendingFileRef.current) void readResume(pendingFileRef.current);
                      }}
                      hitSlop={8}
                    >
                      <Text style={[styles.inputHint, { color: Colors.brandAccent, fontFamily: 'GeneralSans-Semibold' }]}>{canReadAgain ? 'Try again' : 'Choose another file'}</Text>
                    </Pressable>
                  </View>
                ) : null}
                {identityNotice ? (
                  <Text style={[styles.inputHint, { color: '#7A5C0E', marginTop: 6 }]}>{identityNotice}</Text>
                ) : null}
              </View>
            )}
            {/* Error Message Box: server errors only; a field's error shows at the field. */}
            {errorMsg && !invalidField ? (
              <View style={styles.errorContainer}>
                <WarningCircle size={18} color={Colors.red.fg} weight="fill" />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="assertive">{errorMsg}</Text>
                  {errorMsg.includes('already exists') && onNavigateToLogin ? (
                    <Pressable onPress={onNavigateToLogin} hitSlop={6}>
                      <Text
                        style={{
                          fontFamily: 'GeneralSans-Semibold',
                          fontSize: 13,
                          color: Colors.brandAccent,
                          textDecorationLine: 'underline',
                        }}
                      >
                        Sign in to existing account →
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Form Fields */}
            <View
              style={styles.form}
              onLayout={(e) => {
                formYRef.current = e.nativeEvent.layout.y;
              }}
            >
              {/* Full Name */}
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('fullName', e)}
              >
                <Text style={styles.inputLabel}>Full name *</Text>
                <View
                  style={[
                    styles.inputWrapper,
                    focusedField === 'fullName' && styles.inputWrapperFocused,
                  ]}
                >
                  <User
                    size={20}
                    color={
                      focusedField === 'fullName'
                        ? Colors.brandAccent
                        : Colors.text.muted
                    }
                  />
                  <FieldSkeleton visible={readingResume} />
                  <TextInput
                    accessibilityLabel="Full Name"
                    ref={fullNameRef}
                    style={styles.textInput}
                    placeholder="e.g. Priya Sharma"
                    placeholderTextColor={Colors.text.muted}
                    value={fullName}
                    onChangeText={(text) => {
                      typed('fullName');
                      setFullName(text);
                      if (errorMsg) { setErrorMsg(null); setInvalidField(null); }
                    }}
                    onFocus={() => {
                      setFocusedField('fullName');
                      scrollToField('fullName');
                    }}
                    onBlur={() => {
                      setFocusedField(null);
                      if (activeFieldKey.current === 'fullName')
                        activeFieldKey.current = null;
                    }}
                    autoCapitalize="words"
                    autoCorrect={false}
                    editable={!isLoading && !readingResume}
                    blurOnSubmit={false}
                    returnKeyType="next"
                    onSubmitEditing={() => emailRef.current?.focus()}
                    textContentType="name"
                    autoComplete="name"
                  />
                </View>
                {invalidField === 'fullName' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>

              {/* Email Address */}
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('email', e)}
              >
                <Text style={styles.inputLabel}>Email address *</Text>
                <View
                  style={[
                    styles.inputWrapper,
                    focusedField === 'email' && styles.inputWrapperFocused,
                  ]}
                >
                  <EnvelopeSimple
                    size={20}
                    color={
                      focusedField === 'email'
                        ? Colors.brandAccent
                        : Colors.text.muted
                    }
                  />
                  <FieldSkeleton visible={readingResume} />
                  <TextInput
                    accessibilityLabel="Email Address"
                    ref={emailRef}
                    style={styles.textInput}
                    placeholder="you@example.com"
                    placeholderTextColor={Colors.text.muted}
                    value={email}
                    onChangeText={(text) => {
                      typed('email');
                      setEmail(text);
                      if (errorMsg) { setErrorMsg(null); setInvalidField(null); }
                    }}
                    onFocus={() => {
                      setFocusedField('email');
                      scrollToField('email');
                    }}
                    onBlur={() => {
                      setFocusedField(null);
                      if (activeFieldKey.current === 'email')
                        activeFieldKey.current = null;
                    }}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!isLoading && !readingResume}
                    blurOnSubmit={false}
                    returnKeyType="next"
                    onSubmitEditing={() => passwordRef.current?.focus()}
                    textContentType="emailAddress"
                    autoComplete="email"
                  />
                </View>
                {invalidField === 'email' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>

              {/* Mobile Number */}
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('phone', e)}
              >
                <PhoneNumberInput
                  inputRef={phoneRef}
                  label={readingResume ? 'Mobile number * (filling from your resume…)' : 'Mobile number *'}
                  value={phone}
                  onChange={(value) => {
                    typed('phone');
                    setPhone(value);
                    if (invalidField === 'phone') { setErrorMsg(null); setInvalidField(null); }
                  }}
                  disabled={readingResume || isLoading}
                  onFocus={() => {
                    setFocusedField('phone');
                    scrollToField('phone');
                  }}
                  onBlur={() => {
                    setFocusedField(null);
                    if (activeFieldKey.current === 'phone')
                      activeFieldKey.current = null;
                  }}
                  hint=""
                />
                {invalidField === 'phone' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>

              {/* Current City */}
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('currentCity', e)}
              >
                <Text style={styles.inputLabel}>Current city *</Text>
                <View ref={cityViewRef}>
                  <IndianCityDropdown
                    invalid={invalidField === 'currentCity'}
                    value={currentCity}
                    onChange={(city) => {
                      typed('currentCity');
                      setCurrentCity(city);
                      if (errorMsg) { setErrorMsg(null); setInvalidField(null); }
                    }}
                    placeholder="Select your city"
                    modalTitle="Current city"
                    disabled={isLoading || readingResume}
                  />
                  <FieldSkeleton visible={readingResume} />
                </View>
                {invalidField === 'currentCity' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>

              {/* Work Status */}
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('workStatus', e)}
              >
                <Text style={styles.inputLabel}>Work status *</Text>
                <View style={styles.workStatusRow}>
                  {[
                    { value: 'EXPERIENCED', label: "I'm experienced" },
                    { value: 'FRESHER', label: "I'm a fresher" },
                  ].map((item) => (
                    <Pressable
                      key={item.value}
                      onPress={() => {
                        typed('workStatus');
                        setWorkStatus(item.value);
                        if (invalidField === 'workStatus') { setErrorMsg(null); setInvalidField(null); }
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: workStatus === item.value }}
                      disabled={readingResume}
                      style={[
                        styles.workStatusCard,
                        workStatus === item.value && styles.workStatusCardSelected,
                      ]}
                    >
                      {item.value === 'FRESHER'
                        ? <GraduationCap size={19} color={workStatus === item.value ? Colors.purple : Colors.text.muted} />
                        : <Briefcase size={19} color={workStatus === item.value ? Colors.purple : Colors.text.muted} />}
                      <Text
                        style={[
                          styles.workStatusText,
                          workStatus === item.value && styles.workStatusTextSelected,
                        ]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {invalidField === 'workStatus' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>
              <SectionTitle title="Account security" />
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('password', e)}
              >
                <Text style={styles.inputLabel}>Password *</Text>
                <View
                  style={[
                    styles.inputWrapper,
                    focusedField === 'password' && styles.inputWrapperFocused,
                  ]}
                >
                  <Lock
                    size={20}
                    color={
                      focusedField === 'password'
                        ? Colors.brandAccent
                        : Colors.text.muted
                    }
                  />
                  <TextInput
                    accessibilityLabel="Password"
                    ref={passwordRef}
                    style={styles.textInput}
                    placeholder="At least 8 characters"
                    placeholderTextColor={Colors.text.muted}
                    value={password}
                    onChangeText={(text) => {
                      setPassword(text);
                      if (errorMsg) { setErrorMsg(null); setInvalidField(null); }
                    }}
                    onFocus={() => {
                      setFocusedField('password');
                      scrollToField('password');
                    }}
                    onBlur={() => {
                      setFocusedField(null);
                      if (activeFieldKey.current === 'password')
                        activeFieldKey.current = null;
                    }}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!isLoading}
                    blurOnSubmit={false}
                    returnKeyType="next"
                    onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                    textContentType="newPassword"
                    autoComplete="new-password"
                  />
                  <Pressable
                    onPress={() => setShowPassword(!showPassword)}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    hitSlop={8}
                    style={styles.eyeButton}
                  >
                    {showPassword ? (
                      <EyeSlash size={20} color={Colors.text.muted} />
                    ) : (
                      <Eye size={20} color={Colors.text.muted} />
                    )}
                  </Pressable>
                </View>
                {password.length > 0 ? (
                  <View style={{ backgroundColor: '#F7F4EC', borderColor: '#E7E0D4', borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 }}>
                    {requirements.map(({ label, met }) => {
                      const Icon = met ? Check : X;
                      const color = met ? '#1F6B45' : '#A33A2B';
                      return <View key={label} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                        <Icon size={17} color={color} weight="bold" />
                        <Text accessibilityLabel={`${label}: ${met ? 'met' : 'not met'}`} style={[styles.inputHint, { color, fontFamily: 'GeneralSans-Medium', flex: 1 }]}>{label}</Text>
                      </View>;
                    })}
                  </View>
                ) : (
                  <Text style={styles.inputHint}>
                    Use 8+ characters with upper and lowercase letters and a number.
                  </Text>
                )}
                {invalidField === 'password' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>

              {/* Confirm Password */}
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('confirmPassword', e)}
              >
                <Text style={styles.inputLabel}>Confirm password *</Text>
                <View
                  style={[
                    styles.inputWrapper,
                    focusedField === 'confirmPassword' &&
                    styles.inputWrapperFocused,
                  ]}
                >
                  <Lock
                    size={20}
                    color={
                      focusedField === 'confirmPassword'
                        ? Colors.brandAccent
                        : Colors.text.muted
                    }
                  />
                  <TextInput
                    accessibilityLabel="Confirm Password"
                    ref={confirmPasswordRef}
                    style={styles.textInput}
                    placeholder="Re-enter your password"
                    placeholderTextColor={Colors.text.muted}
                    value={confirmPassword}
                    onChangeText={(text) => {
                      setConfirmPassword(text);
                      if (errorMsg) { setErrorMsg(null); setInvalidField(null); }
                    }}
                    onFocus={() => {
                      setFocusedField('confirmPassword');
                      scrollToField('confirmPassword');
                    }}
                    onBlur={() => {
                      setFocusedField(null);
                      if (activeFieldKey.current === 'confirmPassword')
                        activeFieldKey.current = null;
                    }}
                    secureTextEntry={!showConfirmPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!isLoading}
                    blurOnSubmit={true}
                    returnKeyType="done"
                    onSubmitEditing={handleSubmit}
                    textContentType="newPassword"
                    autoComplete="new-password"
                  />
                  <Pressable
                    onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                    accessibilityRole="button"
                    accessibilityLabel={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'}
                    hitSlop={8}
                    style={styles.eyeButton}
                  >
                    {showConfirmPassword ? (
                      <EyeSlash size={20} color={Colors.text.muted} />
                    ) : (
                      <Eye size={20} color={Colors.text.muted} />
                    )}
                  </Pressable>
                </View>
                {confirmPassword.length > 0 && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {confirmPassword === password ? <Check size={17} color="#1F6B45" weight="bold" /> : <X size={17} color="#A33A2B" weight="bold" />}
                    <Text style={[styles.inputHint, { fontFamily: 'GeneralSans-Medium', color: confirmPassword === password ? '#1F6B45' : '#A33A2B' }]}>
                      {confirmPassword === password ? 'Passwords match.' : 'Passwords do not match.'}
                    </Text>
                  </View>
                )}
                {invalidField === 'confirmPassword' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>

              <SectionTitle title="Referral codes" />
              <View style={styles.inputGroup} onLayout={(e) => onFieldLayout('inviteCode', e)}>
                <Text style={styles.inputLabel}>Friend’s referral code</Text>
                <View style={[styles.inputWrapper, styles.codeWrapper, focusedField === 'inviteCode' && styles.inputWrapperFocused]}>
                  <View style={styles.codeIcon}><Gift size={20} weight="duotone" color={Colors.purple} /></View>
                  <TextInput
                    style={[styles.textInput, styles.codeInput]}
                    accessibilityLabel="Friend’s referral code"
                    value={inviteCode}
                    onChangeText={(value) => {
                      editedInvite.current = true;
                      setInviteCode(value.toUpperCase());
                    }}
                    maxLength={40}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    placeholder="BP-ABCD-EFGH-JKMN"
                    editable={!isLoading}
                    placeholderTextColor={Colors.text.muted}
                    onFocus={() => {
                      setFocusedField('inviteCode');
                      scrollToField('inviteCode');
                    }}
                    onBlur={() => {
                      setFocusedField(null);
                      if (activeFieldKey.current === 'inviteCode') activeFieldKey.current = null;
                    }}
                  />
                  {!!inviteCode && !isLoading && (
                    <Pressable accessibilityRole="button" accessibilityLabel="Clear friend’s referral code"
                      hitSlop={10} onPress={() => { editedInvite.current = true; setInviteCode(''); }}>
                      <X size={17} color={Colors.text.muted} />
                    </Pressable>
                  )}
                </View>
                <Text style={styles.inputHint}>Your friend can earn points after your first payment.</Text>
              </View>

              {/* College Referral Code (Optional) */}
              <View
                style={styles.inputGroup}
                onLayout={(e) => onFieldLayout('referralCode', e)}
              >
                <Text style={styles.inputLabel}>College referral code</Text>
                <View style={[styles.inputWrapper, styles.codeWrapper, focusedField === 'referralCode' && styles.inputWrapperFocused]}>
                  <View style={styles.codeIcon}><GraduationCap size={20} weight="duotone" color={Colors.purple} /></View>
                  <TextInput
                    style={[styles.textInput, styles.codeInput]}
                    accessibilityLabel="College referral code"
                    value={referralCode}
                    onChangeText={(value) => setReferralCode(value.toUpperCase())}
                    maxLength={32}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    placeholder="ABCD-EFGH-JKMN"
                    placeholderTextColor={Colors.text.muted}
                    editable={!isLoading}
                    onFocus={() => {
                      setFocusedField('referralCode');
                      scrollToField('referralCode');
                    }}
                    onBlur={() => {
                      setFocusedField(null);
                      if (activeFieldKey.current === 'referralCode')
                        activeFieldKey.current = null;
                    }}
                  />
                </View>
                <Text style={styles.inputHint}>After email verification, you can choose to link your college.</Text>
              </View>
            </View>

            {/* Submit Button */}
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                (isLoading || readingResume) && styles.primaryButtonDisabled,
                pressed && !isLoading && styles.buttonPressed,
              ]}
              // Always pressable: pressing it is how a person finds out which
              // field is missing -- the error appears at that field (BP-20).
              // It used to stay disabled until four fields were filled, with
              // nothing saying which.
              onPress={handleSubmit}
              disabled={isLoading || readingResume}
              accessibilityRole="button"
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Text style={styles.primaryButtonText}>Create Account</Text>
                  <ArrowRight size={19} weight="bold" color={Colors.text.onNavy} />
                </>
              )}
            </Pressable>

            {/* Bottom Switch Link */}
            <View style={styles.switchRow}>
              <Text style={styles.switchText}>Already have an account?</Text>
              <Pressable
                onPress={onNavigateToLogin}
                hitSlop={8}
                disabled={isLoading}
              >
                <Text style={styles.switchLink}>Sign In</Text>
              </Pressable>
            </View>

            {/* Legal / DPDP Notice */}
            <View style={styles.legalSection}>
              <Text style={styles.legalText}>
                By creating an account, you agree to BharatPath&apos;s{' '}
                <Text accessibilityRole="link" onPress={() => router.push('/terms' as any)} style={styles.legalLink}>Terms of use</Text>
                {' '}and{' '}
                <Text accessibilityRole="link" onPress={() => router.push('/privacy-policy' as any)} style={styles.legalLink}>Privacy Policy</Text>
                . Your data is protected in accordance with the Digital Personal
                Data Protection (DPDP) Act.
              </Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionLabel}>{title}</Text>
      <View style={styles.rule} />
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
  introText: { flex: 1, gap: Spacing.xs },
  section: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.sm },
  sectionLabel: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, color: Colors.navy, letterSpacing: -0.3 },
  rule: { flex: 1, height: 1, backgroundColor: Colors.surface.border },
  codeWrapper: { paddingLeft: Spacing.sm, gap: Spacing.opt10 },
  codeIcon: { width: 34, height: 34, borderRadius: Radii.iconWell, backgroundColor: Colors.indigoSemantic.bg, alignItems: 'center', justifyContent: 'center' },
  codeInput: { fontFamily: 'GeneralSans-Medium', letterSpacing: 0.3, color: Colors.indigoSemantic.fg },
  root: {
    flex: 1,
    backgroundColor: Colors.offWhite,
  },
  safeArea: {
    flex: 1,
  },
  keyboardAvoid: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surface.hairline,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: Colors.navy,
  },
  navPlaceholder: {
    width: 40,
  },
  buttonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.lg,
  },
  headerSection: {
    gap: Spacing.xs,
  },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.4,
    color: Colors.navy,
  },
  subtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.text.primary,
    marginTop: 2,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.red.bg,
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.md,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: '#E8B6AB',
  },
  fieldError: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.red.fg,
    fontFamily: 'GeneralSans-Medium',
  },
  errorText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.red.fg,
  },
  form: {
    gap: Spacing.base,
  },
  resumeSection: {
    gap: Spacing.opt6,
  },
  resumeCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  removeResumeBtn: {
    width: 44,
    height: 52,
    borderRadius: Radii.input,
    borderWidth: 1.5,
    borderColor: Colors.surface.border,
    backgroundColor: Colors.surface.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderRadius: Radii.input,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.purple,
    padding: Spacing.opt14,
    backgroundColor: Colors.indigoSemantic.bg,
  },
  uploadIcon: { backgroundColor: Colors.surface.card, padding: Spacing.opt10, borderRadius: Radii.iconWell },
  uploadText: { flex: 1, gap: Spacing.xs },
  uploadTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, color: Colors.indigoSemantic.fg },
  inputGroup: {
    gap: Spacing.opt6,
  },
  inputLabel: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: Colors.navy,
  },
  workStatusRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  workStatusCard: {
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.opt6,
    minHeight: 52,
    borderRadius: Radii.input,
    borderWidth: 1.5,
    borderColor: Colors.surface.border,
    backgroundColor: Colors.surface.card,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.sm,
  },
  workStatusCardSelected: {
    borderColor: Colors.brandAccent,
    backgroundColor: '#F1EAF7',
  },
  workStatusText: {
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: Colors.navy,
  },
  workStatusTextSelected: {
    fontFamily: 'GeneralSans-Medium',
    color: Colors.brandAccent,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface.card,
    borderWidth: 1.5,
    borderColor: Colors.surface.border,
    borderRadius: Radii.input,
    paddingHorizontal: Spacing.base,
    minHeight: 52,
  },
  inputWrapperFocused: {
    borderColor: Colors.brandAccent,
  },
  textInput: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    color: Colors.navy,
    minHeight: 48,
    minWidth: 0,
  },
  eyeButton: {
    padding: Spacing.xs,
  },
  inputHint: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: Colors.text.muted,
    paddingHorizontal: 2,
  },
  primaryButton: {
    flexDirection: 'row',
    gap: Spacing.sm,
    backgroundColor: Colors.brandAccent,
    height: 54,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.brandAccent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryButtonDisabled: {
    backgroundColor: '#C5BFDF',
    shadowOpacity: 0,
    elevation: 0,
  },
  primaryButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: '#FFFFFF',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  switchText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    color: Colors.text.primary,
  },
  switchLink: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: Colors.brandAccent,
  },
  legalSection: {
    paddingTop: Spacing.base,
    borderTopWidth: 1,
    borderTopColor: Colors.surface.hairline,
  },
  legalLink: {
    color: Colors.brandAccent,
    textDecorationLine: 'underline',
  },
  legalText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 16,
    color: Colors.text.muted,
    textAlign: 'center',
  },
});
