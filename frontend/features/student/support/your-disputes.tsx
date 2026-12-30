"use client";

import { StudentCard, StudentErrorState } from "@/features/student/components";
import { formatDate } from "@/features/student/formatters";
import { givesWay } from "@/lib/api/error-message";
import { useGetMyDisputesQuery, type MyDispute } from "@/store/student/support.api";

const TITLE: Record<MyDispute["kind"], string> = {
  HIRE: "About a hire",
  PAYMENT: "About a payment",
  ACCOUNT: "About your account",
  OTHER: "Something else",
};

/** Where "We have answered your dispute" leads. Nothing at all for a student with none. */
export function YourDisputes() {
  // That message can come while this page is open, or just after a visit to it.
  const disputes = useGetMyDisputesQuery(undefined, {
    refetchOnMountOrArgChange: true,
    pollingInterval: 15_000,
    skipPollingIfUnfocused: true,
  });

  if (givesWay(disputes)) {
    return (
      <StudentErrorState
        variant="inline"
        message="We could not load your disputes."
        onRetry={() => void disputes.refetch()}
      />
    );
  }
  if (!disputes.data?.length) return null;

  return (
    <StudentCard>
      <h2 className="text-[16px] font-bold text-[#0A1931]">Your disputes</h2>
      <ul className="divide-y divide-[#EEE9F5]">
        {disputes.data.map((dispute) => {
          const report =
            dispute.kind === "OTHER"
              ? dispute.description.match(/^(Employer message|Employer or job|AI reply) report\n/)?.[0]
              : undefined;
          return (
            <li key={dispute.id} className="flex flex-col gap-2 py-3 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="text-[14px] font-semibold text-[#0A1931]">
                  {report?.trim() ?? TITLE[dispute.kind]}
                </h3>
                <span className="text-[11px] text-[#5F6B80]">{formatDate(dispute.created_at)}</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-5 text-[#3A4761]">
                {dispute.source === "HIRE_DISPUTE"
                  ? "You told us this hire did not happen."
                  : dispute.description.slice(report?.length)}
              </p>
              {dispute.resolved_at ? (
                <div className="rounded-[12px] bg-[#F3F0FA] px-3 py-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-[11px] font-bold text-[#5F4DB2]">Our reply</span>
                    <span className="text-[11px] text-[#5F6B80]">
                      {formatDate(dispute.resolved_at)}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[14px] leading-5 text-[#0A1931]">
                    {dispute.resolution}
                  </p>
                </div>
              ) : (
                <p className="text-[13px] leading-5 text-[#5F6B80]">
                  We are looking into it. We will tell you when we have an answer.
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </StudentCard>
  );
}
