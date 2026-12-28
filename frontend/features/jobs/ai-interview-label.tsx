import { MessageSquareText } from "lucide-react";

/** On the page of such a job, for somebody deciding whether to apply. */
export function AiInterviewNotice({ kind }: Readonly<{ kind: "AUDIO" | "VIDEO" }>) {
  return (
    <section aria-label="AI Interview" className="rounded-[24px] border border-[#dbe6f4] bg-[#f5f8fd] px-5 py-4 sm:px-6">
      <AiInterviewLabel />
      <p className="mt-2.5 max-w-[62ch] text-[15px] leading-[22px] text-[#33415c]">
        Only shortlisted applicants will be invited. It has 6 questions, and you answer each one{" "}
        {kind === "VIDEO" ? "on camera or in your own voice" : "in your own voice"}, for up to 2 minutes. It is free for
        you, and you take it when it suits you.
      </p>
    </section>
  );
}

/** On a job whose employer has bought AI Interviews. */
export function AiInterviewLabel({ className = "" }: Readonly<{ className?: string }>) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#edf2fa] px-2.5 py-1 text-[11px] font-semibold leading-tight text-[#28578f] ${className}`}
    >
      <MessageSquareText size={12} aria-hidden="true" />
      AI Interview
    </span>
  );
}
