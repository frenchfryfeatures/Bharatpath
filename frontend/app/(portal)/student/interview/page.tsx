"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  HardDrive,
  Mic2,
  Play,
  ShieldCheck,
  Sparkles,
  Wifi,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/common/loading";

import { StudentAudioPlayer, StudentErrorState } from "@/features/student/components";
import { StudentPage } from "@/features/student/shell";
import { SimulatedPaymentDialog } from "@/components/billing/simulated-payment-dialog";
import { InterviewDeviceCheck } from "@/features/student/addons/interview-device-check";
import { interviewDeviceScope } from "@/features/student/addons/interview-device-probes";
import { givesWay } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";
import { useGetInterviewOfferQuery } from "@/store/student";
import {
  useCheckoutInterviewMutation,
  useGetInterviewHistoryQuery,
  useGetInterviewRecordingsQuery,
  useGetInterviewReportQuery,
  useStartInterviewMutation,
} from "@/store/student/learning.api";

/** What became of a past interview. The app says the same words. */
const STATE_LABELS: Record<string, string> = {
  CREATED: "Not started",
  IN_PROGRESS: "In progress",
  COMPLETED: "Feedback pending",
  EVALUATED: "Feedback ready",
  FAILED: "Feedback could not be prepared",
  ABANDONED: "Abandoned",
};

