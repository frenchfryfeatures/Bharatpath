"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";

import { Modal } from "@/components/ui/modal";
import { PillButton } from "@/features/student/onboarding/components/ui";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
import {
  useAcceptCollegeInvitationMutation,
  useGetCollegeConsentTermsQuery,
  useGrantCollegeIndividualVisibilityMutation,
  useLinkStudentCollegeByReferralMutation,
} from "@/store/student";

export type CollegeConsentRequest =
  | { kind: "link"; code: string }
  | { kind: "accept"; invitationId: string; college: string }
  | { kind: "individual"; collegeId: string; college: string };

/** What each question is called, and what its button says. */
function wordsFor(request: CollegeConsentRequest | null) {
  switch (request?.kind) {
    case "accept":
      return { title: `Accept the invitation from ${request.college}?`, agree: "Accept invitation" };
    case "individual":
      return { title: `Let ${request.college} see you by name?`, agree: "Share by name" };
    default:
      return { title: "Link your college", detail: request ? `Referral code: ${request.code}` : undefined, agree: "Link college" };
  }
}

/**
 * Nothing about a student reaches a college before this: they read the terms,
 * tick an empty box and press the button. Used on the plans page of sign-up
 * and on the College page.
 */
export function CollegeConsentDialog({ request, onClose, onDone }: Readonly<{
  /** Null: closed. */
  request: CollegeConsentRequest | null;
  onClose: () => void;
  /** The server saved it. */
  onDone: (request: CollegeConsentRequest) => void;
}>) {
  const [busy, setBusy] = useState(false);
  const words = wordsFor(request);
  return (
    <Modal open={request !== null} title={words.title} description={words.detail} onClose={onClose} closeDisabled={busy}
      variant="student" panelClassName="max-w-[560px] !rounded-[24px] !p-6">
      {request && <Terms request={request} agreeLabel={words.agree} busy={busy} onBusy={setBusy} onClose={onClose} onDone={onDone} />}
    </Modal>
  );
}

function Terms({ request, agreeLabel, busy, onBusy, onClose, onDone }: Readonly<{
  request: CollegeConsentRequest;
  agreeLabel: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  onDone: (request: CollegeConsentRequest) => void;
}>) {
  const terms = useGetCollegeConsentTermsQuery(request.kind === "individual" ? "INDIVIDUAL" : "ROSTER");
  const [link] = useLinkStudentCollegeByReferralMutation();
  const [accept] = useAcceptCollegeInvitationMutation();
  const [grant] = useGrantCollegeIndividualVisibilityMutation();
  // The version that was ticked: new words need a new tick.
  const [agreedTo, setAgreedTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const version = terms.data?.consent_version;
  const agreed = version !== undefined && agreedTo === version;

  async function agree() {
    if (!version || !agreed || busy) return;
    onBusy(true);
    setError(null);
    try {
      if (request.kind === "link") await link({ code: request.code, consentVersion: version }).unwrap();
      else if (request.kind === "accept") await accept({ id: request.invitationId, consentVersion: version }).unwrap();
      else await grant({ collegeId: request.collegeId, consentVersion: version }).unwrap();
      onDone(request);
    } catch (failure) {
      setError(getApiErrorMessage(failure, request.kind === "link" ? "Your college could not be linked." : "That did not go through. Please try again."));
      if (getApiErrorCode(failure) === "consent_version_outdated") {
        setAgreedTo(null);
        void terms.refetch();
      }
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 text-[14px] leading-[22px] text-[#0A1931]">
      {terms.data ? (
        <>
          <p className="m-0 whitespace-pre-line rounded-2xl border border-[#E7E0D4] bg-[#FFFCF7] p-4 text-[#3A4761]">{terms.data.text}</p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
            <input type="checkbox" checked={agreed} disabled={busy} onChange={(event) => setAgreedTo(event.target.checked ? version ?? null : null)}
              className="size-5 shrink-0 cursor-pointer accent-[#5F4DB2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]" />
            I agree to these terms
          </label>
        </>
      ) : terms.isError && !terms.isFetching ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-[#993A22]">
          <p className="m-0">College consent terms could not be loaded. Please try again.</p>
          <button type="button" onClick={() => void terms.refetch()} className="min-h-11 cursor-pointer font-semibold text-[#5F4DB2] underline underline-offset-2">Try again</button>
        </div>
      ) : (
        <p role="status" className="m-0 text-[#5F6B80]">Loading the terms…</p>
      )}
      {error && <p role="alert" className="m-0 rounded-xl border border-[#EBC7BA] bg-[#F8E6E0] px-4 py-3 text-[#993A22]">{error}</p>}
      <div className="flex gap-3">
        <PillButton size="compact" variant="secondary" disabled={busy} onClick={onClose}><ArrowLeft size={17} aria-hidden="true" /> Back</PillButton>
        <PillButton size="compact" isLoading={busy} disabled={!agreed} onClick={() => void agree()} className="min-w-0 flex-1">{agreeLabel}</PillButton>
      </div>
    </div>
  );
}
