"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { AccountDestinationLoading } from "@/components/common/account-destination-loading";
import { PORTAL_TYPES } from "@/config/portal";
import { authService } from "@/features/auth/services/auth.service";
import type { LoginResponse } from "@/features/auth/types";
import { useLazyGetCareerProfileQuery, useSaveCareerProfileMutation } from "@/features/student/profile/career-api";
import { useStudentLogout } from "@/features/student/shell/use-student-logout";
import { getApiErrorStatus, givesWay } from "@/lib/api/error-message";
import { claimSignUp, clearSignUp, type SignUpTyped } from "@/lib/auth/kept-sign-up";
import { captureInvite, initialInvite } from "@/lib/auth/referral";
import { baseApi } from "@/store/api/base-api";
import { notificationApi } from "@/store/api/notification-api";
import { setUser } from "@/store/common/slices/auth.slice";
import { setTenant } from "@/store/common/slices/tenant.slice";
import { useAppDispatch } from "@/store/hooks";
import { useUpdateStudentNameMutation } from "@/store/student";
import { useLazyGetOnboardingStateQuery, type OnboardingState } from "@/store/student/onboarding.api";
import { studentApi } from "@/store/student/student.api";

import type { CountedStep } from "../constants";
import { resumeStep, stepFor, type ResumeStep } from "../onboarding-step";
import { getRevealMark, setRevealMark } from "../reveal-mark";
import { useBrowserBack } from "../use-browser-back";
import { readAccountDraft } from "./account-draft";
import { AccountStep } from "./account-steps";
import { CommentsStep } from "./comments-step";
import { CouldNotLoad } from "./could-not-load";
import { FirstScoreStep } from "./first-score-step";
import { NotificationsStep } from "./notifications-step";
import { PlansStep } from "./plans-step";
import { ReadingStep } from "./reading-step";
import { ResumeFlowStep } from "./resume-flow-step";
import { ScoringStep } from "./scoring-step";
import { SignupFrame, TrustAside } from "./ui";
import { WelcomeFrame } from "./welcome-frame";
import { YourResumeStep } from "./your-resume-step";

type Step =
  | "opening" | "could-not-load" | "account"
  | ResumeStep | "reading"
  // The browser's own pages, between two answers of the server.
  | "comments" | "plans" | "scoring" | "score" | "notifications";

/** Which of the four steps a page belongs to. The ones after paying belong to none. */
const COUNTED: Partial<Record<Step, CountedStep>> = {
  "your-resume": "resume",
  quick: "resume",
  reading: "resume",
  "check-details": "check",
  comments: "check",
  plans: "payment",
};

type Source = { file: File } | { text: string };

/** Back in the browser does what Back on the page does. */
function BrowserBack({ onBack }: Readonly<{ onBack: () => void }>) {
  useBrowserBack(onBack);
  return null;
}

/**
 * Sign-up: the account, the resume, the check, the comments, the plans, the
 * score. The server says where a student is (`GET /candidate/onboarding`), so a
 * reload or another device opens the same page. The app's `app/index.tsx` has
 * the same rules.
 */
