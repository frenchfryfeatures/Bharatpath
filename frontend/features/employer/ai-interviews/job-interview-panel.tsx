"use client";

import { useState } from "react";

import { SimulatedPaymentDialog } from "@/components/billing/simulated-payment-dialog";
import { Button } from "@/components/ui/button";
import { givesWay, isMissingRoute } from "@/lib/api/error-message";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { useGetJobInterviewQuery } from "@/store/employer/ai-interviews";

import { BuyPackageDialog } from "./buy-package-dialog";
import { KindSeats } from "./kind-seats";
import { QuestionsEditor } from "./questions-editor";
import { HIRING_ROLES } from "./roles";
import { buyRefusal, kindRows } from "./rules";
import type { InterviewKind } from "./types";
import { usePackagePayment } from "./use-package-payment";

/**
 * A job's AI Interviews: what they are and cost before one is bought, then its
 * seats and the employer's questions. Draws nothing while they are not on sale.
 */
export function JobInterviewPanel({
  jobId,
  framed = true,
}: Readonly<{ jobId: string; /** False inside a form section, which draws its own box. */ framed?: boolean }>) {
  const interview = useGetJobInterviewQuery(jobId, { refetchOnMountOrArgChange: true });
  const { data: view, refetch } = interview;
  const role = useSessionIdentity().user?.backendRole ?? "";
  const canManage = HIRING_ROLES.includes(role);
  const payment = usePackagePayment({ jobId, onPaid: refetch });
  // The window is open for a kind, or for whichever they pick in it.
  const [buying, setBuying] = useState<InterviewKind | "EITHER" | null>(null);

  // A server from before AI Interviews: the same as not on sale.
  if (isMissingRoute(interview.error)) return null;
  if (givesWay(interview)) {
    return (
      <Frame framed={framed}>
        <p className="text-[13px] text-[#4f5969]">AI Interviews for this job could not be loaded.</p>
        <Button className="mt-3" variant="secondary" onClick={() => void refetch()}>
          Try again
        </Button>
      </Frame>
    );
  }
  if (!view) return null;

  const { seats } = view;
  const refusal = buyRefusal(view.cannot_buy_reason);
  // Never bought: only somebody who can buy has anything to do here.
  if (!seats && (!canManage || (!view.can_buy && !refusal))) return null;

  const perQuestion = `${view.answer_seconds / 60} minutes`;
  const open = () => setBuying("EITHER");

  return (
    <Frame framed={framed}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-[62ch]">
          {/* The form section around an unframed panel already has the title. */}
          {framed ? <h2 className="text-[15px] font-bold text-[#151b2b]">AI Interview</h2> : null}
          <p className="mt-0.5 text-[13px] leading-[19px] text-[#4f5969]">
            {seats
              ? "Shortlist an applicant, then invite them from their application, to an audio or a video interview."
              : `Shortlisted applicants record answers to ${view.questions_per_interview} questions about this job, up to ${perQuestion} each. You play them back and decide.`}
          </p>
        </div>
        {!seats && canManage && view.can_buy ? (
          <Button variant="dark" onClick={open}>
            See prices
          </Button>
        ) : null}
      </div>

      {canManage && refusal ? (
        <p className="mt-3 text-[13px] leading-[19px] text-[#7a5a16]">{refusal}</p>
      ) : null}

      {payment.outcome === "failed" ? (
        <div role="alert" className="mt-4 rounded-[10px] bg-[#fff0f0] px-4 py-3 text-[13px] leading-[19px] text-[#7d2329]">
          <p>
            Your payment did not go through. No seats were added. If money left your account, your bank
            returns it.
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" size="sm" onClick={open}>
              Try again
            </Button>
            <Button variant="ghost" size="sm" onClick={payment.dismiss}>
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}
      {payment.outcome === "waiting" ? (
        <div role="status" className="mt-4 rounded-[10px] bg-[#edf2fa] px-4 py-3 text-[13px] leading-[19px] text-[#254a86]">
          <p>
            We are waiting for your bank to confirm the payment. The seats appear here as soon as it
            does. If you closed the payment page without paying, nothing was charged.
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" size="sm" onClick={payment.checkAgain}>
              Check again
            </Button>
            <Button variant="ghost" size="sm" onClick={payment.dismiss}>
              I did not pay
            </Button>
          </div>
        </div>
      ) : null}

      {seats ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {kindRows(view, canManage).map((row) => (
              <KindSeats
                key={row.kind}
                kind={row.kind}
                seats={row.seats}
                onBuy={row.canBuy ? () => setBuying(row.kind) : undefined}
              />
            ))}
          </div>
          <div className="mt-5 border-t border-[#eef0f3] pt-4">
            <h3 className="mb-1 text-[13px] font-semibold text-[#151b2b]">
              Your questions, for audio and video interviews
            </h3>
            <QuestionsEditor
              // A saved list replaces what is being typed; nothing else does.
              key={JSON.stringify([view.language, view.questions])}
              jobId={jobId}
              questions={view.questions}
              language={view.language ?? "en"}
              total={view.questions_per_interview}
              maxPriority={view.max_priority}
              readOnly={!canManage}
            />
          </div>
        </>
      ) : null}

      {buying ? (
        <BuyPackageDialog
          open
          offers={view.offers}
          held={view.seats_by_kind}
          first={buying === "EITHER" ? undefined : buying}
          busy={payment.busy}
          error={payment.error}
          onBuy={async (kind) => {
            if (await payment.buy(kind)) setBuying(null);
          }}
          onClose={() => setBuying(null)}
        />
      ) : null}
      {payment.testPayment ? (
        <SimulatedPaymentDialog
          paymentId={payment.testPayment.payment_id}
          amountMinor={payment.testPayment.amount_minor}
          currency={payment.testPayment.currency}
          title="AI Interview seats"
          onComplete={payment.paid}
          onClose={payment.closeTestPayment}
        />
      ) : null}
    </Frame>
  );
}

function Frame({ framed, children }: { framed: boolean; children: React.ReactNode }) {
  return framed ? (
    <section
      id="ai-interview"
      aria-label="AI Interview"
      className="mb-4 scroll-mt-4 rounded-[14px] border border-[#e1e5ea] bg-white p-5 shadow-[0_4px_12px_rgba(19,26,38,0.025)]"
    >
      {children}
    </section>
  ) : (
    <div id="ai-interview" className="scroll-mt-4">
      {children}
    </div>
  );
}
