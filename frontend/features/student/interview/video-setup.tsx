"use client";

/**
 * Before a video interview (2026-12-23). The room comes straight after privacy.
 * Then only what is still needed: the device check, the boxes not ticked yet,
 * payment, and last a look at yourself in the frame. Payment is verified before
 * the camera opens.
 *
 * The consent text is the server's (`GET /video-consent`) and its version goes
 * back with the checkout and the start: new wording means agreeing again. No box
 * is ticked beforehand, and one ticked for an earlier interview is not shown
 * again (the client, 2026-12-24).
 *
 * While framing, pictures are looked at in the browser and dropped. None is
 * sent. The phone app has the same steps
 * (mobile-app/screens/interview/VideoSetupScreen.tsx).
 */
import { Armchair, Eye, Image as Backdrop, ShieldCheck, Shirt, Sun, UserRound, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { SimulatedPaymentDialog } from "@/components/billing/simulated-payment-dialog";
import { Skeleton } from "@/components/common/loading";
import { InterviewDeviceCheck } from "@/features/student/addons/interview-device-check";
import { interviewDeviceScope } from "@/features/student/addons/interview-device-probes";
import { PillButton, StudentErrorState } from "@/features/student/components";
import { StudentPage } from "@/features/student/shell";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
import { useGetInterviewOfferQuery } from "@/store/student";
import {
  useCheckoutInterviewMutation,
  useGetVideoConsentQuery,
  useStartInterviewMutation,
} from "@/store/student/learning.api";

import { AGREEMENT_WORDS, allowInterviewEntry } from "./privacy";
import { TIP_TEXT } from "./camera-checks";
import { CameraFrame, CameraStage } from "./camera-stage";
import { SetupActions, SetupLayout } from "./setup-layout";
import { FramingPicture } from "./framing-picture";
import { LanguagePicker } from "./language-picker";
import type { InterviewLanguage } from "./languages";
import { GlassBrand, GlassButton, GlassChip, GlassPanel, TipsSwitch } from "./glass";
import { LiveChecksPanel, LiveChecksRow } from "./live-checks";
import { useAgree } from "./use-agreements";
import { useCamera } from "./use-camera";
import { goFullScreen, leaveFullScreen } from "./use-full-screen";
import { useLiveCamera, useLiveTipsSwitch } from "./use-live-camera";

const READY: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Sun, title: "Light", body: "Face a window or lamp so your face is evenly lit." },
  { icon: Backdrop, title: "Background", body: "Choose a plain wall or a tidy corner." },
  { icon: Armchair, title: "Posture", body: "Sit upright in a chair with your shoulders relaxed." },
  { icon: Eye, title: "Eye contact", body: "Look at the lens as you speak. The question sits just below it." },
  { icon: Shirt, title: "Clothes", body: "Dress as you would for the real interview." },
  { icon: UserRound, title: "Just you", body: "Find a quiet room where you can sit alone without interruptions." },
];

const SCORE_LINE = "I understand this session won’t change my Bharatpath Score.";

type Step = "ready" | "device" | "agree" | "frame";
const STEP_NAMES: Record<Step, string> = { ready: "Room", device: "Device", agree: "Consent", frame: "Preview" };
/** What this student still has to do, settled when the page opens so no step vanishes on the way. */
type Plan = { device: boolean; terms: boolean; score: boolean };
type Payment = { id: string; amountMinor: number; currency: string };

