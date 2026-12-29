/**
 * BharatPath - Membership after the four profile steps
 *
 * Everything the candidate does next is behind a live subscription: the score
 * itself, job matches and applying, the skill check, mock interviews and
 * courses all answer 402 `subscription_required` without one. So the choice is
 * made here, after the profile is saved, and `has_access` is the only thing this
 * screen trusts - plans, prices and periods all come from the API.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { KeyboardFrame } from '@/components/layout/KeyboardFrame';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from 'expo-router';
import {
  ArrowRight,
  Briefcase,
  CheckCircle,
  GraduationCap,
  Microphone,
  Sparkle,
  Tag,
  WarningCircle,
} from 'phosphor-react-native';
import { ApiError } from '@/services/api/client';
import {
  CheckoutResponse,
  DiscountPreviewResponse,
  PlanResponse,
  SubscriptionResponse,
  billingErrorMessage,
  checkoutSubscription,
  formatMinor,
  formatPeriodEnd,
  getCandidateSubscription,
  isCompleteWithoutPayment,
  listCandidatePlans,
  perMonthMinor,
  periodLabel,
  previewDiscount,
} from '@/services/api/subscription';
import { planStatus } from '@/services/profile/planStatus';
import { Radii } from '@/theme/tokens';
import { PaymentSheet } from './PaymentSheet';
import { CodeRow, PlanCodes } from './PlanCodes';
import { SignUpLinks } from './SignUpLinks';
import { APPLY_CODE_FIRST, codeNotApplied } from '@/utils/discountCode';
import { logger } from '@/utils/logger';

const INCLUDED = [
  { icon: Sparkle, label: 'Your Bharatpath Score', detail: 'Read as soon as your resume is confirmed' },
  { icon: Briefcase, label: 'Jobs and applying', detail: 'Roles you qualify for, and one board' },
  { icon: Microphone, label: 'Mock interviews', detail: 'Spoken practice, bought per session' },
  { icon: GraduationCap, label: 'Courses', detail: 'Short video courses, bought one at a time' },
];

export interface SubscribeScreenProps {
  candidateName?: string;
  onSubscribed: () => void;
  onBack?: () => void;
  /** Inside sign-up: access opens Home by itself, and the page has the links Home would. */
  signUp?: boolean;
  /** A developer's way past payment. Never shown in a build people install. */
  onSkip?: () => void;
}

