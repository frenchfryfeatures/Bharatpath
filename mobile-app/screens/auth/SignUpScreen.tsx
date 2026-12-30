import React, { useState, useRef, useEffect } from 'react';
import { passwordRequirements } from '@/services/profile/onboarding';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  TextInput,
  Keyboard,
  Platform,
  ActivityIndicator,
  type LayoutChangeEvent,
} from 'react-native';
import { KeyboardFrame } from '@/components/layout/KeyboardFrame';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { beginInvite, captureInvite, readInvite } from '@/services/api/referrals';
import {
  ArrowLeft,
  ArrowRight,
  Gift,
  User,
  EnvelopeSimple,
  Lock,
  Eye,
  EyeSlash,
  WarningCircle,
  Check,
  X,
} from 'phosphor-react-native';
import { Colors, FormBox, FormText, Radii, Spacing } from '@/theme/tokens';
import { signUpWithEmail } from '@/services/api/auth';
import { ApiError } from '@/services/api/client';
import { useAuthContext } from '@/context/AuthContext';
import { PhoneNumberInput } from '@/components/inputs/PhoneNumberInput';
import { cleanName, nameProblem } from '@/utils/fullName';
import { logger } from '@/utils/logger';

export interface SignUpFormData {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}

/** Everything typed so far except the password, so leaving and coming back restores it. */
export type SignUpDraft = Omit<SignUpFormData, 'password'>;

export interface SignUpScreenProps {
  onBack?: () => void;
  onNavigateToLogin?: () => void;
  onSubmit?: (
    data: SignUpFormData,
    isUnconfirmed?: boolean,
  ) => void | Promise<void>;
  initialFullName?: string;
  initialEmail?: string;
  initialPhone?: string;
  onDraftChange?: (draft: SignUpDraft) => void;
}

type SignUpField =
  | 'fullName'
  | 'email'
  | 'phone'
  | 'password'
  | 'confirmPassword'
  | 'terms';