export default function StudentInterviewPage() {
  const router = useRouter();
  const [scope, setScope] = useState("");
  const [scopeError, setScopeError] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setScope(interviewDeviceScope());
      } catch {
        setScopeError(true);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  const offer = useGetInterviewOfferQuery(scope, { skip: !scope });
  const history = useGetInterviewHistoryQuery();
  const [selected] = useState<string | null>(null);
  const recordings = useGetInterviewRecordingsQuery(selected ?? "", {
    skip: !selected,
  });
  const report = useGetInterviewReportQuery(selected ?? "", {
    skip: !selected,
  });
  const [checkout, buying] = useCheckoutInterviewMutation();
  const [simulated, setSimulated] = useState<{ id: string; amountMinor: number; currency: string } | null>(null);
  const [start, starting] = useStartInterviewMutation();
  const [retesting, setRetesting] = useState(false);
  const [expiredCheck, setExpiredCheck] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  // Set by a press on the payment button with the box still empty.
  const [ackMissing, setAckMissing] = useState(false);
  const ackRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<unknown>(null);
  const [paymentPending, setPaymentPending] = useState(false);
  const [paymentComplete, setPaymentComplete] = useState(false);

  const offerGone = givesWay(offer);
  const offerData = offerGone ? undefined : offer.data;
  const checkExpiry = offerData?.deviceCheckValidUntil;
  useEffect(() => {
    if (!checkExpiry) return;
    const timer = setTimeout(() => setExpiredCheck(checkExpiry), Math.max(0, Date.parse(checkExpiry) - Date.now()));
    return () => clearTimeout(timer);
  }, [checkExpiry]);
  const hasPassedCheck = !retesting && checkExpiry !== expiredCheck &&
    Boolean(offerData?.deviceCheckPassed && checkExpiry);

  function retest() {
    setRetesting(true);
  }

  function beginRetest() {
    retest();
    try {
      setScope(interviewDeviceScope(true));
    } catch {
      setScopeError(true);
    }
  }

  const hasPurchasedSession = (offerData?.sessionsAvailable ?? 0) > 0;
  const price =
    offerData?.priceMinor == null
      ? null
      : formatMinor(offerData.priceMinor, offerData.currency);

  function handleActionError(actionError: unknown) {
    setError(actionError);
    if (typeof actionError === "object" && actionError && "data" in actionError &&
        (actionError.data as { code?: string } | null)?.code === "interview_device_check_required") {
      retest();
      void offer.refetch();
    }
  }

  async function buy() {
    setError(null);
    setPaymentPending(false);
    setPaymentComplete(false);

    if (offerData?.requiresAcknowledgement && !acknowledged) {
      setAckMissing(true);
      ackRef.current?.focus({ preventScroll: true });
      ackRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    try {
      const payment = await checkout({
        scope,
        acknowledge_no_score_increase: acknowledged,
      }).unwrap();

      if (payment.redirect_url) {
        if (new URL(payment.redirect_url).hostname === "stub-payments.invalid") {
          setSimulated({ id: payment.payment_id, amountMinor: payment.amount_minor, currency: payment.currency });
          return;
        }

        window.location.assign(payment.redirect_url);
        return;
      }

      setPaymentPending(true);
    } catch (checkoutError) {
      handleActionError(checkoutError);
    }
  }

  async function begin() {
    setError(null);

    try {
      const session = await start(scope).unwrap();
      router.push(`/student/interview/${session.id}`);
    } catch (startError) {
      handleActionError(startError);
    }
  }

  const needsSession = Boolean(
    offerData && !offerData.openSessionId && offerData.sessionsAvailable === 0,
  );
  const canBuy = needsSession && Boolean(offerData?.onSale);
  const offSale = needsSession && !canBuy;

  const payButton = (
    <button
      type="button"
      onClick={() => void buy()}
      disabled={buying.isLoading || paymentPending || !hasPassedCheck}
      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#5F4DB2] px-4 py-3 text-[12px] font-bold text-white shadow-sm transition-colors hover:bg-[#4A3E8F] disabled:cursor-not-allowed disabled:bg-[#C9BEEB] disabled:text-[#4A3E8F]"
    >
      {buying.isLoading ? "Opening secure checkout…" : "Proceed"}
      {!buying.isLoading && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
    </button>
  );

  const checkoutNotes = (
    <>
      {error !== null && (
        <StudentErrorState variant="inline" error={error} className="mt-4" />
      )}
      {paymentPending && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-[#C9BEEB] bg-[#F1EAF7] p-3.5 text-[12px] leading-5 text-[#4A3E8F]"
        >
          Checkout was created, but no payment page was returned.
          Your session has not been purchased yet. Please contact
          support before trying checkout again.
        </div>
      )}
    </>
  );

  const checkHint = !hasPassedCheck && !offerData?.openSessionId && (
    <p className="mt-2 text-center text-[10px] leading-5 text-[#5F6B80]">
      Complete the device check to enable {hasPurchasedSession ? "your interview" : "payment"}.
    </p>
  );

  return (
    <StudentPage>
      <div className="space-y-6">
        <section className="overflow-hidden rounded-2xl border border-[#E7E0D4] bg-white shadow-[0_8px_30px_rgba(10,25,49,0.06)]">
          <div className="bg-[linear-gradient(115deg,#F7F4EC_0%,#FFFCF7_62%,#F1EAF7_100%)] px-5 py-6 sm:px-7 sm:py-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-xl">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C9BEEB] bg-white/80 px-3 py-1 text-[11px] font-bold text-[#4A3E8F]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  PRACTICE AT YOUR PACE
                </span>
                <h2 className="mt-3 text-xl font-semibold tracking-tight text-[#0A1931] sm:text-2xl">
                  Get ready for your next interview
                </h2>
                <p className="mt-2 max-w-lg text-[13px] leading-6 text-[#5F6B80]">
                  Practise answering interview questions, record your responses,
                  and review your feedback when you finish.
                </p>
                {canBuy && price && (
                  <p className="mt-2 text-[13px] font-bold text-[#4A3E8F]">
                    {price} per practice session
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3 rounded-xl border border-white/80 bg-white/80 px-4 py-3 shadow-sm">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#F1EAF7] text-[#5F4DB2]">
                  <Mic2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[11px] font-medium text-[#5F6B80]">
                    Sessions ready
                  </p>
                  {offer.isLoading ? <Skeleton width={28} height={23} radius={6} /> : (
                    <p className="text-lg font-bold leading-6 text-[#0A1931]">
                      {offerData?.sessionsAvailable ?? "-"}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:p-7">
            <div className="min-w-0">
              <div className="mb-4 flex items-center gap-2">
                <ShieldCheck
                  className="h-4 w-4 text-[#5F4DB2]"
                  aria-hidden="true"
                />
                <h3 className="text-[14px] font-semibold text-[#0A1931]">
                  Before you begin
                </h3>
              </div>

              {scopeError ? (
                <p role="alert" className="text-sm text-[#993A22]">
                  This browser could not open the device check. Enable browser storage and reload.
                </p>
              ) : !scope || offer.isLoading ? (
                <div role="status" aria-label="Loading interview availability" className="flex flex-col gap-4 rounded-xl border border-[#E7E0D4] bg-[#FFFCF7] p-5">
                  <Skeleton width="62%" height={18} radius={7} />
                  <Skeleton width="90%" height={13} radius={6} />
                  <Skeleton width="78%" height={13} radius={6} />
                  <Skeleton className="mt-3" width={150} height={40} radius={999} />
                </div>
              ) : offerGone ? (
                <StudentErrorState
                  error={offer.error}
                  title="Interview details could not be loaded"
                  onRetry={() => void offer.refetch()}
                />
              ) : offSale ? (
                <>
                  <p className="text-[13px] leading-6 text-[#3A4761]">
                    New interview sessions are not available right now.
                  </p>
                  {checkoutNotes}
                </>
              ) : (
                <>
                  {offerData?.openSessionId ? (
                    <div className="rounded-xl border border-[#C9BEEB] bg-[#F8F5FB] p-4 sm:p-5">
                      <p className="text-[13px] font-bold text-[#0A1931]">
                        You have an interview in progress
                      </p>
                      <p className="mt-1 text-[12px] leading-5 text-[#5F6B80]">
                        Pick up where you left off. Your saved answers will be
                        there when you return.
                      </p>
                      <Link
                        href={`/student/interview/${offerData.openSessionId}`}
                        className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#5F4DB2] px-4 py-2.5 text-[12px] font-bold text-white transition-colors hover:bg-[#4A3E8F]"
                      >
                        Resume interview
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </div>
                  ) : hasPurchasedSession && hasPassedCheck ? (
                    <div className="rounded-xl border border-[#C9BEEB] bg-[#F8F5FB] p-4 sm:p-5">
                      <p className="text-[13px] font-bold text-[#0A1931]">
                        Your next session is ready
                      </p>
                      <p className="mt-1 text-[12px] leading-5 text-[#5F6B80]">
                        You have a purchased session available to start.
                      </p>
                      <button
                        type="button"
                        onClick={() => void begin()}
                        disabled={starting.isLoading}
                        className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#5F4DB2] px-4 py-2.5 text-[12px] font-bold text-white transition-colors hover:bg-[#4A3E8F] disabled:cursor-wait disabled:opacity-60"
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        {starting.isLoading ? "Starting…" : "Start interview"}
                      </button>
                    </div>
                  ) : hasPassedCheck ? (
                    <p role="status" className="rounded-xl bg-[#E6F1EA] p-3.5 text-sm font-semibold text-[#1F6B45]">
                      All device checks passed. You can continue to payment.
                    </p>
                  ) : (
                    <InterviewDeviceCheck scope={scope} onPassed={() => {
                      setRetesting(false);
                      setError(null);
                    }} />
                  )}

                  {!offerData?.openSessionId && hasPassedCheck && (
                    <button type="button" onClick={beginRetest} className="mt-3 text-sm font-semibold text-[#4A3E8F] underline">
                      Test device again
                    </button>
                  )}

                  {canBuy && offerData?.requiresAcknowledgement && (
                    <div className="mt-4">
                      <label
                        className={`flex cursor-pointer items-start gap-2.5 rounded-xl border bg-[#F7EFD6] p-3.5 text-[11px] leading-5 text-[#7A5C0E] ${
                          ackMissing ? "border-[#B42318]" : "border-[#E9D9A9]"
                        }`}
                      >
                        <input
                          ref={ackRef}
                          type="checkbox"
                          checked={acknowledged}
                          onChange={(event) => {
                            setAcknowledged(event.target.checked);
                            setAckMissing(false);
                          }}
                          aria-invalid={ackMissing}
                          aria-describedby={ackMissing ? "interview-ack-error" : undefined}
                          className="mt-1 accent-[#5F4DB2]"
                        />
                        I understand this session won’t change my Bharatpath Score.
                      </label>
                      {ackMissing && (
                        <p
                          id="interview-ack-error"
                          role="alert"
                          className="mt-1.5 text-[12px] font-semibold text-[#B42318]"
                        >
                          Tick this box to proceed.
                        </p>
                      )}
                    </div>
                  )}

                  {/* A narrow screen shows these beside the pinned button instead. */}
                  {canBuy && <div className="mt-4 hidden max-w-[300px] lg:block">{payButton}</div>}
                  <div className={canBuy ? "hidden lg:block" : undefined}>{checkoutNotes}</div>
                  <div className={canBuy ? "hidden max-w-[300px] lg:block" : "max-w-[300px]"}>
                    {checkHint}
                  </div>
                  {paymentComplete && (
                    <p
                      role="status"
                      className="mt-4 rounded-xl border border-[#B9D8C4] bg-[#E6F1EA] p-3.5 text-[12px] font-semibold text-[#1F6B45]"
                    >
                      Payment confirmed. Your interview session is ready.
                    </p>
                  )}
                </>
              )}
            </div>

            {!offSale && (
              <aside className="h-fit rounded-xl border border-[#E7E0D4] bg-[#FFFCF7] p-4 sm:p-5">
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#5F6B80]">
                    What we check
                  </p>
                  <div className="flex items-center gap-2 text-[11px] text-[#5F6B80]">
                    <Mic2 className="h-3.5 w-3.5 text-[#5F4DB2]" aria-hidden="true" />
                    Microphone access
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#5F6B80]">
                    <Wifi className="h-3.5 w-3.5 text-[#5F4DB2]" aria-hidden="true" />
                    Connection speed
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#5F6B80]">
                    <HardDrive
                      className="h-3.5 w-3.5 text-[#5F4DB2]"
                      aria-hidden="true"
                    />
                    Available storage
                  </div>
                </div>
              </aside>
            )}
          </div>
        </section>

        <section id="interview-history" className="scroll-mt-24 rounded-2xl border border-[#E7E0D4] bg-white p-5 shadow-[0_4px_20px_rgba(10,25,49,0.04)] sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0A1931]">
                Interview history
              </h2>
              <p className="mt-1 text-[11px] text-[#5F6B80]">
                Revisit your past sessions and feedback.
              </p>
            </div>
          </div>
          {givesWay(history) ? (
            <StudentErrorState
              error={history.error}
              title="Interview history could not be loaded"
              onRetry={() => void history.refetch()}
            />
          ) : history.isLoading ? (
            <div role="status" aria-label="Loading interview history" className="space-y-2">
              {[0, 1, 2].map((index) => <div key={index} className="rounded-xl border border-[#E7E0D4] p-3.5"><Skeleton width="48%" height={14} radius={6} /><Skeleton className="mt-2" width="28%" height={11} radius={5} /></div>)}
            </div>
          ) : history.data?.length ? (
            <div className="space-y-2">
              {history.data.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  disabled={!["READY", "FAILED"].includes(session.report_status)}
                  onClick={() => router.push(`/student/interview/${session.id}/feedback`)}
                  className="block w-full rounded-xl border border-[#E7E0D4] bg-white p-3.5 text-left transition-colors enabled:cursor-pointer enabled:hover:bg-[#FFFCF7] disabled:cursor-not-allowed disabled:bg-[#FAF8F3] disabled:opacity-70"
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[#3A4761]">
                      Session {session.session_number}
                      <span className="font-medium text-[#5F6B80]">
                        {" "}
                        · {session.question_set_title}
                      </span>
                    </span>
                    <span className="rounded-full bg-[#F1EAF7] px-2.5 py-1 text-[10px] font-semibold text-[#4A3E8F]">
                      {STATE_LABELS[session.state]}
                    </span>
                  </span>
                  <span className="mt-1 block text-[11px] text-[#5F6B80]">
                    {session.answers_stored}/{session.questions_asked} answers
                    {session.report_status === "READY" && " · View feedback"}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-[#E7E0D4] bg-[#FFFCF7] px-4 py-6 text-center text-[12px] text-[#5F6B80]">
              No interviews yet. Your completed sessions will appear here.
            </p>
          )}

          {selected && (
            <div className="mt-5 space-y-4 border-t border-[#F0EBDF] pt-5">
              <h3 className="text-[13px] font-semibold text-[#0A1931]">
                Session review
              </h3>
              {givesWay(recordings) ? (
                <StudentErrorState
                  error={recordings.error}
                  title="Recordings could not be loaded"
                />
              ) : recordings.isLoading ? (
                <div role="status" aria-label="Loading interview recordings" className="rounded-xl border border-[#E7E0D4] p-4"><Skeleton width="70%" height={13} radius={6} /><Skeleton className="mt-4" width="100%" height={44} radius={10} /></div>
              ) : recordings.data?.length ? (
                recordings.data.map((recording) => (
                  <div
                    key={recording.question_index}
                    className="rounded-xl border border-[#E7E0D4] p-4"
                  >
                    <p className="text-[12px] font-semibold text-[#3A4761]">
                      {recording.prompt}
                    </p>
                    <StudentAudioPlayer src={recording.url} label={`Answer ${recording.question_index + 1}`} className="mt-3" />
                    {recording.transcript && (
                      <p className="mt-3 text-[11px] leading-5 text-[#5F6B80]">
                        {recording.transcript}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-[12px] text-[#5F6B80]">
                  No recordings are available for this session.
                </p>
              )}

              {givesWay(report) ? (
                <StudentErrorState
                  error={report.error}
                  title="Session feedback could not be loaded"
                />
              ) : (
                <>
                  <h4 className="text-[12px] font-semibold text-[#3A4761]">
                    Feedback · {report.data?.status ?? "Loading"}
                  </h4>
                  {report.data?.dimensions.map((dimension) => (
                    <p
                      key={dimension.code}
                      className="text-[11px] leading-5 text-[#5F6B80]"
                    >
                      <b className="text-[#3A4761]">
                        {dimension.label}: {dimension.level}
                      </b>{" "}
                      · {dimension.what_good_looks_like}
                    </p>
                  ))}
                </>
              )}
            </div>
          )}
        </section>

        {canBuy && (
          <div
            data-sticky-cta
            className="sticky bottom-0 z-[31] -mx-4 -mb-4 border-t border-[#E7E0D4] bg-white px-4 pb-4 pt-3 shadow-[0_-8px_24px_rgba(10,25,49,0.08)] lg:hidden"
          >
            <div className="mx-auto max-w-[560px]">
              {payButton}
              {checkoutNotes}
              {checkHint}
            </div>
          </div>
        )}
      </div>
      {simulated ? (
        <SimulatedPaymentDialog
          paymentId={simulated.id}
          amountMinor={simulated.amountMinor}
          currency={simulated.currency}
          title="Single practice session"
          placement="bottom"
          checkoutContent={
            <p className="mt-3 text-xs text-[#64748b]">Inclusive of applicable taxes</p>
          }
          onComplete={async () => {
            await Promise.all([offer.refetch(), history.refetch()]);
            setPaymentComplete(true);
          }}
          onClose={() => setSimulated(null)}
        />
      ) : null}
    </StudentPage>
  );
}
