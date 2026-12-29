"use client";

import { useState } from "react";
import { CancelSubscriptionDialog } from "@/components/billing/cancel-subscription-dialog";

import { CheckoutDialog } from "@/components/billing/checkout-dialog";
import { leaveToPay } from "@/components/billing/kept-payment";
import { PaymentWaiting } from "@/components/billing/payment-waiting";
import { SimulatedPaymentDialog } from "@/components/billing/simulated-payment-dialog";
import { Skeleton } from "@/components/common/loading";
import { StudentErrorState } from "@/features/student/components";
import { StudentPage } from "@/features/student/shell";
import { formatPlanDate, planStatus, SEAT_NOTE } from "@/features/student/subscription/plan-status";
import { waitForPlan } from "@/features/student/subscription/wait-for-plan";
import { givesWay } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";
import { isCompleteWithoutPayment, isStubPaymentUrl } from "@/store/api/payment.api";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { type CandidateCheckout, type CandidatePlan, useCancelCandidateSubscriptionMutation, useCheckoutCandidateSubscriptionMutation, useGetCandidatePlansQuery, useGetCandidateSubscriptionQuery, usePreviewCandidateDiscountMutation } from "@/store/student";

/** Whole days from now until the access ends, rounded up: 0 once it has ended. */
function daysLeft(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const end = new Date(iso).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

export default function CandidateSubscriptionPage() {
  const subscriptionQuery = useGetCandidateSubscriptionQuery();
  const plansQuery = useGetCandidatePlansQuery();
  const { data: subscription, isLoading: subscriptionLoading, refetch: refetchSubscription } = subscriptionQuery;
  const { data: plans = [], isLoading: plansLoading, refetch: refetchPlans } = plansQuery;
  const [preview] = usePreviewCandidateDiscountMutation();
  const [checkout, checkoutState] = useCheckoutCandidateSubscriptionMutation();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancel, cancelState] = useCancelCandidateSubscriptionMutation();
  const status = planStatus(subscription);
  const readPlan = () => waitForPlan(() => refetchSubscription().unwrap());
  const [choice, setChoice] = useState<CandidatePlan | null>(null);
  const [simulatedCheckout, setSimulatedCheckout] = useState<CandidateCheckout | null>(null);

  async function createCheckout(planCode: string, discountCode?: string) {
    const result = await checkout({ planCode, discountCode }).unwrap();
    if (isCompleteWithoutPayment(result)) {
      await refetchSubscription();
      showSuccessFeedback("Discount applied. Your subscription is active.");
    } else if (isStubPaymentUrl(result.redirect_url)) setSimulatedCheckout(result);
    else if (result.redirect_url) leaveToPay({ id: result.payment_id, amountMinor: result.amount_minor, listAmountMinor: result.list_amount_minor, currency: result.currency, url: result.redirect_url });
    else throw new Error("Checkout was created, but no payment page was returned.");
    setChoice(null);
  }

  if (givesWay(subscriptionQuery) || givesWay(plansQuery)) return <StudentPage><StudentErrorState message="We could not load your plan." onRetry={() => { void refetchSubscription(); void refetchPlans(); }} /></StudentPage>;

  return <StudentPage><div className="flex flex-col gap-5">
    <section className="rounded-[20px] border border-[#E7E0D4] bg-white p-4 sm:p-5">
      <h2 className="text-[16px] font-semibold text-[#0A1931]">Current subscription</h2>
      {subscriptionLoading ? <div role="status" aria-label="Loading subscription" className="mt-4 flex flex-wrap items-center gap-3"><Skeleton width={86} height={18} radius={6} /><Skeleton width={102} height={16} radius={6} /><Skeleton width={120} height={16} radius={6} /></div> : <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <strong className="text-[#0A1931]">{status.label}</strong>
        <span className={status.open ? "font-semibold text-[#23805d]" : "text-[#5F6B80]"}>{status.access}</span>
        {status.period ? <span className="text-[#5F6B80]">{status.period}</span> : null}
        {status.ownPlan && daysLeft(subscription?.current_period_end) !== null ? (() => { const days = daysLeft(subscription?.current_period_end) ?? 0; return <span className="rounded-full border border-[#C9BEEB] bg-[#F1EAF7] px-3 py-1 text-xs font-bold text-[#4A3E8F]">{days === 0 ? "Last day of your plan" : `${days} day${days === 1 ? "" : "s"} left`}</span>; })() : null}
        {status.ownPlan && subscription?.renews_automatically && !subscription.cancel_at ? <button type="button" disabled={cancelState.isLoading} onClick={() => setCancelOpen(true)} className="ml-auto rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50">{cancelState.isLoading ? "Cancelling…" : "Cancel renewal"}</button> : null}
      </div>}
      {status.ownPlan && subscription?.cancel_at ? <p role="status" className="mt-3 text-sm text-[#5F6B80]">Renewal cancelled. Access continues until {formatPlanDate(subscription.cancel_at)}.</p> : null}
      {subscription?.through_college ? <p className="mt-3 text-sm text-[#5F6B80]">{SEAT_NOTE}</p> : null}
    </section>
    <CancelSubscriptionDialog open={cancelOpen} student planCode={subscription?.plan_code} periodEnd={subscription?.current_period_end} onCancel={() => cancel().unwrap()} onClose={() => setCancelOpen(false)} />

    {status.ownPlan ? <p className="text-xs text-[#5F6B80]">Buying a plan while one is active adds its length to your current end date.</p> : null}

    {plansLoading ? <div role="status" aria-label="Loading subscription plans" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 4 }).map((_, index) => <section key={index} className="rounded-[20px] border border-[#E7E0D4] bg-white p-4 sm:p-5"><Skeleton width={92} height={14} radius={6} /><Skeleton className="mt-4" width={130} height={34} radius={8} /><Skeleton className="mt-2" width={76} height={16} radius={6} /><Skeleton className="mt-5" width="100%" height={42} radius={9} /></section>)}</div> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {plans.map((plan) => { const current = status.ownPlan && subscription?.plan_code === plan.code; return <section key={plan.code} className={`relative rounded-[20px] border bg-white p-4 sm:p-5 ${current ? "border-[#5F4DB2] ring-2 ring-[#5F4DB2]/20" : "border-[#E7E0D4]"}`}>
        <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase text-[#5F6B80]">{plan.period}</p>{current ? <span className="rounded-full bg-[#5F4DB2] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">Current plan</span> : null}</div>
        <p className="mt-2 text-3xl font-bold text-[#0A1931]">{formatMinor(plan.price_minor)}</p>
        <p className="mt-1 text-sm text-[#5F6B80]">{plan.months} month{plan.months === 1 ? "" : "s"}</p>
        <button type="button" disabled={checkoutState.isLoading} onClick={() => setChoice(plan)} className="mt-4 w-full rounded-lg bg-[#5F4DB2] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#4A3E8F] disabled:opacity-50">{`${current ? "Extend" : "Continue"} · ${formatMinor(plan.price_minor)}`}</button>
      </section>; })}
    </div>}
    {choice ? <CheckoutDialog tone="student" planCode={choice.code} planName={`BharatPath membership · ${choice.months} month${choice.months === 1 ? "" : "s"}`} priceMinor={choice.price_minor} preview={(args) => preview(args).unwrap()} onCheckout={(code) => createCheckout(choice.code, code)} onClose={() => setChoice(null)} /> : null}
    {simulatedCheckout ? <SimulatedPaymentDialog paymentId={simulatedCheckout.payment_id} amountMinor={simulatedCheckout.amount_minor} currency={simulatedCheckout.currency} title="BharatPath membership" membership={{ listAmountMinor: simulatedCheckout.list_amount_minor }} onComplete={readPlan} onClose={() => { setSimulatedCheckout(null); void refetchSubscription(); }} /> : null}
    <PaymentWaiting title="BharatPath membership" readAccess={readPlan} onClosed={() => void refetchSubscription()} />
  </div></StudentPage>;
}
