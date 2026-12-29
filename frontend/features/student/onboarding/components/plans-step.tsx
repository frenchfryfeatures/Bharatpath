"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BriefcaseBusiness, CircleAlert, GraduationCap, Loader2, Mic, Sparkles, Tag } from "lucide-react";

import { APPLY_CODE_FIRST } from "@/components/billing/checkout-dialog";
import type { DiscountPreview } from "@/components/billing/discount-code-field";
import { forgetPayment, leaveToPay } from "@/components/billing/kept-payment";
import { PaymentWaiting } from "@/components/billing/payment-waiting";
import { SimulatedPaymentDialog } from "@/components/billing/simulated-payment-dialog";
import { planStatus } from "@/features/student/subscription/plan-status";
import { waitForPlan } from "@/features/student/subscription/wait-for-plan";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { formatMinor } from "@/lib/format/money";
import { isCompleteWithoutPayment, isStubPaymentUrl, PLAN_NOT_READ } from "@/store/api/payment.api";
import {
  useCheckoutCandidateSubscriptionMutation,
  useGetCandidatePlansQuery,
  useGetStudentProfileQuery,
  usePreviewCandidateDiscountMutation,
  type CandidateCheckout,
  type CandidatePlan,
} from "@/store/student";
import { useFinishOnboardingMutation, type OnboardingState } from "@/store/student/onboarding.api";

import { setRevealMark } from "../reveal-mark";
import { useStudentHasAccess } from "../use-student-access";
import { CodeRow, PlanCodes, usePlanCodes } from "./plan-codes";
import { SignUpLinks } from "./signup-links";
import { BackArrow } from "./step-top";
import { ErrorNote, PillButton, StepHeader } from "./ui";

const INCLUDED = [
  { icon: Sparkles, title: "Your Bharatpath Score", detail: "Read as soon as your resume is confirmed" },
  { icon: BriefcaseBusiness, title: "Jobs and applying", detail: "Roles you qualify for, and one board" },
  { icon: Mic, title: "Mock interviews", detail: "Spoken practice, bought per session" },
  { icon: GraduationCap, title: "Courses", detail: "Short video courses, bought one at a time" },
];

const MEMBERSHIP = "BharatPath membership";
const perMonth = (plan: CandidatePlan) => Math.round(plan.price_minor / Math.max(plan.months, 1));
const planName = (plan: CandidatePlan) => plan.months === 1 ? "Monthly" : `${plan.months} months`;

interface PlansStepProps {
  /** Access is open and the approved resume was sent to be scored: the scoring page is next. */
  onSubscribed: () => void;
  /** Access is open, and the server says something else comes first. */
  onAccess: (state: OnboardingState) => void;
  onBack: () => void;
}

/**
 * The plans, the last page before the first score. The server alone says who
 * has access, however they got it: paid here or on another device, a free
 * code, or a college seat. This page then sends the resume to be scored, once.
 */