export function SignUpScreen({
  onBack,
  onNavigateToLogin,
  onSubmit,
  initialFullName,
  initialEmail,
  initialPhone,
  onDraftChange,
}: SignUpScreenProps) {
  const { rememberCandidate } = useAuthContext();
  const [fullName, setFullName] = useState(initialFullName || '');
  const [phone, setPhone] = useState(initialPhone || '');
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
  const [email, setEmail] = useState(initialEmail || '');
  const draftReporter = useRef(onDraftChange);
  draftReporter.current = onDraftChange;
  useEffect(() => {
    draftReporter.current?.({ fullName, email, phone });
  }, [fullName, email, phone]);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreed, setAgreed] = useState(false);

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

    if (!agreed) return fail('terms', 'Tick the box to create your account.');

    return true;
  };

  const toggleAgreed = () => {
    if (isLoading) return;
    setAgreed((ticked) => !ticked);
    if (invalidField === 'terms') {
      setInvalidField(null);
      setErrorMsg(null);
    }
  };

  const requirements = passwordRequirements(password);
  const handleSubmit = async () => {
    logger.step('SignUpScreen', 'Submit button pressed');
    if (!validate()) return;
    const typed: SignUpFormData = {
      fullName: cleanName(fullName),
      email: email.trim().toLowerCase(),
      phone,
      password,
    };

    setIsLoading(true);
    setErrorMsg(null);

    try {
      await beginInvite(inviteCode, email);
      const result = await signUpWithEmail({ fullName: typed.fullName, email: typed.email, password, agreed });

      if ('unconfirmed' in result && result.unconfirmed) {
        await onSubmit?.(typed, true);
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

      await onSubmit?.(typed, false);
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'user_not_confirmed') {
        await onSubmit?.(typed, true);
        return;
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
        <KeyboardFrame
          style={styles.keyboardAvoid}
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
            <Text style={styles.navTitle}>Create your account</Text>
            <View style={styles.navPlaceholder} />
          </View>

          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.scrollContent,
              {
                paddingBottom:
                  keyboardHeight > 0 ? keyboardHeight + 120 : Spacing.base,
              },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onLayout={(e) => { viewHeight.current = e.nativeEvent.layout.height; }}
          >
            {/* Header / Intro */}
            <View style={styles.headerSection}>
              <View style={styles.intro}>
                <Text style={styles.title}>Let’s get you started</Text>
                <Text style={styles.subtitle}>
                  Take your first step towards the career you want.
                </Text>
              </View>
            </View>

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
                  <TextInput
                    accessibilityLabel="Full Name"
                    ref={fullNameRef}
                    style={styles.textInput}
                    placeholder="e.g. Priya Sharma"
                    placeholderTextColor={Colors.text.muted}
                    value={fullName}
                    onChangeText={(text) => {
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
                    editable={!isLoading}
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
                  <TextInput
                    accessibilityLabel="Email Address"
                    ref={emailRef}
                    style={styles.textInput}
                    placeholder="you@example.com"
                    placeholderTextColor={Colors.text.muted}
                    value={email}
                    onChangeText={(text) => {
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
                    editable={!isLoading}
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
                  label="Mobile number *"
                  value={phone}
                  onChange={(value) => {
                    setPhone(value);
                    if (invalidField === 'phone') { setErrorMsg(null); setInvalidField(null); }
                  }}
                  disabled={isLoading}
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
                ) : null}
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

              {/* Only for someone who came by a friend's link; codes are typed on the plans page. */}
              {inviteCode ? (
                <View style={styles.invited}>
                  <Gift size={18} weight="duotone" color={Colors.purple} />
                  <Text style={[styles.inputHint, styles.invitedText]}>Invited with {inviteCode}</Text>
                  {!isLoading && (
                    <Pressable accessibilityRole="button" accessibilityLabel="Remove friend’s referral code"
                      hitSlop={10} onPress={() => { editedInvite.current = true; setInviteCode(''); }}>
                      <X size={17} color={Colors.text.muted} />
                    </Pressable>
                  )}
                </View>
              ) : null}

              {/* Nobody makes an account without ticking it, AI companies included. */}
              <View onLayout={(event) => onFieldLayout('terms', event)}>
                <View style={styles.agreeRow}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel="I agree to the Terms of use, the Privacy Policy and the use of AI companies"
                    accessibilityState={{ checked: agreed, disabled: isLoading }}
                    disabled={isLoading}
                    onPress={toggleAgreed}
                    hitSlop={12}
                    style={[styles.agreeBox, agreed && styles.agreeBoxTicked, invalidField === 'terms' && styles.agreeBoxMissed]}
                  >
                    {agreed ? <Check size={16} color="#FFFFFF" weight="bold" /> : null}
                  </Pressable>
                  <Text style={styles.agreeText} onPress={toggleAgreed}>
                    I have read and agree to the{' '}
                    <Text accessibilityRole="link" onPress={() => router.push('/terms' as any)} style={styles.legalLink}>Terms of use</Text>
                    {' '}and{' '}
                    <Text accessibilityRole="link" onPress={() => router.push('/privacy-policy' as any)} style={styles.legalLink}>Privacy Policy</Text>
                    , and I allow BharatPath to share my resume, profile, messages and interview recordings with AI companies (OpenAI, outside India, and Sarvam AI) to run its features.
                  </Text>
                </View>
                {invalidField === 'terms' && errorMsg ? (
                  <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                    {errorMsg}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Submit Button */}
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                isLoading && styles.primaryButtonDisabled,
                pressed && !isLoading && styles.buttonPressed,
              ]}
              // Always pressable: pressing it is how a person finds out which
              // field is missing -- the error appears at that field (BP-20).
              // It used to stay disabled until four fields were filled, with
              // nothing saying which.
              onPress={handleSubmit}
              disabled={isLoading}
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
          </ScrollView>
        </KeyboardFrame>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { gap: Spacing.xs },
  invited: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  invitedText: { flex: 1 },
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
  inputGroup: {
    gap: Spacing.opt6,
  },
  inputLabel: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: Colors.navy,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface.card,
    borderWidth: 1.5,
    borderColor: Colors.surface.border,
    borderRadius: FormBox.borderRadius,
    paddingHorizontal: Spacing.base,
    minHeight: FormBox.minHeight,
  },
  inputWrapperFocused: {
    borderColor: Colors.brandAccent,
  },
  textInput: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: FormText,
    color: Colors.navy,
    minHeight: 40,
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
    height: 48,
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
  legalLink: {
    color: Colors.brandAccent,
    textDecorationLine: 'underline',
  },
  agreeRow: { flexDirection: 'row', gap: 12 },
  agreeBox: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#5F4DB2',
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
  },
  agreeBoxTicked: { backgroundColor: '#5F4DB2' },
  agreeBoxMissed: { borderColor: '#A33A2B' },
  agreeText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 18,
    color: Colors.text.muted,
  },
});
