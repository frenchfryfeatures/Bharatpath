"use client";

import { useStudentHasAccess } from "../use-student-access";
import { useState } from "react";
import { StudentErrorState } from "@/features/student/components";
import { StudentBackButton } from "@/features/student/components/student-back-button";
import {
  ArrowRight,
  BriefcaseBusiness,
  Check,
  GraduationCap,
  Mic,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { APPLY_CODE_FIRST } from "@/components/billing/checkout-dialog";
import { DiscountCodeField, type DiscountPreview } from "@/components/billing/discount-code-field";
import { SimulatedPaymentDialog } from "@/components/billing/simulated-payment-dialog";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";
import { isCompleteWithoutPayment, isStubPaymentUrl } from "@/store/api/payment.api";
import {
  useCheckoutCandidateSubscriptionMutation,
  useGetCandidatePlansQuery,
  usePreviewCandidateDiscountMutation,
  type CandidateCheckout,
} from "@/store/student";
import { planStatus } from "@/features/student/subscription/plan-status";

import { PillButton, StepHeader } from "./ui";

export function SubscriptionStep({
  onContinue,
  onBack,
}: {
  onContinue: () => void;
  onBack?: () => void;
}) {
  const {
    data: plans = [],
    isLoading,
    isError,
    refetch: refetchPlans,
  } = useGetCandidatePlansQuery(undefined, { refetchOnMountOrArgChange: true });
  const { subscription, hasAccess } = useStudentHasAccess();
  const status = planStatus(subscription.data);
  const [preview] = usePreviewCandidateDiscountMutation();
  const [checkout, checkoutState] = useCheckoutCandidateSubscriptionMutation();
  const [selected, setSelected] = useState("");
  const [payment, setPayment] = useState<CandidateCheckout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typedCode, setTypedCode] = useState("");
  const [discount, setDiscount] = useState<{ code: string; price: DiscountPreview } | null>(null);

  const selectedPlan = plans.find((plan) => plan.code === selected) ?? plans[0];
  const amount = discount?.price.amount_minor ?? selectedPlan?.price_minor ?? 0;

  if (hasAccess) {
    return (
      <div className="flex flex-col gap-5">
        <StepHeader
          step="subscription"
          title="You’re a member"
          subtitle={!status.ownPlan ? "Your college seat gives you access. Continue to get your resume scored." : "Your membership is active. Continue to get your resume scored."}
        />
        <section className="flex items-start gap-3 rounded-[20px] border border-[#B8D9C8] bg-[#EEF7F1] p-5">
          <ShieldCheck
            className="mt-0.5 shrink-0 text-[#1F6B45]"
            size={22}
            aria-hidden="true"
          />
          <div>
            <h2 className="text-[15px] font-semibold text-[#174C33]">
              {status.ownPlan ? "Membership active" : status.access}
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-[#35624A]">
              Your access is ready. We will score the resume you already added.
            </p>
          </div>
        </section>
        <div className="flex items-center gap-3">
          {onBack ? <StudentBackButton onClick={onBack} /> : null}
          <PillButton onClick={onContinue} className="min-w-0 flex-1">
            Continue <ArrowRight size={17} />
          </PillButton>
        </div>
      </div>
    );
  }

  async function createCheckout(planCode: string, discountCode?: string) {
    setError(null);
    const result = await checkout({
      planCode,
      ...(discountCode ? { discountCode } : {}),
    }).unwrap();
    if (isCompleteWithoutPayment(result)) {
      // Nothing to pay: access is already granted, so reading it back shows
      // the "member" screen.
      setPayment(null);
      await subscription.refetch();
    } else if (isStubPaymentUrl(result.redirect_url)) setPayment(result);
    else if (result.redirect_url) window.location.assign(result.redirect_url);
    else
      throw new Error(
        "Checkout was created, but no payment page was returned.",
      );
  }

  async function continueToPayment() {
    if (!selectedPlan) return;
    if (typedCode.trim()) {
      setError(APPLY_CODE_FIRST);
      return;
    }
    try {
      await createCheckout(selectedPlan.code, discount?.code);
    } catch (checkoutError) {
      setError(
        getApiErrorMessage(checkoutError, "Checkout could not be started."),
      );
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <StepHeader
        step="subscription"
        title="Choose your membership"
        subtitle="Membership opens your Bharatpath Score and the jobs you can apply for. Pick a length and pay once for it."
      />

      <section
        className="rounded-[20px] border border-[#E7E0D4] bg-white p-4 sm:p-5"
        aria-label="Membership includes"
      >
        {[
          {
            icon: Sparkles,
            title: "Your Bharatpath Score",
            detail: "Read as soon as your resume is confirmed",
          },
          {
            icon: BriefcaseBusiness,
            title: "Jobs and applying",
            detail: "Roles you qualify for, and one board",
          },
          {
            icon: Mic,
            title: "Mock interviews",
            detail: "Spoken practice, bought per session",
          },
          {
            icon: GraduationCap,
            title: "Courses",
            detail: "Short video courses, bought one at a time",
          },
        ].map(({ icon: Icon, title, detail }) => (
          <div key={title} className="flex items-center gap-3 py-2.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#5F4DB2] text-white">
              <Icon size={20} aria-hidden="true" />
            </span>
            <span>
              <span className="block text-[14px] font-semibold text-[#0A1931]">
                {title}
              </span>
              <span className="mt-0.5 block text-[12px] text-[#5F6B80]">
                {detail}
              </span>
            </span>
          </div>
        ))}
      </section>

      <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5F6B80]">
        Choose Your Path
      </h2>
      {isLoading ? (
        <p className="text-sm text-[#5F6B80]">Loading membership plans…</p>
      ) : null}
      {isError ? (
        <StudentErrorState
          variant="inline"
          message="Membership plans could not be loaded."
          onRetry={() => void refetchPlans()}
        />
      ) : null}
      {!isLoading && !isError && plans.length === 0 && (
        <div
          role="status"
          className="rounded-[16px] border border-[#E7E0D4] bg-[#F7F4EC] p-4 text-[13px] leading-5 text-[#5F6B80]"
        >
          <p>No membership plans are available right now.</p>
          <button
            type="button"
            onClick={() => void refetchPlans()}
            className="mt-2 font-semibold text-[#5F4DB2]"
          >
            Try again
          </button>
        </div>
      )}
      <div className="flex flex-col gap-2.5">
        {plans.map((plan) => {
          const active = (selected || plans[0]?.code) === plan.code;
          return (
            <button
              key={plan.code}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setSelected(plan.code);
                // Each plan has its own price, so its code is asked for again.
                setDiscount(null);
                setTypedCode("");
              }}
              className={`flex items-center gap-3 rounded-[18px] border-2 px-4 py-3 text-left transition ${active ? "border-[#5F4DB2] bg-[#F7F4FC]" : "border-[#E7E0D4] bg-white hover:border-[#C9C0E4]"}`}
            >
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${active ? "border-[#5F4DB2] bg-[#5F4DB2] text-white" : "border-[#DDD6C7] text-transparent"}`}
              >
                {active ? <Check size={15} /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-[#0A1931]">
                  {plan.months === 1 ? "Monthly" : `${plan.months} months`}
                </span>
                <span className="mt-0.5 block text-[12px] text-[#5F6B80]">
                  {formatMinor(Math.round(plan.price_minor / plan.months))} a month
                  {plan.months > 1 ? ` · ${plan.months} months up front` : ""}
                </span>
              </span>
              <span className="shrink-0 text-[16px] font-bold text-[#0A1931]">
                {formatMinor(plan.price_minor)}
              </span>
            </button>
          );
        })}
      </div>

      {selectedPlan ? (
        <DiscountCodeField
          key={selectedPlan.code}
          tone="student"
          planCode={selectedPlan.code}
          preview={(args) => preview(args).unwrap()}
          onTyping={(text) => {
            setTypedCode(text);
            setError(null);
          }}
          onChange={(code, price) => setDiscount(code && price ? { code, price } : null)}
        />
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        {onBack ? (
          <StudentBackButton
            disabled={checkoutState.isLoading}
            onClick={onBack}
          />
        ) : null}
        <PillButton
          disabled={!selectedPlan || checkoutState.isLoading || isLoading}
          onClick={continueToPayment}
          className="min-w-0 flex-1"
        >
          {checkoutState.isLoading ? (
            "Opening checkout…"
          ) : selectedPlan ? (
            <>
              {amount === 0 ? "Start now, nothing to pay" : `Continue · ${formatMinor(amount)}`}{" "}
              <ArrowRight size={17} />
            </>
          ) : (
            "Select a membership plan"
          )}
        </PillButton>
      </div>

      {payment ? (
        <SimulatedPaymentDialog
          paymentId={payment.payment_id}
          amountMinor={payment.amount_minor}
          currency={payment.currency}
          title="BharatPath membership"
          onComplete={async () => {
            for (let attempt = 0; attempt < 6; attempt++) {
              const current = await subscription.refetch().unwrap();
              if (current.has_access) return;
              await new Promise((resolve) => setTimeout(resolve, 300));
            }
            throw new Error(
              "Payment was confirmed but membership access could not be refreshed. Please try again.",
            );
          }}
          onClose={() => setPayment(null)}
        />
      ) : null}
    </div>
  );
}
