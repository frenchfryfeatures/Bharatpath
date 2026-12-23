/**
 * BharatPath - Candidate Subscription Management Screen
 *
 * Direct mobile counterpart of the web portal's Student Subscription page
 * (`/student/subscription`):
 * - Header: "Subscription" / "Manage your plan and billing"
 * - Current subscription card:
 *   - Status (ACTIVE, NONE, etc.)
 *   - Access state ("Access active" in green / "No active paid access")
 *   - Period end date ("Until DD/MM/YYYY")
 *   - "Cancel renewal" button with confirmation alert
 *   - Cancellation notice when renewal has been cancelled
 * - Available plans grid:
 *   - Period uppercase (MONTHLY, QUARTERLY, SEMESTER, ANNUAL)
 *   - Price in rupees (e.g. ₹149, ₹399, ₹699, ₹1,199)
 *   - Duration (1 month, 3 months, etc.)
 *   - "Continue · ₹..." purple CTA button opening Razorpay / stub PaymentSheet
 * - Optional discount code support
 * - Pull to refresh & live status updates
 */
import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  ArrowLeft,
  Tag,
  WarningCircle,
} from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import { AppAlert } from '@/components/feedback/AppAlert';
import { formatPlanDate, planStatus, SEAT_NOTE } from '@/services/profile/planStatus';
import {
  CheckoutResponse,
  DiscountPreviewResponse,
  PlanResponse,
  SubscriptionResponse,
  billingErrorMessage,
  cancelCandidateSubscription,
  checkoutSubscription,
  formatMinor,
  getCandidateSubscription,
  isCompleteWithoutPayment,
  listCandidatePlans,
  periodLabel,
  previewDiscount,
} from '@/services/api/subscription';
import { APPLY_CODE_FIRST, codeNotApplied } from '@/utils/discountCode';
import { PaymentSheet } from './PaymentSheet';

export interface SubscriptionManagementScreenProps {
  onBack?: () => void;
}

