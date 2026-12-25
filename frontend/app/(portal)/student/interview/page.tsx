"use client";

import { AGREEMENT_WORDS, allowInterviewEntry } from "@/features/student/interview/privacy";
import { PrivacyStep } from "@/features/student/interview/privacy-step";
import { useAgree } from "@/features/student/interview/use-agreements";
import { ConfirmModal } from "@/components/ui";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CircleCheck,
  HardDrive,
  Mic2,
  Play,
  ShieldCheck,
  Sparkles,
  Video,
  Wifi,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/common/loading";

import { StudentAudioPlayer, StudentErrorState } from "@/features/student/components";
import { StudentPage } from "@/features/student/shell";
import { SimulatedPaymentDialog } from "@/components/billing/simulated-payment-dialog";
import { InterviewDeviceCheck } from "@/features/student/addons/interview-device-check";
import { interviewDeviceScope } from "@/features/student/addons/interview-device-probes";
import { LanguagePicker } from "@/features/student/interview/language-picker";
import type { InterviewLanguage } from "@/features/student/interview/languages";
import { ModeCards } from "@/features/student/interview/mode-cards";
import { givesWay } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";
import { useGetInterviewOfferQuery } from "@/store/student";
import {
  useCheckoutInterviewMutation,
  useCompleteInterviewMutation,
  useFinishInterviewEarlyMutation,
  useGetInterviewHistoryQuery,
  useGetInterviewRecordingsQuery,
  useGetInterviewReportQuery,
  useStartInterviewMutation,
  type InterviewMode,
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
  const offer = useGetInterviewOfferQuery(scope, { skip: !scope, refetchOnMountOrArgChange: true });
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
  const [picked, setPicked] = useState<InterviewMode | null>(null);
  const [pickedLanguage, setPickedLanguage] = useState<InterviewLanguage | null>(null);

  const [accepted, setAccepted] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [agree, saving] = useAgree();
  const [confirming, setConfirming] = useState(false);
  const [complete, completing] = useCompleteInterviewMutation();
  const [endEarly, ending] = useFinishInterviewEarlyMutation();
  const offerGone = givesWay(offer);
  const offerData = offerGone ? undefined : offer.data;
  const saved = offerData?.answersSaved;
  const total = offerData?.questionsTotal;
  const finishing = completing.isLoading || ending.isLoading;

  async function finishExisting() {
    const id = offerData?.openSessionId;
    if (!id || saved == null || !total || finishing) return;
    setConfirming(false);
    setError(null);
    try {
      if (saved === total) {
        await complete(id).unwrap();
        router.push(`/student/interview/${id}/feedback`);
      } else {
        await endEarly({ id, saved }).unwrap();
        setPicked(null);
        setResuming(false);
        setAccepted(false);
      }
    } catch (cause) {
      setError(cause);
      void offer.refetch();
    }
  }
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

  const audioPaidFor = offerData?.sessionsAvailable ?? 0;
  const videoPaidFor = offerData?.videoSessionsAvailable ?? 0;
  // Paid for with the camera, and video is off for now: it is worth an audio one.
  const videoAsAudio = !offerData?.video && audioPaidFor === 0 && videoPaidFor > 0;
  const available = {
    AUDIO: Boolean(offerData?.onSale || audioPaidFor || videoAsAudio),
    VIDEO: Boolean(offerData?.video),
  };
  const mode = picked && available[picked] ? picked : null;
  const language = pickedLanguage ?? offerData?.language;
  const choosing = Boolean(offerData && !scopeError && !offerData.openSessionId);
  const hasPurchasedSession = (videoAsAudio ? videoPaidFor : audioPaidFor) > 0;
  const priceOf = (minor: number | null | undefined) =>
    offerData && minor != null ? formatMinor(minor, offerData.currency) : null;
  const price = priceOf(offerData?.priceMinor);
  // A box ticked once is not shown again: the server says which were.
  const privacyAgreed = (format: InterviewMode) => Boolean(offerData?.agreements[`${format}_PRIVACY`]);
  const scoreTold = Boolean(offerData?.agreements.SCORE_NOTICE);
  const openFormat: InterviewMode = offerData?.openSessionMode === "AUDIO" ? "AUDIO" : "VIDEO";

  async function agreePrivacy(format: InterviewMode, goOn: () => void) {
    setError(null);
    try {
      await agree(`${format}_PRIVACY`, AGREEMENT_WORDS[`${format}_PRIVACY`]);
      goOn();
    } catch (cause) {
      setError(cause);
    }
  }

  /** The room comes straight after privacy; the device check and payment follow it there. */
  function openVideoSetup() {
    allowInterviewEntry("video");
    router.push("/student/interview/video");
  }

  function resume() {
    const id = offerData?.openSessionId;
    if (!id) return;
    allowInterviewEntry(id);
    router.push(`/student/interview/${id}`);
  }

  function handleActionError(actionError: unknown) {
    setError(actionError);
    if (typeof actionError === "object" && actionError && "data" in actionError &&
        (actionError.data as { code?: string } | null)?.code === "interview_device_check_required") {
      retest();
      void offer.refetch();
    }
  }

  async function buy() {
    if (!offerData || !mode || !accepted || !hasPassedCheck) return;
    const { requiresAcknowledgement } = offerData;
    setError(null);
    setPaymentPending(false);

    if (requiresAcknowledgement && !scoreTold && !acknowledged) {
      setAckMissing(true);
      ackRef.current?.focus({ preventScroll: true });
      ackRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    try {
      if (requiresAcknowledgement && !scoreTold) await agree("SCORE_NOTICE", AGREEMENT_WORDS.SCORE_NOTICE);
      const payment = await checkout({
        scope,
        acknowledge_no_score_increase: requiresAcknowledgement,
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
    if (!mode || !accepted || !hasPassedCheck) return;
    setError(null);
    try {
      const session = await start({
        scope,
        choice: videoAsAudio || language
          ? { mode: "AUDIO", ...(videoAsAudio && { use_video_purchase: true }), ...(language && { language }) }
          : undefined,
      }).unwrap();
      allowInterviewEntry(session.id);
      router.push(`/student/interview/${session.id}`);
    } catch (startError) {
      handleActionError(startError);
    }
  }

  function chooseMode(next: InterviewMode) {
    if (!choosing || !available[next] || next === mode || buying.isLoading || starting.isLoading) return;
    setError(null);
    if (next === "VIDEO" && privacyAgreed("VIDEO")) return openVideoSetup();
    setPicked(next);
    setAccepted(privacyAgreed(next));
    setAcknowledged(false);
    setAckMissing(false);
    setPaymentPending(false);
  }

  const paidRows = [
    { format: "AUDIO", count: audioPaidFor, title: "Audio interview", Icon: Mic2 },
    { format: "VIDEO", count: videoPaidFor, title: "Video interview", Icon: Video },
  ] as const;
  const pastSessions = history.data?.filter((session) => session.id !== offerData?.openSessionId);

  const canBuy = Boolean(
    choosing && mode && accepted && !hasPurchasedSession,
  );
  // Nothing to buy, and nothing already paid for.
  const offSale = choosing && !available.AUDIO && !available.VIDEO;

  if (offerData?.openSessionId && resuming) {
    return (
      <StudentPage>
        <PrivacyStep key={offerData.openSessionId} video={openFormat === "VIDEO"} busy={saving} error={error}
          onBack={() => { setResuming(false); setError(null); }}
          onContinue={() => agreePrivacy(openFormat, resume)} />
      </StudentPage>
    );
  }
  // Video never comes back to this page: its privacy step stays up until the room opens.
  if (choosing && mode && (mode === "VIDEO" || !accepted)) {
    return (
      <StudentPage>
        <PrivacyStep key={mode} video={mode === "VIDEO"} busy={saving} error={error}
          onBack={() => { setPicked(null); setError(null); }}
          onContinue={() => agreePrivacy(mode, mode === "VIDEO" ? openVideoSetup : () => setAccepted(true))} />
      </StudentPage>
    );
  }

  const payButton = (
    <button
      type="button"
      onClick={() => void buy()}
      disabled={buying.isLoading || saving || paymentPending || !hasPassedCheck}
      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#5F4DB2] px-4 py-3 text-[12px] font-bold text-white shadow-sm transition-colors hover:bg-[#4A3E8F] disabled:cursor-not-allowed disabled:bg-[#C9BEEB] disabled:text-[#4A3E8F]"
    >
      {buying.isLoading || saving ? "Opening secure checkout…" : "Proceed"}
      {!buying.isLoading && !saving && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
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
      <div className="space-y-6 pb-24">
        <section className="overflow-hidden rounded-2xl border border-[#E7E0D4] bg-white shadow-[0_8px_30px_rgba(10,25,49,0.06)]">
          <div className="bg-[linear-gradient(115deg,#F7F4EC_0%,#FFFCF7_62%,#F1EAF7_100%)] px-5 py-6 sm:px-7 sm:py-7">
            <div className="max-w-3xl">
              <span className="hidden items-center gap-1.5 rounded-full border border-[#C9BEEB] bg-white/80 px-3 py-1 text-[11px] font-bold text-[#4A3E8F] sm:inline-flex">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                PRACTICE AT YOUR PACE
              </span>
              <h2 className="text-xl font-semibold tracking-tight text-[#0A1931] sm:mt-3 sm:text-2xl">
                Get ready for your next interview
              </h2>
              <p className="mt-2 text-[13px] leading-6 text-[#5F6B80]">
                {offerData?.openSessionId
                  ? "Finish your current interview before choosing a new one."
                  : offSale ? "Practise with six questions, then review your feedback."
                  : "Choose a format, check your device and answer six questions. Review your feedback when you finish."}
              </p>
              {canBuy && price && !offerData?.video && (
                <p className="mt-2 text-[13px] font-bold text-[#4A3E8F]">
                  {price} per practice session
                </p>
              )}
            </div>
          </div>

          {offerData && !scopeError && (audioPaidFor > 0 || videoPaidFor > 0) && (
            <ul aria-label="Paid interviews" className="space-y-3 px-5 pt-5 lg:px-7">
              {paidRows.map(({ format, count, title, Icon }) => {
                if (!count) return null;
                const fallback = format === "VIDEO" && videoAsAudio;
                const target = fallback ? "AUDIO" : format;
                const status = offerData.openSessionId ? "Available after your current interview"
                  : !available[target] ? "Currently unavailable"
                  : mode === target ? "Setting up" : null;
                return (
                  <li key={format} className="flex flex-wrap items-center gap-3 rounded-xl border border-[#C5DFCF] bg-[#F5FBF7] p-4 sm:gap-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#E6F1EA] text-[#1F6B45]">
                      <Icon size={20} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 basis-48">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h3 className="text-[15px] font-semibold text-[#0A1931]">{title}</h3>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F6B45]">
                          <CircleCheck size={15} aria-hidden /> Payment confirmed
                        </span>
                      </div>
                      <p className="mt-1 text-[13px] text-[#3A4761]">
                        {count === 1 ? "1 session" : `${count} sessions`} · Not started
                        {fallback && " · Video is unavailable. You can use this purchase for audio."}
                      </p>
                    </div>
                    {status ? (
                      <span className="text-[13px] font-medium text-[#3A4761]">{status}</span>
                    ) : (
                      <button type="button" disabled={buying.isLoading || starting.isLoading}
                        onClick={() => chooseMode(target)}
                        className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#5F4DB2] px-5 py-2 text-sm font-semibold text-white hover:bg-[#4A3E8F] disabled:opacity-60 sm:w-auto">
                        {fallback ? "Use for audio" : format === "VIDEO" ? "Set up video" : "Set up audio"}
                        <ArrowRight size={16} aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {offSale && (
            <p className="p-5 text-[13px] leading-6 text-[#3A4761] lg:p-7">
              New interview sessions are not available right now.
            </p>
          )}

          {choosing && offerData && !offSale && (
            <div className="p-5 lg:p-7">
              <ModeCards
                value={mode}
                available={available}
                busy={buying.isLoading || starting.isLoading}
                prices={{
                  AUDIO: videoAsAudio ? "Use video credit" : audioPaidFor > 0 ? "Paid for" : price ?? "—",
                  VIDEO: videoPaidFor > 0 ? "Paid for" : priceOf(offerData.video?.priceMinor) ?? "—",
                }}
                onChange={chooseMode}
              />
            </div>
          )}

          {(!choosing || (mode && accepted)) && (
            <div className={`grid gap-5 p-5 lg:p-7 ${choosing ? "pt-0 lg:grid-cols-[minmax(0,1fr)_300px] lg:pt-0" : ""}`}>
              <div className="min-w-0">
                <div className="mb-4 flex items-center gap-2">
                  <ShieldCheck
                    className="h-4 w-4 text-[#5F4DB2]"
                    aria-hidden="true"
                  />
                  <h3 className="text-[14px] font-semibold text-[#0A1931]">
                    {offerData?.openSessionId ? "Your current interview" : !choosing ? "Before you begin" : "Audio interview setup"}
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
                ) : (
                  <>
                    {offerData?.openSessionId ? (
                      <div className="rounded-xl border border-[#C9BEEB] bg-[#F8F5FB] p-4 sm:p-5">
                        <p className="text-[13px] font-bold text-[#0A1931]">
                          {offerData.openSessionMode === "VIDEO" ? "Video interview" : offerData.openSessionMode === "AUDIO" ? "Audio interview" : "Mock interview"} · In progress
                          <span className="ml-2 inline-flex items-center gap-1 text-xs font-semibold text-[#1F6B45]">
                            <CircleCheck size={14} aria-hidden /> Payment confirmed
                          </span>
                        </p>
                        <p className="mt-1 text-[12px] leading-5 text-[#5F6B80]">
                          {saved != null && total ? `${saved} of ${total} questions answered and saved` : "Continue your saved session."}
                        </p>
                        <button type="button" disabled={finishing} onClick={() => (privacyAgreed(openFormat) ? resume() : setResuming(true))}
                          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#5F4DB2] px-4 py-2.5 text-sm font-bold text-white">
                          Continue interview <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                        {saved != null && total && (
                          <button type="button" disabled={finishing} className="mt-4 px-4 py-2.5 text-sm font-semibold text-[#4A3E8F] underline"
                            onClick={() => saved === total ? void finishExisting() : setConfirming(true)}>Finish interview</button>
                        )}
                        <ConfirmModal open={confirming} variant="student" title="Finish this interview early?"
                          description={`${saved} of ${total} answers saved. This ends your paid attempt. You cannot continue later and will receive no report or score credit.`}
                          confirmLabel="Finish interview" cancelLabel="Cancel" onConfirm={() => void finishExisting()} onClose={() => setConfirming(false)} />
                      </div>
                    ) : (
                      language && <LanguagePicker className="mb-5" value={language}
                        busy={buying.isLoading || starting.isLoading} onChange={setPickedLanguage} />
                    )}
                    {offerData?.openSessionId ? null : hasPurchasedSession && hasPassedCheck ? (
                      <div className="rounded-xl border border-[#C9BEEB] bg-[#F8F5FB] p-4 sm:p-5">
                        <p className="text-[13px] font-bold text-[#0A1931]">
                          Your next session is ready
                        </p>
                        <p className="mt-1 text-[12px] leading-5 text-[#5F6B80]">
                          {videoAsAudio
                            ? "Starting this audio interview will use one paid video session."
                            : "You have a purchased session available to start."}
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

                    {canBuy && offerData?.requiresAcknowledgement && scoreTold && (
                      <p className="mt-4 text-[12px] leading-5 text-[#5F6B80]">
                        This session won’t change your Bharatpath Score.
                      </p>
                    )}
                    {canBuy && offerData?.requiresAcknowledgement && !scoreTold && (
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
                  </>
                )}
              </div>

              {choosing && (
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
          )}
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
          ) : pastSessions?.length ? (
            <div className="space-y-2">
              {pastSessions.map((session) => (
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
                        · {session.mode === "VIDEO" ? "Video · " : ""}{session.question_set_title}
                      </span>
                    </span>
                    <span className="rounded-full bg-[#F1EAF7] px-2.5 py-1 text-[10px] font-semibold text-[#4A3E8F]">
                      {STATE_LABELS[session.state]}
                    </span>
                  </span>
                  <span className="mt-1 block text-[11px] text-[#5F6B80]">
                    {session.answers_stored}/{total ?? session.questions_asked} answers
                    {session.report_status === "READY" && " · View feedback"}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-[#E7E0D4] bg-[#FFFCF7] px-4 py-6 text-center text-[12px] text-[#5F6B80]">
              Your past interviews will appear here.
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
          }}
          onClose={() => setSimulated(null)}
        />
      ) : null}
    </StudentPage>
  );
}
