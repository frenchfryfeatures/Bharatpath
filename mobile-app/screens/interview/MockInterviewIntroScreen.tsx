import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { AGREEMENT_WORDS, allowInterviewEntry } from '@/utils/interviewPrivacy';
import {
  ArrowLeft,
  CheckCircle,
  Clock,
  Microphone,
  ShieldCheck,
  WarningCircle,
  ArrowRight,
  ChartBar,
  Check,
  Lightning,
  VideoCamera,
} from 'phosphor-react-native';
import { PrivacyStep } from '@/components/interview/PrivacyStep';
import { AppAlert } from '@/components/feedback/AppAlert';
import { LanguagePicker } from '@/components/interview/LanguagePicker';
import { ModePicker } from '@/components/interview/ModePicker';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import {
  InterviewMode,
  InterviewOffer,
  agreeToInterview,
  checkoutInterviewSession,
  completeInterviewSession,
  finishInterviewEarly,
  getInterviewOffer,
  interviewErrorMessage,
  resetInterviewDeviceScope,
  startInterviewSession,
} from '@/services/api/interview';
import { CheckoutResponse, formatMinor } from '@/services/api/subscription';
import { ApiError } from '@/services/api/client';
import { isSubscriptionRequiredError } from '@/services/api/courses';
import { PaymentSheet } from '@/screens/subscription/PaymentSheet';
import type { InterviewLanguage } from '@/utils/interviewLanguages';

interface Props {
  onBack?: () => void;
}