/** Whole days from now until the access ends, rounded up: 0 once it has ended. */
function daysLeft(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const end = new Date(iso).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

export function SubscriptionManagementScreen({
  onBack,
}: SubscriptionManagementScreenProps) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(140, Math.floor((width - 40 - 10) / 2));

  const [subscription, setSubscription] = useState<SubscriptionResponse | null>(null);
  const [plans, setPlans] = useState<PlanResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Checkout & PaymentSheet state
  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanResponse | null>(null);
  const [checkingOutCode, setCheckingOutCode] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  // Discount code state
  const [discountInput, setDiscountInput] = useState('');
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [preview, setPreview] = useState<DiscountPreviewResponse | null>(null);
  const [previewPlan, setPreviewPlan] = useState<PlanResponse | null>(null);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);

  // `true`: a pull (spinner). `'quiet'`: a return to the screen, which
  // swaps the data in without any loader (2026-11-23).
  const loadData = useCallback(async (isRefresh: boolean | 'quiet' = false) => {
    if (isRefresh === true) {
      setRefreshing(true);
    } else if (!isRefresh) {
      setLoading(true);
    }
    setError(null);
    try {
      const [subData, plansData] = await Promise.all([
        getCandidateSubscription(),
        listCandidatePlans(),
      ]);
      setSubscription(subData);
      const sortedPlans = [...plansData].sort((a, b) => a.months - b.months);
      setPlans(sortedPlans);
    } catch (err) {
      setError(billingErrorMessage(err, 'Could not load subscription details.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);
  useScreenRefresh(() => loadData('quiet'));

  const handleApplyDiscount = async () => {
    const code = discountInput.trim();
    if (!code || plans.length === 0) return;
    setIsPreviewing(true);
    setDiscountError(null);
    try {
      const target = selectedPlan ?? plans[0];
      const res = await previewDiscount(target.code, code);
      setPreview(res);
      setPreviewPlan(target);
      setAppliedCode(code);
      setError(null); // It was about the price before the code.
    } catch (err) {
      setPreview(null);
      setAppliedCode(null);
      setDiscountError(billingErrorMessage(err, 'That code could not be applied.'));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleClearDiscount = () => {
    setDiscountInput('');
    setAppliedCode(null);
    setPreview(null);
    setDiscountError(null);
  };

  const handleBuy = async (plan: PlanResponse) => {
    if (codeNotApplied(discountInput, appliedCode)) {
      setDiscountError(APPLY_CODE_FIRST);
      return;
    }
    setSelectedPlan(plan);
    setCheckingOutCode(plan.code);
    setError(null);
    try {
      const res = await checkoutSubscription(plan.code, appliedCode || undefined);
      if (isCompleteWithoutPayment(res)) {
        setSubscription(null); // It was read before this order.
        await loadData();
        handlePaid();
      } else {
        setCheckout(res);
      }
    } catch (checkoutErr) {
      setError(billingErrorMessage(checkoutErr, 'Checkout could not be started.'));
      setSelectedPlan(null);
    } finally {
      setCheckingOutCode(null);
    }
  };

  const handlePaid = (updated?: SubscriptionResponse) => {
    setCheckout(null);
    setSelectedPlan(null);
    handleClearDiscount(); // A code works once.
    if (updated) setSubscription(updated);
    AppAlert.alert(
      'Subscription Activated',
      'Your membership is now active. Membership opens your Bharatpath Score and the jobs you can apply for.',
      [{ text: 'Great!' }]
    );
  };

  const handleCancelRenewal = async () => {
    setIsCancelling(true);
    setError(null);
    try {
      const updated = await cancelCandidateSubscription();
      setSubscription(updated);
      AppAlert.alert(
        'Renewal Cancelled',
        `Your subscription will not renew automatically. Access continues until ${
          formatPlanDate(updated.cancel_at || updated.current_period_end) ?? 'the end of the period you paid for'
        }.`,
        [{ text: 'OK' }]
      );
    } catch (err) {
      setError(billingErrorMessage(err, 'Cancellation failed. Please try again.'));
    } finally {
      setIsCancelling(false);
    }
  };

  const confirmCancel = () => {
    const endDate = formatPlanDate(subscription?.current_period_end);
    AppAlert.alert(
      'Cancel subscription?',
      `Cancel renewal? Your paid access continues ${
        endDate ? `until ${endDate}` : 'until the end of the billing period'
      }. Your subscription will not renew automatically. This does not issue a refund.`,
      [
        { text: 'Keep subscription', style: 'cancel' },
        {
          text: 'Cancel renewal',
          style: 'destructive',
          onPress: handleCancelRenewal,
        },
      ]
    );
  };

  const status = planStatus(subscription);
  const isCancelled = !!subscription?.cancel_at;

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        {/* Standard Header matching other screens */}
        <View style={styles.headerBar}>
          {onBack ? (
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <ArrowLeft size={18} color={Colors.navy} weight="bold" />
            </Pressable>
          ) : null}
          <Text style={styles.headerTitle}>Subscription</Text>
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadData(true)}
              tintColor={Colors.brandAccent}
              colors={[Colors.brandAccent]}
            />
          }
        >
          {/* Subtitle */}
          <Text style={styles.mainSubtitle}>Manage your path and billing</Text>

          {/* Error Banner. The card below says it when there is no plan to show. */}
          {error && subscription && (
            <View style={styles.errorCard}>
              <WarningCircle size={20} color={Colors.red.fg} weight="fill" />
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                style={styles.retryButton}
                onPress={() => loadData()}
              >
                <Text style={styles.retryButtonText}>Retry</Text>
              </Pressable>
            </View>
          )}

          {/* Current Subscription Card */}
          <View style={styles.subscriptionCard}>
            <Text style={styles.cardHeaderTitle}>Current subscription</Text>

            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#5F4DB2" />
                <Text style={styles.loadingText}>Loading subscription…</Text>
              </View>
            ) : !subscription ? (
              <View style={styles.currentInfoRow}>
                <Text style={styles.loadingText}>We could not load your plan.</Text>
                <Pressable style={styles.retryButton} onPress={() => loadData()} accessibilityRole="button">
                  <Text style={styles.retryButtonText}>Try again</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.currentDetailsBlock}>
                <View style={styles.currentInfoRow}>
                  <View style={styles.badgeState}>
                    <Text style={styles.badgeStateText}>
                      {status.label}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.accessStatusText,
                      status.open ? styles.accessActive : styles.accessInactive,
                    ]}
                  >
                    {status.access}
                  </Text>

                  {status.period && (
                    <Text style={styles.periodEndText}>{status.period}</Text>
                  )}

                  {status.ownPlan && subscription?.renews_automatically && !isCancelled && (
                    <Pressable
                      style={({ pressed }) => [
                        styles.cancelButton,
                        pressed && styles.buttonPressed,
                        isCancelling && styles.disabledButton,
                      ]}
                      onPress={confirmCancel}
                      disabled={isCancelling}
                      accessibilityRole="button"
                    >
                      <Text style={styles.cancelButtonText}>
                        {isCancelling ? 'Cancelling…' : 'Cancel renewal'}
                      </Text>
                    </Pressable>
                  )}
                </View>

                {status.ownPlan && daysLeft(subscription?.current_period_end) !== null && (
                  <View style={styles.daysLeftPill}>
                    <Text style={styles.daysLeftText}>
                      {(() => {
                        const days = daysLeft(subscription?.current_period_end) ?? 0;
                        return days === 0
                          ? 'Last day of your plan'
                          : `${days} day${days === 1 ? '' : 's'} left on your plan`;
                      })()}
                    </Text>
                  </View>
                )}

                {status.ownPlan && isCancelled && (
                  <Text style={styles.cancelledNotice}>
                    Renewal cancelled. Access continues until{' '}
                    {formatPlanDate(subscription?.cancel_at || subscription?.current_period_end)}.
                  </Text>
                )}

                {subscription?.through_college ? (
                  <Text style={styles.cancelledNotice}>{SEAT_NOTE}</Text>
                ) : null}
              </View>
            )}
          </View>

          {/* Discount code section */}
          <View style={styles.discountCard}>
            <View style={styles.discountInputWrap}>
              <Tag size={16} color="#5F6B80" weight="bold" />
              <TextInput
                style={styles.discountInput}
                placeholder="Discount code (optional)"
                placeholderTextColor="#8A93A5"
                value={discountInput}
                onChangeText={setDiscountInput}
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!appliedCode}
              />
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.discountApplyButton,
                pressed && styles.buttonPressed,
                (!appliedCode && discountInput.trim().length === 0) &&
                  styles.disabledButton,
              ]}
              onPress={appliedCode ? handleClearDiscount : handleApplyDiscount}
              disabled={
                isPreviewing || (!appliedCode && discountInput.trim().length === 0)
              }
              accessibilityRole="button"
            >
              <Text style={styles.discountApplyButtonText}>
                {isPreviewing ? '…' : appliedCode ? 'Remove' : 'Apply'}
              </Text>
            </Pressable>
          </View>

          {preview && previewPlan && (
            <Text style={styles.discountSuccessText}>
              Code applied: the {previewPlan.months}-month plan is now{' '}
              {formatMinor(preview.amount_minor)}. You see the new price of any plan before you pay.
            </Text>
          )}

          {discountError && (
            <Text style={styles.discountErrorText}>{discountError}</Text>
          )}

          {/* Plans Section Header */}
          <View style={styles.plansHeaderRow}>
            <Text style={styles.sectionEyebrow}>CHOOSE A PATH</Text>
            {status.ownPlan ? (
              <Text style={styles.cancelledNotice}>
                Buying a plan while one is active adds its length to your current end date.
              </Text>
            ) : null}
          </View>

          {/* Plans 2x2 Grid */}
          {loading && plans.length === 0 ? (
            <View style={styles.plansSkeletonGrid}>
              {[0, 1, 2, 3].map((idx) => (
                <View
                  key={idx}
                  style={[styles.planCard, { width: cardWidth, opacity: 0.5 }]}
                >
                  <View style={styles.skeletonLineShort} />
                  <View style={styles.skeletonLineLarge} />
                  <View style={styles.skeletonLineShort} />
                  <View style={styles.skeletonButton} />
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.plansGrid}>
              {plans.map((plan) => {
                const isBuying = checkingOutCode === plan.code;
                const isCurrent = status.ownPlan && subscription?.plan_code === plan.code;
                const isFree = preview?.amount_minor === 0 && previewPlan?.code === plan.code;
                const action = isCurrent ? 'Extend' : 'Continue';
                const priceFormatted = formatMinor(plan.price_minor);
                const periodTitle = (plan.period || '').toUpperCase();
                const durationLabel = `${plan.months} month${
                  plan.months === 1 ? '' : 's'
                }`;

                return (
                  <View
                    key={plan.code}
                    style={[styles.planCard, isCurrent && styles.planCardCurrent, { width: cardWidth }]}
                  >
                    <View style={styles.planCardTop}>
                      {isCurrent ? (
                        <View style={styles.currentBadge}>
                          <Text style={styles.currentBadgeText}>Current plan</Text>
                        </View>
                      ) : null}
                      <Text style={styles.planPeriod}>{periodTitle}</Text>
                      <Text style={styles.planPrice}>{priceFormatted}</Text>
                      <Text style={styles.planDuration}>{durationLabel}</Text>
                    </View>

                    <Pressable
                      style={({ pressed }) => [
                        styles.planCtaButton,
                        pressed && styles.buttonPressed,
                        isBuying && styles.disabledButton,
                      ]}
                      onPress={() => handleBuy(plan)}
                      disabled={isBuying}
                      accessibilityRole="button"
                      accessibilityLabel={isFree ? 'Start now, nothing to pay' : `${action} ${periodTitle} for ${priceFormatted}`}
                    >
                      {isBuying ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text
                          style={styles.planCtaButtonText}
                          numberOfLines={isFree ? 2 : 1}
                          adjustsFontSizeToFit
                        >
                          {isFree ? 'Start now, nothing to pay' : `${action} · ${priceFormatted}`}
                        </Text>
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* PaymentSheet Modal for Razorpay / Stub Gateway checkout */}
      {checkout && selectedPlan && (
        <PaymentSheet
          checkout={checkout}
          planLabel={`${periodLabel(selectedPlan)} membership`}
          onPaid={handlePaid}
          onClose={() => {
            setCheckout(null);
            setSelectedPlan(null);
            // The bank may have answered in the seconds before they closed it.
            void loadData('quiet');
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFCF7', // Matches brand offWhite canvas
  },
  safeArea: {
    flex: 1,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surface.border,
    backgroundColor: Colors.offWhite,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surface.tint,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: Spacing.md,
  },
  headerTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    color: Colors.navy,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: 16,
    flexGrow: 1,
  },
  headingSection: {
    gap: 4,
  },
  mainTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: Colors.navy,
  },
  mainSubtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#3A4761',
  },
  errorCard: {
    backgroundColor: Colors.red.bg,
    borderWidth: 1,
    borderColor: '#F0C4B8',
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.red.fg,
  },
  retryButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
  },
  retryButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    color: Colors.navy,
  },
  subscriptionCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 18,
    gap: 12,
  },
  cardHeaderTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 22,
    color: '#0A1931',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  loadingText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    color: '#5F6B80',
  },
  currentDetailsBlock: {
    gap: 8,
  },
  currentInfoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  badgeState: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: '#F3EFE9',
    borderRadius: 6,
  },
  badgeStateText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    lineHeight: 16,
    color: '#0A1931',
    textTransform: 'uppercase',
  },
  accessStatusText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 18,
  },
  accessActive: {
    color: '#23805D',
  },
  accessInactive: {
    color: '#5F6B80',
  },
  daysLeftPill: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F1EAF7',
    borderWidth: 1,
    borderColor: '#C9BEEB',
  },
  daysLeftText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4A3E8F',
  },
  periodEndText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  cancelButton: {
    marginLeft: 'auto',
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  cancelButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    lineHeight: 16,
    color: '#DC2626',
  },
  cancelledNotice: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  discountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  discountInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: Radii.input,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  discountInput: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    color: '#0A1931',
    padding: 0,
  },
  discountApplyButton: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#FFFFFF',
  },
  discountApplyButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 17,
    color: '#0A1931',
  },
  discountSuccessText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#1F6B45',
    marginTop: -8,
  },
  discountErrorText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#993A22',
    marginTop: -8,
  },
  plansHeaderRow: {
    marginTop: 4,
    gap: 4,
  },
  sectionEyebrow: {
    fontFamily: 'SpaceMono-Bold',
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 0.8,
    color: '#5F6B80',
  },
  plansGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  plansSkeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  planCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 16,
    justifyContent: 'space-between',
    minHeight: 175,
  },
  planCardCurrent: {
    borderColor: '#5F4DB2',
  },
  planCardTop: {
    gap: 2,
  },
  currentBadge: {
    alignSelf: 'flex-start',
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    backgroundColor: '#5F4DB2',
  },
  currentBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.4,
    color: '#FFFFFF',
    textTransform: 'uppercase',
  },
  planPeriod: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 0.6,
    color: '#5F6B80',
    textTransform: 'uppercase',
  },
  planPrice: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: '#0A1931',
    marginTop: 4,
  },
  planDuration: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
    marginTop: 2,
  },
  planCtaButton: {
    marginTop: 16,
    width: '100%',
    backgroundColor: '#5F4DB2',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planCtaButtonText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    lineHeight: 18,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  skeletonLineShort: {
    width: 60,
    height: 12,
    backgroundColor: '#EDE8E1',
    borderRadius: 4,
    marginBottom: 6,
  },
  skeletonLineLarge: {
    width: 90,
    height: 26,
    backgroundColor: '#EDE8E1',
    borderRadius: 6,
    marginBottom: 6,
  },
  skeletonButton: {
    width: '100%',
    height: 38,
    backgroundColor: '#EDE8E1',
    borderRadius: 10,
    marginTop: 14,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.9,
  },
  disabledButton: {
    opacity: 0.6,
  },
});