export function StudentSignup() {
  const router = useRouter();
  const params = useSearchParams();
  const dispatch = useAppDispatch();
  const logOut = useStudentLogout();
  const [askState] = useLazyGetOnboardingStateQuery();
  const [askCareer] = useLazyGetCareerProfileQuery();
  const [askScore] = studentApi.endpoints.getStudentScore.useLazyQuery();
  const [saveName] = useUpdateStudentNameMutation();
  const [saveCareer] = useSaveCareerProfileMutation();

  const [step, setStep] = useState<Step>("opening");
  /** The server's last answer about this student. */
  const [state, setState] = useState<OnboardingState | null>(null);
  const [versionId, setVersionId] = useState<string>();
  const [source, setSource] = useState<Source | null>(null);
  /** Which part the resume pages are on: the five questions lead to the check by themselves. */
  const [part, setPart] = useState<"quick" | "check-details" | null>(null);
  /** They came from Home, and go back there. Somebody signing up may have access before they are done, through a college. */
  const [member, setMember] = useState(false);
  /** Each new file or text is read from the start. */
  const [reading, setReading] = useState(0);
  /** Nothing to be shown first: they came by a friend's link, or have started typing. */
  const [straight, setStraight] = useState(false);
  const person = useRef<{ id: string; email: string } | null>(null);
  const opened = useRef(false);

  const go = (next: Step) => {
    setStep(next);
    setPart(null);
    window.scrollTo({ top: 0 });
  };
  const goHome = () => router.replace("/student");

  /** Where the server says this student is. */
  const follow = (answer: OnboardingState) => {
    setState(answer);
    const next = stepFor(answer);
    if (next === "home") goHome();
    else go(next === "subscribe" ? "plans" : next);
  };

  /** Their resume is settled: the plans, or their first score when they have access already. */
  const goOn = async (answer: OnboardingState) => {
    if (answer.next_step !== "HOME" || !answer.has_access) { follow(answer); return; }
    setState(answer);
    // No answer about a score is not a first score: Home finds out.
    const scored = await askScore(undefined, false).unwrap().then((score) => score.value !== null, () => true);
    if (scored) { goHome(); return; }
    // Approving it was also asking for the score: their first, so it is shown to them once.
    setRevealMark(person.current?.id, "waiting");
    go("scoring");
  };

  /** Saves what was typed on Create your account, now that there is an account to save it to. */
  const saveTyped = async ({ fullName, phone }: SignUpTyped) => {
    if (fullName) await saveName(fullName).unwrap();
    const { details } = await askCareer(undefined, false).unwrap();
    if (phone && !details.phone) await saveCareer({ details: { ...details, phone }, resume_version_id: null, complete: false }).unwrap();
  };

  const enter = (identity: LoginResponse, email = "") => {
    person.current = { id: identity.user.id, email: identity.user.email || email };
    dispatch(setUser({
      ...identity.user,
      backendRole: identity.backendRole,
      email: identity.user.email || email,
      name: identity.user.name || email,
    }));
    dispatch(setTenant({ portal: PORTAL_TYPES.STUDENT, tenantId: null, tenantSlug: null, tenantName: null }));
  };

  /** A signed-in student: what they typed first, then wherever the server says they are. */
  const openAccount = async () => {
    try {
      // With no address to compare, what was typed is left for the next visit.
      const typed = person.current?.email ? claimSignUp(person.current.email) : null;
      if (typed) {
        await saveTyped(typed);
        clearSignUp();
      }
      const answer = await askState(undefined, false).unwrap();
      setMember(answer.next_step === "HOME");
      setSource(null);
      setVersionId(answer.review_version_id ?? undefined);
      // "Add your resume" on Home, for a member with none saved.
      if (answer.next_step === "HOME" && params.get("step") === "resume" && answer.resume_state !== "SAVED") {
        setState(answer);
        go(resumeStep(answer));
      } else if (answer.next_step === "HOME" && params.get("step") === "score" && getRevealMark(person.current?.id ?? "") === "waiting") {
        // Their first score came while they were on Home.
        setState(answer);
        go("score");
      } else follow(answer);
    } catch (error) {
      if (getApiErrorStatus(error) === 401) router.replace("/login?as=student");
      else setStep("could-not-load");
    }
  };

  const open = async () => {
    captureInvite();
    let identity: LoginResponse;
    try {
      identity = await authService.me();
    } catch (error) {
      if (!givesWay({ currentData: null, error })) {
        // With no answer the sign-in may still be good: never ask for a second account.
        setStep("could-not-load");
        return;
      }
      showForm();
      return;
    }
    if (identity.backendRole !== "CANDIDATE") { showForm(); return; }
    enter(identity);
    await openAccount();
  };

  const showForm = () => {
    const draft = readAccountDraft();
    setStraight(Boolean(initialInvite() || draft.fullName || draft.email || draft.phone));
    setStep("account");
  };

  useEffect(() => {
    // React runs this twice while developing, and what was typed is saved once.
    if (opened.current) return;
    opened.current = true;
    void Promise.resolve().then(open);
    // Once, when the page opens. "Try again" asks by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const read = (given: Source) => {
    setSource(given);
    setVersionId(undefined);
    setReading((count) => count + 1);
    go("reading");
  };
  /** Back to Your resume, with nothing kept that would bring the file back. */
  const withoutCv = () => {
    setSource(null);
    setVersionId(undefined);
    go("your-resume");
  };
  /** The server is asked again, so the page knows what is waiting behind it. */
  const backToYourResume = () => {
    go("your-resume");
    void askState(undefined, false).unwrap().then(setState, () => undefined);
  };
  /** In a tab of its own: this page is still open behind it, with one more after it. */
  const share = () => { window.open("/student/score/share", "_blank", "noopener"); };
  const toCheck = () => go("check-details");

  if (step === "opening") return <AccountDestinationLoading />;

  if (step === "could-not-load") {
    return (
      <CouldNotLoad
        onRetry={() => { setStep("opening"); void open(); }}
        onLogOut={() => void logOut()}
      />
    );
  }

  if (step === "account") {
    return (
      <WelcomeFrame
        form={straight || params.get("step") === "signup"}
        // An entry of its own, so that Back in the browser returns to the slides.
        onCreate={() => router.push("/signup/student?step=signup")}
      >
        <AccountStep
          onBack={() => { setStraight(false); router.replace("/signup/student"); }}
          onSignedUp={async (session, email) => {
            // Somebody else may have been signed in on this browser.
            dispatch(baseApi.util.resetApiState());
            dispatch(notificationApi.util.resetApiState());
            enter(session, email);
            await openAccount();
          }}
        />
      </WelcomeFrame>
    );
  }

  // Theirs to leave by: a member came from Home, where Log out is.
  const frame = (content: ReactNode, wide = false) => (
    <SignupFrame step={member ? undefined : COUNTED[part ?? step]} counted={(part ?? step) !== "quick"} wide={wide} aside={step === "plans" && <TrustAside />} onSignOut={member ? undefined : () => void logOut()}>
      {content}
    </SignupFrame>
  );

  switch (step) {
    case "your-resume": {
      const waiting = state?.resume_state === "WAITING" && !state.quick_step;
      return frame(
        <YourResumeStep
          member={member}
          appliedYesterday={state?.applications_yesterday}
          onBack={member ? goHome : waiting ? toCheck : undefined}
          onBuild={() => go("quick")}
          onUpload={(file) => read({ file })}
          onPaste={(text) => read({ text })}
        />,
      );
    }

    case "reading":
      if (!source) return null;
      return frame(
        <>
          <BrowserBack onBack={withoutCv} />
          <ReadingStep
            key={reading}
            source={source}
            onBack={withoutCv}
            onTryAnother={(file) => read({ file })}
            onPaste={(text) => read({ text })}
            onWithoutCv={withoutCv}
            // A failure here is said on that page, which offers it again.
            onReady={async (id) => {
              const answer = await askState(undefined, false).unwrap();
              setState(answer);
              setVersionId(answer.review_version_id ?? id);
              setSource(null);
              toCheck();
            }}
          />
        </>,
      );

    case "quick":
    case "check-details":
      return frame(
        <ResumeFlowStep
          key={step}
          start={step === "quick" ? "quick" : "check"}
          versionId={versionId}
          state={state}
          onBack={backToYourResume}
          onPart={(at) => setPart(at === "quick" ? "quick" : "check-details")}
          // What was opened is in the draft now: opening it again would undo what they change.
          onOpened={() => setVersionId(undefined)}
          onBuilt={() => setVersionId(undefined)}
          onChecked={(answer) => { setState(answer); go("comments"); }}
          onApproved={(answer) => void goOn(answer)}
        />,
        true,
      );

    case "comments":
      return frame(
        <>
          <BrowserBack onBack={toCheck} />
          {/* With no answer kept, the plans ask the server where they are. */}
          <CommentsStep onBack={toCheck} onNothing={toCheck} onContinue={() => { if (state) void goOn(state); else go("plans"); }} />
        </>,
        true,
      );

    case "plans":
      return frame(
        <>
          <BrowserBack onBack={() => go("comments")} />
          <PlansStep
            onSubscribed={() => go("scoring")}
            onAccess={follow}
            onBack={() => go("comments")}
          />
        </>,
      );

    case "scoring":
      return frame(<ScoringStep onReady={() => go("score")} onContinueWithoutScore={goHome} />);

    case "score":
      return frame(<FirstScoreStep onContinue={() => go("notifications")} onShare={share} />);

    case "notifications":
      return frame(<NotificationsStep onDone={goHome} />);
  }
}