export function MockInterviewIntroScreen({ onBack }: Props) {
  const router = useRouter();
  const [offer, setOffer] = useState<InterviewOffer | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [membershipNeeded, setMembershipNeeded] = useState(false);

  // Payment checkout state
  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null);
  const [acknowledgedNoScore, setAcknowledgedNoScore] = useState(false);
  // Set by a press on the payment button with the box still empty.
  const [ackMissing, setAckMissing] = useState(false);
  const [picked, setPicked] = useState<InterviewMode | null>(null);
  const [pickedLanguage, setPickedLanguage] = useState<InterviewLanguage | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [agreeing, setAgreeing] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const ackTop = useRef(0);
  const insets = useSafeAreaInsets();

  /** Says what went wrong, and whether only a plan can put it right. */
  const say = useCallback((caught: unknown, fallback: string) => {
    setMembershipNeeded(isSubscriptionRequiredError(caught));
    setError(interviewErrorMessage(caught, fallback));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await getInterviewOffer();
      if (data.open_session_id) {
        setPicked(null);
        setAccepted(false);
      }
      setOffer(data);
    } catch (caught) {
      say(caught, 'Could not load interview offer.');
    } finally {
      setLoading(false);
    }
  }, [say]);
  // Pull-to-refresh, and a quiet refetch on every return (2026-11-23).
  const { refreshing: pulling, onRefresh: pullToRefresh } = useScreenRefresh(load, { focusGapMs: 0 });

  useEffect(() => {
    load();
  }, [load]);

  const goBack = () => {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace('/home');
  };

  const devicePassed = Boolean(offer?.device_check_passed && offer.device_check_valid_until
    && Date.parse(offer.device_check_valid_until) > Date.now());

  const videoOffered = Boolean(offer?.video) && Platform.OS !== 'web';
  const videoPaidFor = offer?.video_sessions_available ?? 0;
  const audioPaidFor = offer?.sessions_available ?? 0;
  // Paid for with the camera, and video is off for now: it is worth an audio one.
  const videoAsAudio = !offer?.video && audioPaidFor === 0 && videoPaidFor > 0;
  const audioOffered = Boolean(offer?.on_sale || audioPaidFor > 0 || videoAsAudio);
  // A refreshed offer must never silently switch a student's choice.
  const mode = (picked === 'VIDEO' ? videoOffered : audioOffered) ? picked : null;
  const language = pickedLanguage ?? offer?.language;
  const sessionsReady = videoAsAudio ? videoPaidFor : audioPaidFor;
  const priceMinor = offer?.price_minor;
  const priceText = (minor: number | null | undefined, paid: number) =>
    paid > 0 ? 'Paid for' : minor != null ? formatMinor(minor) : '—';

  // A box ticked once is not shown again: the server says which were.
  const privacyAgreed = (format: InterviewMode) => Boolean(offer?.agreements?.[`${format}_PRIVACY`]);
  const scoreTold = Boolean(offer?.agreements?.SCORE_NOTICE);
  const openFormat: InterviewMode = offer?.open_session_mode === 'AUDIO' ? 'AUDIO' : 'VIDEO';

  const agreePrivacy = async (format: InterviewMode, goOn: () => void) => {
    setAgreeing(true);
    setError(null);
    try {
      await agreeToInterview(`${format}_PRIVACY`, AGREEMENT_WORDS[`${format}_PRIVACY`]);
      goOn();
    } catch (caught) {
      say(caught, 'Could not go on. Check your connection and try again.');
    } finally {
      setAgreeing(false);
    }
  };

  // The room comes straight after privacy; the device check and payment follow it there.
  const openVideoSetup = () => {
    allowInterviewEntry('video');
    router.push('/video-setup');
    // Coming back leads to the choice, not to privacy again.
    setPicked(null);
  };

  const resume = () => {
    const sessionId = offer?.open_session_id;
    if (!sessionId) return;
    setResuming(false);
    allowInterviewEntry(sessionId);
    router.push({ pathname: '/interview-session', params: { sessionId } });
  };

  const handlePurchase = async () => {
    if (!offer || !mode || !accepted) return;
    if (!devicePassed) {
      router.push('/device-check');
      return;
    }
    if (offer.requires_acknowledgement && !scoreTold && !acknowledgedNoScore) {
      setAckMissing(true);
      scrollRef.current?.scrollTo({ y: Math.max(0, ackTop.current - Spacing.base), animated: true });
      return;
    }

    setPurchasing(true);
    setError(null);
    try {
      if (offer.requires_acknowledgement && !scoreTold) {
        await agreeToInterview('SCORE_NOTICE', AGREEMENT_WORDS.SCORE_NOTICE);
      }
      setCheckout(await checkoutInterviewSession(offer.requires_acknowledgement));
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'interview_device_check_required') {
        router.push('/device-check');
      } else {
        say(caught, 'Could not start purchase checkout.');
      }
    } finally {
      setPurchasing(false);
    }
  };

  // Paid or not: the bank may have answered in the seconds before they closed it.
  const closePayment = () => {
    setCheckout(null);
    void load();
  };

  const handleStartSession = async () => {
    if (!offer || !mode || !accepted) return;
    if (!devicePassed) {
      router.push('/device-check');
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const session = await startInterviewSession(
        videoAsAudio || language
          ? { mode: 'AUDIO', ...(videoAsAudio && { useVideoPurchase: true }), ...(language && { language }) }
          : undefined
      );
      allowInterviewEntry(session.id);
      router.push({
        pathname: '/interview-session',
        params: { sessionId: session.id },
      });
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'interview_device_check_required') {
        router.push('/device-check');
      } else {
        say(caught, 'Could not start the interview session.');
      }
    } finally {
      setStarting(false);
    }
  };

  // Takes the place of a button that cannot work without a plan.
  const seePlans = error && membershipNeeded ? () => router.push('/subscription') : null;
  const hasPurchasedSessions = sessionsReady > 0;
  const hasOpenSession = Boolean(offer?.open_session_id);
  // Nothing to buy, and nothing already paid for.
  const offSale = !hasOpenSession && !audioOffered && !offer?.video;
  const paidRows = [
    { format: 'AUDIO', count: audioPaidFor, title: 'Audio interview', Icon: Microphone },
    { format: 'VIDEO', count: videoPaidFor, title: 'Video interview', Icon: VideoCamera },
  ] as const;

  const chooseMode = (next: InterviewMode) => {
    if (hasOpenSession || next === mode || starting || purchasing) return;
    if (next === 'VIDEO' ? !videoOffered : !audioOffered) return;
    setError(null);
    if (next === 'VIDEO' && privacyAgreed('VIDEO')) return openVideoSetup();
    setPicked(next);
    setAccepted(privacyAgreed(next));
    setAcknowledgedNoScore(false);
    setAckMissing(false);
  };

  const saved = offer?.answers_saved;
  const total = offer?.questions_total;
  const finishExisting = async () => {
    const sessionId = offer?.open_session_id;
    if (!sessionId || saved == null || !total || starting) return;
    setStarting(true);
    try {
      if (saved === total) {
        await completeInterviewSession(sessionId);
        router.replace({ pathname: '/interview-report', params: { sessionId } });
      } else {
        await finishInterviewEarly(sessionId, saved);
        setPicked(null);
        setAccepted(false);
        setResuming(false);
        await load();
      }
    } catch (cause) {
      await load();
      say(cause, 'Could not finish the interview. Check your progress and try again.');
    } finally {
      setStarting(false);
    }
  };
  const confirmFinish = () => {
    if (saved === total) return void finishExisting();
    AppAlert.alert('Finish this interview early?',
      `${saved} of ${total} answers saved. This ends your paid attempt. You cannot continue later and will receive no report or score credit.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Finish interview', style: 'destructive', onPress: () => void finishExisting() }]);
  };
  // BP-41: never a made-up price while the offer is unknown.
  const priceDisplay = priceMinor != null ? formatMinor(priceMinor) : '—';

  if (offer?.open_session_id && resuming) {
    return <PrivacyStep key={offer.open_session_id} video={openFormat === 'VIDEO'} busy={agreeing} error={error}
      onBack={() => { setResuming(false); setError(null); }}
      onContinue={() => agreePrivacy(openFormat, resume)} />;
  }
  if (!hasOpenSession && mode && (mode === 'VIDEO' || !accepted)) {
    return <PrivacyStep key={mode} video={mode === 'VIDEO'} busy={agreeing} error={error}
      onBack={() => { setPicked(null); setError(null); }}
      onContinue={() => agreePrivacy(mode, mode === 'VIDEO' ? openVideoSetup : () => setAccepted(true))} />;
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Top Header */}
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.backBtn} onPress={goBack}>
          <ArrowLeft size={18} color="#0A1931" weight="bold" />
        </Pressable>
        <Text style={styles.headerTitle}>Mock Interview</Text>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={pullToRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {loading && !offer ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color="#5F4DB2" />
            <Text style={styles.loadingText}>Checking your interview access…</Text>
          </View>
        ) : error && !offer ? (
          <View style={styles.errorCard}>
            <WarningCircle size={28} color="#993A22" weight="fill" />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              style={styles.retryBtn}
              onPress={seePlans ?? load}
              accessibilityRole="button"
            >
              <Text style={styles.retryBtnText}>{seePlans ? 'See membership plans' : 'Try Again'}</Text>
            </Pressable>
          </View>
        ) : offer ? (
          <>
            {/* Case 1: Unfinished Session in progress */}
            {hasOpenSession && (
              <View style={styles.openSessionCard}>
                <View style={styles.openSessionHeader}>
                  <View style={styles.pulseDot} />
                  <Text style={styles.openSessionPill}>IN PROGRESS</Text>
                </View>
                <Text style={styles.openSessionTitle}>
                  {offer.open_session_mode === 'VIDEO' ? 'Video interview' : offer.open_session_mode === 'AUDIO' ? 'Audio interview' : 'Mock interview'}
                </Text>
                <View style={styles.paidStatus}>
                  <CheckCircle size={15} color={Colors.green.fg} weight="fill" />
                  <Text style={styles.paidLabel}>Payment confirmed</Text>
                </View>
                <Text style={styles.openSessionDesc}>
                  {saved != null && total ? `${saved} of ${total} questions answered and saved` : 'Continue your saved session.'}
                </Text>
                {error ? <Text style={styles.actionError}>{error}</Text> : null}
                <Pressable style={styles.resumeBtn} disabled={starting} onPress={seePlans ?? (() => (privacyAgreed(openFormat) ? resume() : setResuming(true)))}>
                  <Text style={styles.resumeBtnText}>{seePlans ? 'See membership plans' : 'Continue interview'}</Text>
                  <ArrowRight size={16} color="#FFFFFF" weight="bold" />
                </Pressable>
                {saved != null && total ? (
                  <Pressable style={styles.retestBtn} disabled={starting} onPress={confirmFinish}>
                    <Text style={styles.retestBtnText}>{starting ? 'Finishing…' : 'Finish interview'}</Text>
                  </Pressable>
                ) : null}
              </View>
            )}

            {paidRows.map(({ format, count, title, Icon }) => {
              if (!count) return null;
              const fallback = format === 'VIDEO' && videoAsAudio;
              const target = fallback ? 'AUDIO' : format;
              const status = hasOpenSession ? 'Available after your current interview'
                : target === 'VIDEO' && !videoOffered ? 'Currently unavailable'
                : mode === target ? 'Setting up' : null;
              const action = fallback ? 'Use for audio' : format === 'VIDEO' ? 'Set up video' : 'Set up audio';
              return (
                <View key={format} style={styles.paidRow}>
                  <View style={styles.paidIcon}>
                    <Icon size={20} color={Colors.green.fg} weight="duotone" />
                  </View>
                  <View style={styles.paidBody}>
                    <Text style={styles.openSessionTitle}>{title}</Text>
                    <View style={styles.paidStatus}>
                      <CheckCircle size={15} color={Colors.green.fg} weight="fill" />
                      <Text style={styles.paidLabel}>Payment confirmed</Text>
                    </View>
                    <Text style={styles.openSessionDesc}>
                      {count === 1 ? '1 session' : `${count} sessions`} · Not started
                      {fallback && ' · Video is unavailable. You can use this purchase for audio.'}
                    </Text>
                    {status ? <Text style={styles.openSessionDesc}>{status}</Text> : (
                      <Pressable accessibilityRole="button" disabled={starting || purchasing}
                        onPress={() => chooseMode(target)} style={styles.paidAction}>
                        <Text style={styles.paidActionText}>{action}</Text>
                        <ArrowRight size={16} color={Colors.brandAccent} weight="bold" />
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })}

            {offSale ? (
              <Text style={styles.openSessionDesc}>New interview sessions are not available right now.</Text>
            ) : !hasOpenSession && (
              <ModePicker
                choices={[
                  { mode: 'AUDIO', price: videoAsAudio ? 'Use video credit' : priceText(offer.price_minor, audioPaidFor),
                    disabled: !audioOffered },
                  { mode: 'VIDEO', price: priceText(offer.video?.price_minor, videoPaidFor),
                    disabled: !videoOffered },
                ]}
                value={mode}
                busy={starting || purchasing}
                onChange={chooseMode}
              />
            )}
            {!hasOpenSession && offer.video && Platform.OS === 'web' && (
              <Text style={styles.systemCheckHint}>For video, open the mobile app or the student web portal.</Text>
            )}

            {mode && accepted && !hasOpenSession && language ? (
              <LanguagePicker value={language} busy={starting || purchasing} onChange={setPickedLanguage} />
            ) : null}

            {/* Case 2: User Needs to Purchase First */}
            {mode && accepted && !hasPurchasedSessions && !hasOpenSession && (
              <>
                {/* Hero Card */}
                <View style={styles.heroCard}>
                  <Text style={styles.heroTitle}>Practise Before It Counts</Text>
                  <Text style={styles.heroSubtitle}>
                    Answer 6 spoken questions written for your resume, and get feedback on every answer.
                  </Text>
                  {priceMinor != null ? (
                    <Text style={styles.heroPrice}>{priceDisplay} per practice session</Text>
                  ) : null}
                </View>

                {/* What's Included Grid */}
                <View style={styles.featuresSection}>
                  <Text style={styles.sectionHeading}>WHAT YOU WILL GET</Text>

                  <View style={styles.featureItem}>
                    <View style={styles.featureIconContainer}>
                      <Microphone size={20} color="#5F4DB2" weight="duotone" />
                    </View>
                    <View style={styles.featureContent}>
                      <Text style={styles.featureTitle}>Role-Specific Audio Questions</Text>
                      <Text style={styles.featureDesc}>
                        Questions about your own work, each one following your last answer.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.featureItem}>
                    <View style={styles.featureIconContainer}>
                      <Lightning size={20} color="#5F4DB2" weight="duotone" />
                    </View>
                    <View style={styles.featureContent}>
                      <Text style={styles.featureTitle}>Speak Naturally, Hinglish Included</Text>
                      <Text style={styles.featureDesc}>
                        Feedback looks at what you say, never at your accent, speed or vocabulary.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.featureItem}>
                    <View style={styles.featureIconContainer}>
                      <ChartBar size={20} color="#5F4DB2" weight="duotone" />
                    </View>
                    <View style={styles.featureContent}>
                      <Text style={styles.featureTitle}>5-Dimension Performance Report</Text>
                      <Text style={styles.featureDesc}>
                        Strengths, focus areas, and actionable model answers.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.featureItem}>
                    <View style={styles.featureIconContainer}>
                      <ShieldCheck size={20} color="#5F4DB2" weight="duotone" />
                    </View>
                    <View style={styles.featureContent}>
                      <Text style={styles.featureTitle}>A Safe Place to Practise</Text>
                      <Text style={styles.featureDesc}>
                        {offer.will_increase_score
                          ? 'Finishing a session can raise your Bharatpath Score.'
                          : 'Your Bharatpath Score does not change, so mistakes here cost nothing.'}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Score Cap Acknowledgement (if needed) */}
                {offer.requires_acknowledgement && scoreTold && (
                  <Text style={styles.systemCheckHint}>This session won’t change your Bharatpath Score.</Text>
                )}
                {offer.requires_acknowledgement && !scoreTold && (
                  <Pressable
                    style={[styles.ackCard, ackMissing && styles.ackCardError]}
                    onPress={() => {
                      setAcknowledgedNoScore((checked) => !checked);
                      setAckMissing(false);
                    }}
                    onLayout={(event) => {
                      ackTop.current = event.nativeEvent.layout.y;
                    }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: acknowledgedNoScore }}
                  >
                    <View style={styles.ackRow}>
                      <View
                        style={[
                          styles.checkbox,
                          ackMissing && styles.checkboxError,
                          acknowledgedNoScore && styles.checkboxChecked,
                        ]}
                      >
                        {acknowledgedNoScore ? <Check size={14} color="#FFFFFF" weight="bold" /> : null}
                      </View>
                      <View style={styles.ackTextCol}>
                        <Text style={styles.ackDesc}>I understand this session won’t change my Bharatpath Score.</Text>
                        {ackMissing ? (
                          <Text style={styles.ackError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                            Tick this box to proceed.
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  </Pressable>
                )}

              </>
            )}

            {/* Case 3: User ALREADY has a purchased session ready */}
            {mode && accepted && hasPurchasedSessions && !hasOpenSession && (
              <>
                <View style={styles.sessionReadyCard}>
                  <View style={styles.readyBadgeRow}>
                    <View style={styles.readyBadge}>
                      <CheckCircle size={14} color="#166534" weight="fill" />
                      <Text style={styles.readyBadgeText}>
                        {sessionsReady} {sessionsReady === 1 ? 'SESSION' : 'SESSIONS'} AVAILABLE
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.readyTitle}>Your Practice Session is Ready</Text>
                  <Text style={styles.readySubtitle}>
                    {videoAsAudio
                      ? 'Starting this audio interview will use one paid video session.'
                      : 'You have a paid practice interview waiting. Check your microphone and sound before you begin.'}
                  </Text>

                  <View style={styles.readyDivider} />

                  <View style={styles.specsRow}>
                    <View style={styles.specItem}>
                      <Clock size={16} color="#5F4DB2" weight="bold" />
                      <Text style={styles.specText}>6 Questions (~20m)</Text>
                    </View>
                    <View style={styles.specDot} />
                    <View style={styles.specItem}>
                      <Microphone size={16} color="#5F4DB2" weight="bold" />
                      <Text style={styles.specText}>Audio Only</Text>
                    </View>
                  </View>

                  <Pressable
                    style={({ pressed }) => [
                      styles.startBtn,
                      pressed && styles.btnPressed,
                      starting && styles.btnDisabled,
                    ]}
                    onPress={seePlans ?? handleStartSession}
                    disabled={starting}
                  >
                    {starting ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <>
                        <Text style={styles.startBtnText}>
                          {seePlans ? 'See membership plans' : devicePassed ? 'Start Interview' : 'Check device before starting'}
                        </Text>
                        <ArrowRight size={16} color="#FFFFFF" weight="bold" />
                      </>
                    )}
                  </Pressable>

                  {!devicePassed && (
                    <Text style={styles.systemCheckHint}>
                      Complete the device check before starting the interview.
                    </Text>
                  )}

                  {error ? (
                    <Text style={styles.actionError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                      {error}
                    </Text>
                  ) : null}
                </View>

                {devicePassed && (
                  <Pressable
                    style={({ pressed }) => [styles.retestBtn, pressed && styles.btnPressed]}
                    onPress={() => {
                      resetInterviewDeviceScope();
                      setOffer({ ...offer, device_check_passed: false, device_check_valid_until: null });
                      router.push('/device-check');
                    }}
                  >
                    <ShieldCheck size={16} color="#5F4DB2" weight="bold" />
                    <Text style={styles.retestBtnText}>Re-test Microphone & System</Text>
                  </Pressable>
                )}
              </>
            )}
          </>
        ) : null}
      </ScrollView>

      {/* The payment button stays put under the page. */}
      {offer && mode && accepted && !hasPurchasedSessions && !hasOpenSession ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
          {error ? (
            <Text style={styles.actionError} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <Pressable
            style={({ pressed }) => [
              styles.purchaseBtn,
              pressed && styles.btnPressed,
              purchasing && styles.btnDisabled,
            ]}
            onPress={seePlans ?? handlePurchase}
            disabled={purchasing}
          >
            {purchasing ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text style={styles.purchaseBtnText}>
                  {seePlans ? 'See membership plans' : devicePassed ? 'Proceed' : 'Check device to proceed'}
                </Text>
                <ArrowRight size={16} color="#FFFFFF" weight="bold" />
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* Payment Sheet Modal */}
      {checkout && (
        <PaymentSheet
          checkout={checkout}
          planLabel="Single practice session"
          kind="interview"
          onPaid={closePayment}
          onClose={closePayment}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFFCF7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.base,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EBE5D8',
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: '#0A1931',
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: Spacing.base,
    paddingBottom: 24,
    gap: 16,
  },
  footer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EBE5D8',
    paddingHorizontal: Spacing.base,
    paddingTop: Spacing.md,
    gap: Spacing.sm,
  },
  actionError: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: '#993A22',
    textAlign: 'center',
  },
  centerContainer: {
    paddingVertical: 80,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: '#64748B',
  },
  errorCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    borderRadius: Radii.card,
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  errorText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: '#993A22',
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: '#0A1931',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    marginTop: 4,
  },
  retryBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  paidRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14,
    backgroundColor: '#F5FBF7', borderColor: '#C5DFCF', borderWidth: 1, borderRadius: Radii.card,
  },
  paidIcon: {
    width: 38, height: 38, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.green.bg, borderRadius: 12,
  },
  paidBody: { flex: 1, gap: 4 },
  paidStatus: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  paidLabel: { flexShrink: 1, color: Colors.green.fg, fontFamily: 'GeneralSans-Semibold', fontSize: 13 },
  paidAction: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, marginBottom: -8 },
  paidActionText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: Colors.brandAccent },
  // In-Progress Session Banner
  openSessionCard: {
    backgroundColor: '#F8F6FF',
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: '#5F4DB2',
    padding: 18,
    gap: 8,
  },
  openSessionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  openSessionPill: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    color: '#5F4DB2',
    letterSpacing: 1,
  },
  openSessionTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: '#0A1931',
  },
  openSessionDesc: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    color: '#64748B',
    lineHeight: 18,
  },
  resumeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#5F4DB2',
    paddingVertical: 12,
    borderRadius: Radii.pill,
    marginTop: 6,
  },
  resumeBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 14,
    color: '#FFFFFF',
  },
  // Hero Card
  heroCard: {
    backgroundColor: '#0A1931',
    borderRadius: Radii.card,
    padding: 20,
    gap: 10,
  },
  heroTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 22,
    lineHeight: 28,
    color: '#FFFFFF',
  },
  heroSubtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 19,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  heroPrice: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 19,
    color: '#FFFFFF',
  },
  // Features Section
  featuresSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    padding: 18,
    gap: 14,
  },
  sectionHeading: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 11,
    letterSpacing: 1.2,
    color: '#64748B',
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  featureIconContainer: {
    width: 38,
    height: 38,
    borderRadius: Radii.iconWellLg,
    backgroundColor: '#F4F0FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  featureContent: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: '#0A1931',
  },
  featureDesc: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#64748B',
  },
  // Acknowledgement Card
  ackCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: Radii.card,
    padding: 16,
  },
  ackCardError: {
    borderColor: '#B42318',
    borderWidth: 1.5,
  },
  ackRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#9AA2AF',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxError: {
    borderColor: '#B42318',
  },
  checkboxChecked: {
    borderColor: '#5F4DB2',
    backgroundColor: '#5F4DB2',
  },
  ackError: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    lineHeight: 16,
    color: '#B42318',
    marginTop: 4,
  },
  ackTextCol: {
    flex: 1,
    gap: 3,
  },
  ackDesc: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 19,
    color: '#78350F',
  },
  // Proceed button
  purchaseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5F4DB2',
    paddingVertical: 15,
    borderRadius: Radii.pill,
  },
  purchaseBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 15,
    color: '#FFFFFF',
  },
  // Session Ready Card
  sessionReadyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    padding: 20,
    gap: 12,
  },
  readyBadgeRow: {
    flexDirection: 'row',
  },
  readyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radii.pill,
  },
  readyBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    color: '#166534',
    letterSpacing: 0.5,
  },
  readyTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 20,
    color: '#0A1931',
  },
  readySubtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#64748B',
  },
  readyDivider: {
    height: 1,
    backgroundColor: '#F1EBE1',
    marginVertical: 4,
  },
  specsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  specItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  specText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    color: '#334155',
  },
  specDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#94A3B8',
  },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5F4DB2',
    paddingVertical: 15,
    borderRadius: Radii.pill,
    marginTop: 6,
  },
  startBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 15,
    color: '#FFFFFF',
  },
  systemCheckHint: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
  },
  retestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2DDEB',
    paddingVertical: 12,
    borderRadius: Radii.pill,
  },
  retestBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    color: '#5F4DB2',
  },
  btnPressed: {
    opacity: 0.85,
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