export function VideoSetup() {
  const router = useRouter();
  const [scope, setScope] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const offer = useGetInterviewOfferQuery(scope, { skip: !scope, refetchOnMountOrArgChange: true });
  const consent = useGetVideoConsentQuery(undefined, { skip: !plan?.terms });
  const [agree] = useAgree();
  const [checkout] = useCheckoutInterviewMutation();
  const [startInterview] = useStartInterviewMutation();
  const [step, setStep] = useState<Step>("ready");
  const [picked, setPicked] = useState<InterviewLanguage | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [missing, setMissing] = useState(false);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The interview is opening: nothing here may change under the student.
  const [leaving, setLeaving] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);

  // This browser's own id, which its device check is kept under.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setScope(interviewDeviceScope());
      } catch {
        router.replace("/student/interview");
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [router]);

  const offered = offer.data;
  const paidFor = (offered?.videoSessionsAvailable ?? 0) > 0;
  const language = picked ?? offered?.language;
  const openId = offered?.openSessionId;
  const unavailable = Boolean(offered && (!offered.video || openId));
  useEffect(() => {
    if (unavailable && !leaving) router.replace("/student/interview");
  }, [leaving, router, unavailable]);

  if (!plan && offered && !offer.isFetching) {
    setPlan({
      device: !offered.deviceCheckPassed,
      terms: !offered.agreements.VIDEO_RECORDING,
      score: offered.requiresAcknowledgement && !offered.agreements.SCORE_NOTICE && !paidFor,
    });
  }

  const terms = plan?.terms ? consent.data : undefined;
  const termsVersion = plan?.terms ? terms?.version : offered?.agreements.VIDEO_RECORDING;
  const boxes = [...(terms?.confirmations ?? []), ...(plan?.score ? [SCORE_LINE] : [])];
  const agreed = Boolean(termsVersion) && boxes.every((line) => ticked.includes(line));
  // Told now or before. The server is never told so when the student was not.
  const scoreTold = Boolean(plan?.score || offered?.agreements.SCORE_NOTICE);
  const price = offered?.video?.priceMinor == null ? "" : ` ${new Intl.NumberFormat("en-IN", {
    style: "currency", currency: offered.currency, minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(offered.video.priceMinor / 100)}`;

  const steps: Step[] = ["ready", ...(plan?.device ? ["device" as const] : []),
    ...(plan?.terms || plan?.score ? ["agree" as const] : []), "frame"];
  const beforeCamera = steps[steps.length - 2];

  const goTo = (next: Step) => {
    setError("");
    setMissing(false);
    setStep(next);
    document.getElementById("interview-setup")?.scrollIntoView({ block: "start" });
  };

  const askAgain = (what: Partial<Plan>, next: Step) => {
    setPlan((now) => ({ device: false, terms: false, score: false, ...now, ...what }));
    setStep(next);
  };

  const failed = (cause: unknown, fallback: string) => {
    const code = getApiErrorCode(cause);
    if (code === "interview_device_check_required") {
      askAgain({ device: true }, "device");
      void offer.refetch();
    } else if (code === "interview_no_score_increase_unacknowledged") {
      askAgain({ score: true }, "agree");
    } else if (code === "interview_video_consent_required" || code === "interview_agreement_changed") {
      setTicked([]);
      askAgain({ terms: true }, "agree");
      if (plan?.terms) void consent.refetch();
    }
    setError(getApiErrorMessage(cause, fallback));
  };

  const start = async () => {
    if (!termsVersion || !agreed || !paidFor || busy) return;
    // Now, while this is still the student's own press. The interview page asks
    // again if the browser says no.
    void goFullScreen();
    setBusy(true);
    setLeaving(true);
    setError("");
    try {
      const session = await startInterview({ scope, choice: { mode: "VIDEO", consent_version: termsVersion, ...(language && { language }) } }).unwrap();
      allowInterviewEntry(session.id);
      router.replace(`/student/interview/${session.id}`);
    } catch (cause) {
      setLeaving(false);
      leaveFullScreen();
      failed(cause, "Could not start the interview. Your payment is safe, so try again.");
      setBusy(false);
    }
  };

  const pay = async (consentVersion: string) => {
    const made = await checkout({
      scope, acknowledge_no_score_increase: scoreTold, mode: "VIDEO", consent_version: consentVersion,
    }).unwrap();
    if (!made.redirect_url) {
      setError("Checkout was created, but no payment page was returned. You have not paid. Please contact support before trying again.");
    } else if (new URL(made.redirect_url).hostname === "stub-payments.invalid") {
      setPayment({ id: made.payment_id, amountMinor: made.amount_minor, currency: made.currency });
    } else {
      window.location.assign(made.redirect_url);
    }
  };

  const proceed = async () => {
    const next = steps[steps.indexOf(step) + 1];
    if (step === "agree" && !agreed) return setMissing(true);
    if (next !== "frame") return goTo(next);
    if (busy) return;
    // Withdrawn since this page opened.
    if (!termsVersion) return askAgain({ terms: true }, "agree");
    setBusy(true);
    setError("");
    try {
      // Saved as the student goes ahead, and not shown again after this interview.
      if (step === "agree" && plan?.terms) await agree("VIDEO_RECORDING", termsVersion);
      if (step === "agree" && plan?.score) await agree("SCORE_NOTICE", AGREEMENT_WORDS.SCORE_NOTICE);
      if (paidFor) goTo("frame");
      else if (checkingPayment) await offer.refetch();
      else await pay(termsVersion);
    } catch (cause) {
      failed(cause, "Could not go on. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (step === "frame" && (leaving || (paidFor && agreed && !unavailable))) {
    return <Framing busy={busy} error={error} action="Start interview"
      onAction={() => void start()} onBack={() => goTo(beforeCamera)} />;
  }

  const here = step === "frame" ? beforeCamera : step;
  const last = plan !== null && here === beforeCamera;
  const deviceReady = Boolean(offered?.deviceCheckPassed);
  const blocked = !plan || !offered || busy || offer.isFetching || offer.isError || unavailable ||
    (here === "device" && !deviceReady) || (here === "agree" && plan.terms && !terms);
  return (
    <StudentPage>
      <SetupLayout video steps={steps.map((one) => STEP_NAMES[one])} current={steps.indexOf(here)}
        onBack={() => (here === "ready" ? router.push("/student/interview") : goTo(steps[steps.indexOf(here) - 1]))}>
        <div>
          <h1 id="setup-title" className="text-2xl font-semibold tracking-tight">
            {here === "ready" ? "Get your room ready" : here === "device" ? "Check your device"
              : plan?.terms ? "What you are agreeing to" : "Before you pay"}
          </h1>
          {here === "device" ? (
            <div className="mt-5">
              {deviceReady ? (
                <p role="status" className="rounded-xl bg-[#E6F1EA] p-3.5 text-sm font-semibold text-[#1F6B45]">All device checks passed.</p>
              ) : (
                <InterviewDeviceCheck scope={scope} onPassed={() => setError("")} />
              )}
            </div>
          ) : here === "agree" ? (
            !plan?.terms ? (
              <p className="mt-5 text-sm leading-[22px] text-[#3A4761]">
                Mock interviews don’t change your Bharatpath Score. You still get the full feedback report.
              </p>
            ) : terms ? (
              <ul className="mt-5 space-y-3 text-sm leading-[22px] text-[#3A4761]">
                {terms.statements.map((line) => (
                  <li key={line} className="flex items-start gap-3">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-[#5F4DB2]" />
                    {line}
                  </li>
                ))}
              </ul>
            ) : consent.isError ? (
              <StudentErrorState className="mt-5" error={consent.error} title="The terms could not be loaded" onRetry={() => void consent.refetch()} />
            ) : (
              <div role="status" aria-label="Loading the terms" className="mt-5 space-y-3">
                {[92, 84, 96, 70].map((width) => <Skeleton key={width} width={`${width}%`} height={16} radius={7} />)}
              </div>
            )
          ) : (
            <>
              <p className="mt-2 text-sm leading-[22px] text-[#3A4761]">
                You’ll have up to 2 minutes for each of six questions in full screen. You are recorded while you answer.
              </p>
              {language && <LanguagePicker className="mt-5" value={language} busy={busy} onChange={setPicked} />}
              <ul className="mt-5 grid gap-x-5 gap-y-5 border-t border-[#E7E0D4] pt-5 sm:grid-cols-2">
                {READY.map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#F1EAF7] text-[#5F4DB2]">
                      <Icon size={19} aria-hidden />
                    </span>
                    <div>
                      <h2 className="text-[15px] font-semibold">{title}</h2>
                      <p className="mt-1 text-sm leading-5 text-[#3A4761]">{body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <SetupActions>
          {here === "agree" ? (
            <>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <ShieldCheck size={20} className="text-[#5F4DB2]" aria-hidden /> Your agreement
              </h2>
              <div className="mt-4 space-y-3">
                {boxes.map((line) => (
                  <Tick key={line} label={line} on={ticked.includes(line)} missing={missing && !ticked.includes(line)}
                    onChange={(on) => {
                      setTicked((now) => (on ? [...now, line] : now.filter((x) => x !== line)));
                      setMissing(false);
                    }} />
                ))}
              </div>
              {missing && !agreed && (
                <p role="alert" className="mt-3 text-sm font-semibold text-[#B42318]">
                  {boxes.length === 1 ? "Tick the box to continue." : "Tick every box to continue."}
                </p>
              )}
            </>
          ) : here === "device" ? (
            <>
              <h2 className="text-base font-semibold">Sound and connection</h2>
              <p className="mt-1 text-sm leading-[21px] text-[#3A4761]">
                Finish these checks now, so nothing interrupts your interview.
              </p>
            </>
          ) : (
            <>
              <FramingPicture className="mx-auto w-full max-w-[280px]" />
              <h2 className="mt-4 text-base font-semibold">Framing</h2>
              <p className="mt-1 text-sm leading-[21px] text-[#3A4761]">
                Place the camera at eye level, about an arm’s length away. Keep your face and shoulders in view.
              </p>
            </>
          )}
          <PillButton className="mt-5 w-full !py-3" disabled={blocked} onClick={() => void proceed()}>
            {last ? (paidFor ? "Turn on the camera" : checkingPayment ? "Check payment" : `Pay${price} to continue`)
              : here === "ready" ? "I am ready" : "Continue"}
          </PillButton>
          {last && (
            <p role="status" className="mt-3 text-center text-[13px] leading-5 text-[#5F6B80]">
              {paidFor ? "Payment confirmed. You can now preview your camera."
                : checkingPayment ? "Waiting for payment confirmation. Do not pay again."
                : "Payment is required before the camera preview."}
            </p>
          )}
          {last && !paidFor && offered?.requiresAcknowledgement && !plan.score && (
            <p className="mt-1 text-balance text-center text-[13px] leading-5 text-[#5F6B80]">This session won’t change your Bharatpath Score.</p>
          )}
          {error && <StudentErrorState variant="inline" message={error} className="mt-4" />}
          {offer.isError && <StudentErrorState className="mt-4" error={offer.error} title="Interview details could not be loaded" onRetry={() => void offer.refetch()} />}
        </SetupActions>
      </SetupLayout>
      {payment && (
        <SimulatedPaymentDialog
          paymentId={payment.id}
          amountMinor={payment.amountMinor}
          currency={payment.currency}
          title="Single video interview"
          placement="bottom"
          checkoutContent={<p className="mt-3 text-xs text-[#64748b]">Inclusive of applicable taxes</p>}
          onComplete={async () => {
            setCheckingPayment(true);
            await offer.refetch();
          }}
          onClose={() => setPayment(null)}
        />
      )}
    </StudentPage>
  );
}

function Tick({ label, on, missing = false, onChange }: {
  label: string;
  on: boolean;
  missing?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border bg-white px-3 py-3 text-sm font-medium leading-[21px] text-[#0A1931] ${
      missing ? "border-[#B42318]" : on ? "border-[#5F4DB2]" : "border-[#E3DCF3] hover:border-[#C9BEEB]"
    }`}>
      <input type="checkbox" checked={on} aria-invalid={missing} onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-[18px] shrink-0 cursor-pointer accent-[#5F4DB2]" />
      {label}
    </label>
  );
}

/** A look at yourself, with the same checks as the interview. */
function Framing({ busy, error, action, onAction, onBack }: {
  busy: boolean;
  error: string;
  action: string;
  onAction: () => void;
  onBack: () => void;
}) {
  const camera = useCamera();
  const [tipsOn, setTipsOn] = useLiveTipsSwitch();
  const { view } = useLiveCamera(camera.video, {
    running: camera.state === "on" ? "look" : null,
    // No picture is kept here.
    everyMs: 0,
    maxPhotos: 0,
    maxBytes: 0,
  });
  const fix = view.camera !== "on" || view.problems.length > 0;
  const advice =
    view.camera === "covered" ? "Something is covering the camera."
    : view.camera === "off" ? "Waiting for the camera."
    : view.problems.length ? TIP_TEXT[view.problems[0]]
    : view.faceChecksUnavailable ? "Live face checks unavailable. Centre your face and shoulders in the frame."
    : view.checks.some((check) => check.state === "ok") ? "You look ready. Stay just like this."
    : "Sit so your face and shoulders are inside the corners.";

  return (
    <CameraStage label="Check how you look" camera={camera} onBack={onBack}>
      <div className="flex items-center gap-3">
        <GlassBrand />
        <GlassPanel role="status" className="mx-auto w-full max-w-[560px] rounded-[22px] px-5 py-3 text-center text-[15px] font-medium leading-[21px] sm:text-[17px] sm:leading-6">
          {advice}
        </GlassPanel>
        <GlassChip aria-label="Go back" onClick={onBack} className="w-11"><X size={18} aria-hidden="true" /></GlassChip>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <CameraFrame fix={fix} />
        <div className="absolute right-0 top-1/2 hidden w-[248px] -translate-y-1/2 lg:block">
          <LiveChecksPanel checks={view.checks} />
        </div>
      </div>
      <GlassPanel className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5 rounded-[26px] p-4 sm:p-5">
        <LiveChecksRow checks={view.checks} className="border-b border-white/15 pb-3.5 lg:hidden" />
        <div className="flex items-center gap-4">
          <div className="flex-1">
            <p className="text-[15px] font-semibold leading-5">Live tips</p>
            <p className="mt-0.5 text-[13px] leading-[18px] text-white/80">A short tip every minute or two while you answer.</p>
          </div>
          <TipsSwitch on={tipsOn} onChange={setTipsOn} />
        </div>
        {error && <p role="alert" className="text-[14px] font-medium leading-5 text-[#FFB4AC]">{error}</p>}
        <GlassButton busy={busy} onClick={onAction}>{action}</GlassButton>
        <p className="text-center text-[12px] leading-4 text-white/80">Preview checks stay on your device and are discarded.</p>
      </GlassPanel>
    </CameraStage>
  );
}
