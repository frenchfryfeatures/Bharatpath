import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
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
} from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import {
  InterviewOffer,
  checkoutInterviewSession,
  getInterviewOffer,
  interviewErrorMessage,
  resetInterviewDeviceScope,
  startInterviewSession,
} from '@/services/api/interview';
import { CheckoutResponse, formatMinor } from '@/services/api/subscription';
import { ApiError } from '@/services/api/client';
import { isSubscriptionRequiredError } from '@/services/api/courses';
import { PaymentSheet } from '@/screens/subscription/PaymentSheet';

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
  const scrollRef = useRef<ScrollView>(null);
  const ackTop = useRef(0);
  const insets = useSafeAreaInsets();

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await getInterviewOffer();
      setOffer(data);
    } catch (caught) {
      setMembershipNeeded(isSubscriptionRequiredError(caught));
      setError(interviewErrorMessage(caught, 'Could not load interview offer.'));
    } finally {
      setLoading(false);
    }
  }, []);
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

  const handlePurchase = async () => {
    if (!offer) return;
    if (!devicePassed) {
      router.push('/device-check');
      return;
    }
    if (offer.requires_acknowledgement && !acknowledgedNoScore) {
      setAckMissing(true);
      scrollRef.current?.scrollTo({ y: Math.max(0, ackTop.current - Spacing.base), animated: true });
      return;
    }

    setPurchasing(true);
    setError(null);
    try {
      const checkoutRes = await checkoutInterviewSession(
        offer.requires_acknowledgement ? acknowledgedNoScore : false
      );
      setCheckout(checkoutRes);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'interview_device_check_required') {
        router.push('/device-check');
      } else {
        setMembershipNeeded(isSubscriptionRequiredError(caught));
        setError(interviewErrorMessage(caught, 'Could not start purchase checkout.'));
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
    if (!offer) return;
    if (offer.open_session_id) {
      router.push({
        pathname: '/interview-session',
        params: { sessionId: offer.open_session_id },
      });
      return;
    }

    if (!devicePassed) {
      router.push('/device-check');
      return;
    }

    setStarting(true);
    setError(null);
    try {
      const session = await startInterviewSession();
      router.push({
        pathname: '/interview-session',
        params: { sessionId: session.id },
      });
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'interview_device_check_required') {
        router.push('/device-check');
      } else {
        setMembershipNeeded(isSubscriptionRequiredError(caught));
        setError(interviewErrorMessage(caught, 'Could not start the interview session.'));
      }
    } finally {
      setStarting(false);
    }
  };

  // Takes the place of a button that cannot work without a plan.
  const seePlans = error && membershipNeeded ? () => router.push('/subscription') : null;
  const hasPurchasedSessions = (offer?.sessions_available ?? 0) > 0;
  const hasOpenSession = Boolean(offer?.open_session_id);
  // BP-41: never a made-up price while the offer is unknown.
  const priceDisplay = offer?.price_minor != null ? formatMinor(offer.price_minor) : '—';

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
                <Text style={styles.openSessionTitle}>You have an unfinished session</Text>
                <Text style={styles.openSessionDesc}>
                  Your saved answers are intact. You can resume right where you left off.
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.resumeBtn, pressed && styles.btnPressed]}
                  onPress={() =>
                    router.push({
                      pathname: '/interview-session',
                      params: { sessionId: offer.open_session_id! },
                    })
                  }
                >
                  <Text style={styles.resumeBtnText}>Resume Session</Text>
                  <ArrowRight size={16} color="#FFFFFF" weight="bold" />
                </Pressable>
              </View>
            )}

            {/* Case 2: User Needs to Purchase First */}
            {!hasPurchasedSessions && !hasOpenSession && (
              <>
                {/* Hero Card */}
                <View style={styles.heroCard}>
                  <Text style={styles.heroTitle}>Practise Before It Counts</Text>
                  <Text style={styles.heroSubtitle}>
                    Answer 6 spoken questions written for your resume, and get feedback on every answer.
                  </Text>
                  {!offer.on_sale ? (
                    <Text style={styles.heroPrice}>New interview sessions are not available right now.</Text>
                  ) : offer.price_minor != null ? (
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
                {offer.on_sale && offer.requires_acknowledgement && (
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
            {hasPurchasedSessions && !hasOpenSession && (
              <>
                <View style={styles.sessionReadyCard}>
                  <View style={styles.readyBadgeRow}>
                    <View style={styles.readyBadge}>
                      <CheckCircle size={14} color="#166534" weight="fill" />
                      <Text style={styles.readyBadgeText}>
                        {offer.sessions_available} {offer.sessions_available === 1 ? 'SESSION' : 'SESSIONS'} AVAILABLE
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.readyTitle}>Your Practice Session is Ready</Text>
                  <Text style={styles.readySubtitle}>
                    You have a paid practice interview waiting. Check your microphone and sound before you begin.
                  </Text>

                  <View style={styles.readyDivider} />

                  <View style={styles.specsRow}>
                    <View style={styles.specItem}>
                      <Clock size={16} color="#5F4DB2" weight="bold" />
                      <Text style={styles.specText}>6 Questions (~15m)</Text>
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
      {offer?.on_sale && !hasPurchasedSessions && !hasOpenSession ? (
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