export function SubscribeScreen({
  candidateName,
  onSubscribed,
  onBack,
  signUp = false,
  onSkip,
}: SubscribeScreenProps) {
  const skipPayment = __DEV__ ? onSkip : undefined;
  const [plans, setPlans] = useState<PlanResponse[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionResponse | null>(null);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [discountInput, setDiscountInput] = useState('');
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [preview, setPreview] = useState<DiscountPreviewResponse | null>(null);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const codesHeld = useRef(() => false);
  /** The newest check of a code: an older answer is about another plan. */
  const lastPreview = useRef(0);
  /** The code being checked: another plan is priced with it too. */
  const checking = useRef<string | null>(null);

  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [paymentsUnavailable, setPaymentsUnavailable] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    logger.step('SubscribeScreen', 'Loading candidate plans & subscription status');
    try {
      const [planList, current] = await Promise.all([
        listCandidatePlans(),
        getCandidateSubscription(),
      ]);
      const sorted = [...planList].sort((a, b) => a.months - b.months);
      setPlans(sorted);
      setSubscription(current);
      setSelectedCode((existing) => sorted.some((plan) => plan.code === existing) ? existing : sorted[0]?.code || null);
      logger.info('SubscribeScreen', 'Loaded plans & subscription', {
        plansCount: sorted.length,
        subscriptionState: current.state,
        hasAccess: current.has_access,
      });
    } catch (error) {
      logger.error('SubscribeScreen', 'Failed to load membership plans', error);
      setLoadError(billingErrorMessage(error, 'Could not load the membership plans.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // A college may have given them a seat, or they paid on another device, while
  // this page was behind another. The prices are not loaded again for it.
  const refresh = useCallback(() => {
    getCandidateSubscription().then(setSubscription, () => undefined);
  }, []);
  const shown = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!shown.current) { shown.current = true; return; }
    refresh();
  }, [refresh]));

  const goOn = useRef(onSubscribed);
  goOn.current = onSubscribed;
  const opens = signUp && Boolean(subscription?.has_access);
  useEffect(() => { if (opens) goOn.current(); }, [opens]);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.code === selectedCode) || null,
    [plans, selectedCode]
  );

  const bestValueCode = useMemo(() => {
    if (plans.length < 2) return null;
    return plans.reduce((best, plan) =>
      perMonthMinor(plan) < perMonthMinor(best) ? plan : best
    ).code;
  }, [plans]);

  const runPreview = useCallback(
    async (planCode: string, code: string) => {
      const request = ++lastPreview.current;
      checking.current = code;
      setIsPreviewing(true);
      setDiscountError(null);
      try {
        const result = await previewDiscount(planCode, code);
        if (request !== lastPreview.current) return;
        setPreview(result);
        setAppliedCode(code);
        setCheckoutError(null); // It was about the price before the code.
      } catch (error) {
        if (request !== lastPreview.current) return;
        setPreview(null);
        setAppliedCode(null);
        setDiscountError(billingErrorMessage(error, 'That code could not be applied.'));
      } finally {
        if (request === lastPreview.current) {
          checking.current = null;
          setIsPreviewing(false);
        }
      }
    },
    []
  );

  const payableMinor = preview ? preview.amount_minor : selectedPlan?.price_minor ?? 0;

  // A code is worth a different amount on a different plan, so re-check it.
  const handleSelectPlan = (planCode: string) => {
    setSelectedCode(planCode);
    setPreview(null); // It was the other plan's price.
    const code = checking.current ?? appliedCode;
    if (code) runPreview(planCode, code);
  };

  const handleApplyCode = () => {
    const code = discountInput.trim();
    if (!code || !selectedCode) return;
    runPreview(selectedCode, code);
  };

  const handleClearCode = () => {
    lastPreview.current += 1;
    checking.current = null;
    setIsPreviewing(false);
    setDiscountInput('');
    setAppliedCode(null);
    setPreview(null);
    setDiscountError(null);
  };

  const handleCheckout = async () => {
    if (!selectedPlan) return;
    if (codeNotApplied(discountInput, appliedCode)) {
      setDiscountError(APPLY_CODE_FIRST);
      return;
    }
    if (codesHeld.current()) return;
    setIsCheckingOut(true);
    setCheckoutError(null);
    logger.step('SubscribeScreen', `Starting checkout for plan: ${selectedPlan.code}`, {
      discountCode: appliedCode || undefined,
      payableMinor,
    });
    try {
      const opened = await checkoutSubscription(selectedPlan.code, appliedCode || undefined);
      logger.step('SubscribeScreen', `Checkout created: ${opened.payment_id} (${opened.status})`, opened);
      if (isCompleteWithoutPayment(opened)) await load();
      else setCheckout(opened);
    } catch (error) {
      logger.error('SubscribeScreen', `Checkout failed for plan ${selectedPlan.code}`, error);
      if (error instanceof ApiError && error.code === 'payments_unavailable') {
        setPaymentsUnavailable(true);
      }
      setCheckoutError(billingErrorMessage(error, 'Could not start the payment.'));
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handlePaid = (updated: SubscriptionResponse) => {
    setCheckout(null);
    setSubscription(updated);
  };
  // The bank may have answered in the seconds before they closed the window.
  const closePayment = () => {
    setCheckout(null);
    refresh();
  };

  if (isLoading || opens) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <StatusBar style="dark" animated />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#5F4DB2" />
          <Text style={styles.centeredText}>{opens ? 'You\u2019re in. Opening Home…' : 'Loading membership plans…'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <StatusBar style="dark" animated />
        <View style={styles.centered}>
          <WarningCircle size={36} color="#993A22" weight="fill" />
          <Text style={styles.centeredTitle}>Plans unavailable</Text>
          <Text style={styles.centeredText}>{loadError}</Text>
          <Pressable
            style={({ pressed }) => [styles.ctaButton, pressed && styles.buttonPressed]}
            onPress={load}
            accessibilityRole="button"
          >
            <Text style={styles.ctaButtonText}>Try again</Text>
          </Pressable>
          {signUp && <SignUpLinks />}
          {onBack && (
            <Pressable onPress={onBack} accessibilityRole="button">
              <Text style={styles.linkText}>Go back</Text>
            </Pressable>
          )}
          {skipPayment && (
            <Pressable onPress={skipPayment} accessibilityRole="button" style={{ marginTop: 12 }}>
              <Text style={styles.linkText}>Skip payment (dev / test)</Text>
            </Pressable>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const status = planStatus(subscription);
  const hasAccess = status.open;
  const activePlan = plans.find((plan) => plan.code === subscription?.plan_code);
  const activeSummary = !status.ownPlan
    ? status.access
    : [
        activePlan ? `${periodLabel(activePlan)} membership` : 'Membership',
        subscription?.current_period_end
          ? `open until ${formatPeriodEnd(subscription.current_period_end)}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <StatusBar style="dark" animated />
      <KeyboardFrame style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {hasAccess ? (
            <>
              <View style={styles.titleSection}>
                <Text style={styles.title}>You&apos;re a member</Text>
                <Text style={styles.subtitle}>{activeSummary}</Text>
              </View>

              <View style={styles.activeCard}>
                <CheckCircle size={24} color="#1F6B45" weight="fill" />
                <Text style={styles.activeCardText}>
                  Your profile and resume review are saved. Continue to confirm
                  the reviewed resume and start scoring.
                </Text>
              </View>
            </>
          ) : (
            <>
              <View style={styles.titleSection}>
                <Text style={styles.title}>
                  {candidateName ? `Almost there, ${candidateName.split(' ')[0]}.` : 'Choose a path'}
                </Text>
                <Text style={styles.subtitle}>
                  Membership opens your Bharatpath Score and the jobs you can apply for. Pick a length and pay once for it.
                </Text>
              </View>

              <View style={styles.includedCard}>
                {INCLUDED.map(({ icon: Icon, label, detail }) => (
                  <View key={label} style={styles.includedRow}>
                    <View style={styles.includedIcon}>
                      <Icon size={16} color="#FFFCF7" weight="bold" />
                    </View>
                    <View style={styles.includedText}>
                      <Text style={styles.includedLabel}>{label}</Text>
                      <Text style={styles.includedDetail}>{detail}</Text>
                    </View>
                  </View>
                ))}
              </View>

              <View style={styles.plansSection}>
                <Text style={styles.sectionEyebrow}>CHOOSE YOUR PATH</Text>
                {plans.length === 0 && (
                  <View style={styles.activeCard}>
                    <Text style={styles.centeredText}>No membership plans are available right now.</Text>
                    <Pressable accessibilityRole="button" onPress={load}>
                      <Text style={styles.linkText}>Try again</Text>
                    </Pressable>
                  </View>
                )}
                {plans.map((plan) => {
                  const isSelected = plan.code === selectedCode;
                  return (
                    <Pressable
                      key={plan.code}
                      style={({ pressed }) => [
                        styles.planCard,
                        isSelected && styles.planCardSelected,
                        pressed && styles.cardPressed,
                      ]}
                      onPress={() => handleSelectPlan(plan.code)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={`${periodLabel(plan)}, ${formatMinor(plan.price_minor)}`}
                    >
                      {isSelected ? (
                        <CheckCircle size={22} color={ACCENT_PURPLE} weight="fill" />
                      ) : (
                        <View style={styles.unselectedCircle} />
                      )}
                      <View style={styles.planInfo}>
                        <View style={styles.planTitleRow}>
                          <Text style={styles.planTitle}>{periodLabel(plan)}</Text>
                          {plan.code === bestValueCode && (
                            <View style={styles.badge}>
                              <Text style={styles.badgeText}>BEST VALUE</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.planMeta}>
                          {formatMinor(perMonthMinor(plan))} a month
                          {plan.months > 1 ? ` · ${plan.months} months up front` : ''}
                        </Text>
                      </View>
                      <Text style={styles.planPrice}>{formatMinor(plan.price_minor)}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <PlanCodes onCollegeLinked={refresh} held={codesHeld}>
                <CodeRow
                  icon={Tag}
                  label="Discount code"
                  value={discountInput}
                  onChange={setDiscountInput}
                  editable={!appliedCode}
                  button={appliedCode ? 'Remove' : 'Apply'}
                  onPress={appliedCode ? handleClearCode : handleApplyCode}
                  busy={isPreviewing}
                  disabled={!appliedCode && discountInput.trim().length === 0}
                  ok={preview ? `${formatMinor(preview.discount_minor)} off · you pay ${formatMinor(preview.amount_minor)}. The code is checked again at payment.` : null}
                  error={discountError}
                />
              </PlanCodes>
              {signUp && <SignUpLinks />}
            </>
          )}
        </ScrollView>

        <View style={styles.bottomSection}>
          {checkoutError && (
            <View style={styles.errorBanner}>
              <WarningCircle size={16} color="#993A22" weight="fill" />
              <Text style={styles.errorBannerText}>{checkoutError}</Text>
            </View>
          )}

          {hasAccess ? (
            <Pressable
              style={({ pressed }) => [styles.ctaButton, pressed && styles.buttonPressed]}
              onPress={onSubscribed}
              accessibilityRole="button"
            >
              <Text style={styles.ctaButtonText}>Start resume scoring</Text>
              <ArrowRight size={18} color="#FFFFFF" weight="bold" />
            </Pressable>
          ) : (
            <Pressable
              style={({ pressed }) => [styles.ctaButton, pressed && styles.buttonPressed]}
              onPress={handleCheckout}
              disabled={isCheckingOut || !selectedPlan}
              accessibilityRole="button"
              accessibilityLabel={payableMinor > 0 ? `Continue to payment, ${formatMinor(payableMinor)}` : undefined}
            >
              {isCheckingOut ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Text style={styles.ctaButtonText}>
                    {!selectedPlan ? 'Select a membership plan'
                      : payableMinor === 0 ? 'Start now, nothing to pay'
                      : `Continue · ${formatMinor(payableMinor)}`}
                  </Text>
                  <ArrowRight size={18} color="#FFFFFF" weight="bold" />
                </>
              )}
            </Pressable>
          )}

          {!hasAccess && skipPayment && (
            <Pressable onPress={skipPayment} accessibilityRole="button" style={{ marginTop: 8, paddingVertical: 4 }}>
              <Text style={styles.linkText}>
                {paymentsUnavailable ? 'Skip for now (this backend has no payment gateway)' : 'Skip payment for now (testing)'}
              </Text>
            </Pressable>
          )}

          {onBack && (
            <Pressable onPress={onBack} accessibilityRole="button">
              <Text style={styles.linkText}>Back</Text>
            </Pressable>
          )}
        </View>

        {checkout && selectedPlan && (
          <PaymentSheet
            checkout={checkout}
            planLabel={`${periodLabel(selectedPlan)} membership`}
            onPaid={handlePaid}
            onClose={closePayment}
          />
        )}
      </KeyboardFrame>
    </SafeAreaView>
  );
}

const ACCENT_PURPLE = '#5F4DB2';

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFCF7',
  },
  container: {
    flex: 1,
    backgroundColor: '#FFFCF7',
    paddingHorizontal: 20,
    justifyContent: 'space-between',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 32,
  },
  centeredTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 20,
    lineHeight: 26,
    color: '#0A1931',
  },
  centeredText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#5F6B80',
    textAlign: 'center',
  },
  scrollContent: {
    paddingTop: 24,
    paddingBottom: 20,
    gap: 20,
  },
  headerProgressSection: {
    gap: 8,
  },
  stepEyebrow: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 12,
    letterSpacing: 1.32,
    color: '#5F6B80',
  },
  progressSegmentsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: Radii.pill,
    backgroundColor: '#E7E0D4',
  },
  segmentActive: {
    backgroundColor: ACCENT_PURPLE,
  },
  titleSection: {
    marginTop: 8,
  },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.75,
    color: '#0A1931',
  },
  subtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    lineHeight: 22,
    color: '#3A4761',
    marginTop: 6,
  },
  includedCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 16,
    gap: 14,
  },
  includedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  includedIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: ACCENT_PURPLE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  includedText: {
    flex: 1,
    gap: 2,
  },
  includedLabel: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: '#0A1931',
  },
  includedDetail: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  plansSection: {
    gap: 10,
  },
  sectionEyebrow: {
    fontFamily: 'SpaceMono-Bold',
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 0.8,
    color: '#5F6B80',
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 18,
    padding: 16,
  },
  planCardSelected: {
    borderWidth: 1.5,
    borderColor: ACCENT_PURPLE,
    backgroundColor: '#F8F5FF',
  },
  cardPressed: {
    opacity: 0.95,
    transform: [{ scale: 0.995 }],
  },
  unselectedCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#DDD6C7',
  },
  planInfo: {
    flex: 1,
    gap: 3,
  },
  planTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  planTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 21,
    color: '#0A1931',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    backgroundColor: '#F7EFD6',
  },
  badgeText: {
    fontFamily: 'SpaceMono-Bold',
    fontSize: 9,
    lineHeight: 13,
    letterSpacing: 0.6,
    color: '#7A5C0E',
  },
  planMeta: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 17,
    color: '#5F6B80',
  },
  planPrice: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 17,
    lineHeight: 22,
    color: '#0A1931',
  },
  activeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: '#E6F1EA',
    borderRadius: 20,
    padding: 18,
  },
  activeCardText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#1F6B45',
  },
  bottomSection: {
    gap: 12,
    paddingBottom: 20,
    paddingTop: 8,
    backgroundColor: '#FFFCF7',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#F8E6E0',
    borderRadius: 14,
    padding: 14,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#993A22',
  },
  ctaButton: {
    width: '100%',
    flexDirection: 'row',
    gap: 8,
    backgroundColor: ACCENT_PURPLE,
    paddingVertical: 18,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  buttonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  linkText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    lineHeight: 20,
    color: '#5F6B80',
    textAlign: 'center',
  },
});