export function PlansStep({ onSubscribed, onAccess, onBack }: Readonly<PlansStepProps>) {
  const router = useRouter();
  const { user, isResolving } = useSessionIdentity();
  const { data: profile } = useGetStudentProfileQuery();
  const plansQuery = useGetCandidatePlansQuery(undefined, { refetchOnMountOrArgChange: true });
  const { subscription } = useStudentHasAccess();
  const status = planStatus(subscription.data);
  const [preview] = usePreviewCandidateDiscountMutation();
  const [checkout, checkoutState] = useCheckoutCandidateSubscriptionMutation();
  const [finish] = useFinishOnboardingMutation();
  const codes = usePlanCodes();

  const [selected, setSelected] = useState<string | null>(null);
  const [payment, setPayment] = useState<CandidateCheckout | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [typedCode, setTypedCode] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [price, setPrice] = useState<DiscountPreview | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [pricing, setPricing] = useState(false);
  const lastPreview = useRef(0);
  /** The code being checked: another plan is priced with it too. */
  const checking = useRef<string | null>(null);

  const plans = [...plansQuery.data ?? []].sort((a, b) => a.months - b.months);
  const plan = plans.find(({ code }) => code === selected) ?? plans[0];
  const bestValue = plans.length < 2 ? null : plans.reduce((best, each) => perMonth(each) < perMonth(best) ? each : best).code;
  const amount = price?.amount_minor ?? plan?.price_minor ?? 0;

  // The payment window says it is paid before the page moves on.
  const opens = status.open && payment === null && !isResolving;
  const asked = useRef(false);
  const open = useEffectEvent(async () => {
    forgetPayment();
    // The next score is their first, so it is revealed.
    setRevealMark(user?.id, "waiting");
    let state: OnboardingState;
    try {
      state = await finish().unwrap();
    } catch {
      router.replace("/student"); // Home asks again.
      return;
    }
    if (state.next_step === "HOME") onSubscribed();
    else onAccess(state);
  });
  useEffect(() => {
    // Once, although React runs an effect twice in development.
    if (!opens || asked.current) return;
    asked.current = true;
    void open();
  }, [opens]);

  const readPlan = () => waitForPlan(() => subscription.refetch().unwrap());

  async function priceWith(planCode: string, discountCode: string) {
    const request = ++lastPreview.current;
    checking.current = discountCode;
    setPricing(true);
    setCodeError(null);
    try {
      const answer = await preview({ planCode, discountCode }).unwrap();
      if (request !== lastPreview.current) return;
      setPrice(answer);
      setAppliedCode(discountCode);
      setError(null); // It was about the price before the code.
    } catch (failure) {
      if (request !== lastPreview.current) return;
      setPrice(null);
      setAppliedCode(null);
      setCodeError(getApiErrorMessage(failure, "That code could not be applied."));
    } finally {
      if (request === lastPreview.current) {
        checking.current = null;
        setPricing(false);
      }
    }
  }

  function choose(planCode: string) {
    setSelected(planCode);
    setPrice(null); // It was the other plan's price.
    const code = checking.current ?? appliedCode;
    if (code) void priceWith(planCode, code);
  }

  function clearCode() {
    lastPreview.current += 1;
    checking.current = null;
    setPricing(false);
    setTypedCode("");
    setAppliedCode(null);
    setPrice(null);
    setCodeError(null);
  }

  async function pay() {
    if (!plan) return;
    if (!appliedCode && typedCode.trim()) {
      setCodeError(APPLY_CODE_FIRST);
      return;
    }
    if (codes.held()) return;
    setError(null);
    try {
      const order = await checkout({ planCode: plan.code, ...(appliedCode ? { discountCode: appliedCode } : {}) }).unwrap();
      if (isCompleteWithoutPayment(order)) {
        if (!await readPlan()) setError(PLAN_NOT_READ);
      } else if (isStubPaymentUrl(order.redirect_url)) setPayment(order);
      else if (order.redirect_url) {
        leaveToPay({ id: order.payment_id, amountMinor: order.amount_minor, listAmountMinor: order.list_amount_minor, currency: order.currency, url: order.redirect_url });
      } else setError("Could not start the payment.");
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not start the payment."));
    }
  }

  if (status.open && payment === null) return <Waiting>You’re in. Opening Home…</Waiting>;
  if (plansQuery.isLoading || subscription.isLoading) return <Waiting>Loading membership plans…</Waiting>;

  const failed = [plansQuery, subscription].find(givesWay);
  const again = () => { void plansQuery.refetch(); void subscription.refetch(); };
  if (failed) {
    return (
      <div className="flex flex-col gap-6">
        <BackArrow onClick={onBack} />
        <div role="alert" className="flex flex-col items-center gap-2 text-center">
          <CircleAlert size={36} className="text-[#993A22]" aria-hidden="true" />
          <h1 className="text-[22px] font-semibold leading-7 text-[#0A1931]">Plans unavailable</h1>
          <p className="max-w-[380px] text-[14px] leading-5 text-[#5F6B80]">{getApiErrorMessage(failed.error, "Could not load the membership plans.")}</p>
        </div>
        <PillButton size="compact" onClick={again} isLoading={plansQuery.isFetching || subscription.isFetching} className="w-full">Try again</PillButton>
        <SignUpLinks />
      </div>
    );
  }

  const name = profile?.fullName?.trim().split(/\s+/)[0];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3.5">
        <BackArrow onClick={onBack} disabled={checkoutState.isLoading} />
        <div className="min-w-0 flex-1">
          <StepHeader
            title={name ? `Almost there, ${name}.` : "Choose a path"}
            subtitle="Membership opens your Bharatpath Score and the jobs you can apply for. Pick a length and pay once for it."
          />
        </div>
      </div>

      <ul aria-label="Membership includes" className="grid list-none gap-x-6 gap-y-4 rounded-[20px] border border-[#E7E0D4] bg-white p-4 sm:grid-cols-2 sm:p-5">
        {INCLUDED.map(({ icon: Icon, title, detail }) => (
          <li key={title} className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#5F4DB2] text-[#FFFCF7]"><Icon size={17} aria-hidden="true" /></span>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold leading-5 text-[#0A1931]">{title}</span>
              <span className="block text-[12px] leading-[17px] text-[#5F6B80]">{detail}</span>
            </span>
          </li>
        ))}
      </ul>

      <fieldset className="min-w-0 border-0 p-0">
        <legend className="mb-2.5 p-0 text-[11px] font-semibold uppercase leading-4 tracking-[0.14em] text-[#5F6B80]">Choose your path</legend>
        {plans.length === 0 && (
          <div role="status" className="rounded-[16px] border border-[#E7E0D4] bg-[#F7F4EC] p-4 text-[14px] leading-5 text-[#5F6B80]">
            <p>No membership plans are available right now.</p>
            <button type="button" onClick={again} className="mt-1 min-h-11 cursor-pointer font-semibold text-[#5F4DB2] underline underline-offset-2">Try again</button>
          </div>
        )}
        <div className="flex flex-col gap-2.5">
          {plans.map((each) => (
            <label key={each.code}
              className="flex cursor-pointer items-center gap-3 rounded-[18px] border-2 border-[#E7E0D4] bg-white px-4 py-3 transition hover:border-[#C9C0E4] has-checked:border-[#5F4DB2] has-checked:bg-[#F7F4FC] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#5F4DB2] motion-reduce:transition-none">
              {/* A real radio button, so the arrow keys move between plans. */}
              <input type="radio" name="membership-plan" value={each.code} checked={each.code === plan?.code} disabled={checkoutState.isLoading} onChange={() => choose(each.code)}
                className="size-5 shrink-0 cursor-pointer accent-[#5F4DB2] outline-none" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold leading-5 text-[#0A1931]">
                  {planName(each)}
                  {each.code === bestValue && <span className="rounded-full bg-[#F4D685] px-2 py-0.5 text-[10px] font-bold leading-4 tracking-[0.06em] text-[#0A1931]">BEST VALUE</span>}
                </span>
                <span className="mt-0.5 block text-[12px] leading-[17px] text-[#5F6B80]">
                  {`${formatMinor(perMonth(each))} a month${each.months > 1 ? ` · ${each.months} months up front` : ""}`}
                </span>
              </span>
              <span className="shrink-0 text-[16px] font-bold text-[#0A1931]">{formatMinor(each.price_minor)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <PlanCodes codes={codes} onCollegeLinked={() => void subscription.refetch()}>
        <CodeRow id="discount-code" icon={Tag} label="Discount code" value={typedCode} autoFocus
          onChange={(value) => { setTypedCode(value.toUpperCase()); setCodeError(null); }}
          locked={appliedCode !== null} busy={pricing} disabled={!appliedCode && !typedCode.trim()}
          button={appliedCode ? "Remove" : "Apply"} onPress={appliedCode ? clearCode : () => { if (plan) void priceWith(plan.code, typedCode.trim()); }}
          ok={price ? `${formatMinor(price.discount_minor)} off · you pay ${formatMinor(price.amount_minor)}. The code is checked again at payment.` : null}
          error={codeError} />
      </PlanCodes>

      <SignUpLinks />

      <div className="sticky bottom-0 z-10 flex flex-col gap-3 bg-[#FFFCF7] pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
        {error && <ErrorNote>{error}</ErrorNote>}
        <PillButton disabled={!plan || pricing} isLoading={checkoutState.isLoading} onClick={() => void pay()} className="min-h-14 w-full">
          {!plan ? "Select a membership plan" : amount === 0 ? "Start now, nothing to pay" : `Continue · ${formatMinor(amount)}`}
          {plan && !checkoutState.isLoading && <ArrowRight size={17} aria-hidden="true" />}
        </PillButton>
      </div>

      {payment && (
        <SimulatedPaymentDialog
          paymentId={payment.payment_id}
          amountMinor={payment.amount_minor}
          currency={payment.currency}
          title={plan ? `${planName(plan)} membership` : MEMBERSHIP}
          membership={{ listAmountMinor: payment.list_amount_minor }}
          onComplete={readPlan}
          // The bank may have answered in the seconds before they closed it.
          onClose={() => { setPayment(null); void subscription.refetch(); }}
        />
      )}
      <PaymentWaiting title={MEMBERSHIP} readAccess={readPlan} onClosed={() => void subscription.refetch()} />
    </div>
  );
}

function Waiting({ children }: Readonly<{ children: string }>) {
  return (
    <div role="status" className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center text-[15px] leading-[22px] text-[#5F6B80]">
      <Loader2 size={30} className="animate-spin text-[#5F4DB2]" aria-hidden="true" />
      {children}
    </div>
  );
}
