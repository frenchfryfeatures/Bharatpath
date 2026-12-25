"use client";

import { Button } from "@/components/ui/button";

import { JobInterviewPanel } from "./job-interview-panel";
import { buyRefusal, rupees } from "./rules";
import type { PackageOffer } from "./types";

/**
 * AI Interviews inside the job form. They are bought for a job, so one nobody
 * has saved is saved as a draft first.
 */
export function JobFormInterview({
  jobId,
  offers,
  external,
  saving,
  onSaveDraft,
}: Readonly<{
  jobId: string | undefined;
  offers: PackageOffer[];
  /** The form says applicants apply on another website, saved or not. */
  external: boolean;
  saving: boolean;
  onSaveDraft: () => void;
}>) {
  if (jobId && !external) return <JobInterviewPanel jobId={jobId} framed={false} />;

  const cheapest = offers.reduce((low, offer) => (offer.price_minor < low.price_minor ? offer : low), offers[0]);
  return (
    <div className="max-w-[62ch] text-[13px] leading-[19px] text-[#4f5969]">
      <p>
        Shortlisted applicants record answers to 6 questions about this job, up to 2 minutes each. You
        play them back and decide.
      </p>
      {external ? (
        <p className="mt-2 text-[#7a5a16]">{buyRefusal("APPLIES_ELSEWHERE")}</p>
      ) : (
        <>
          <p className="mt-2 font-medium text-[#151b2b]">
            {`From ${rupees(cheapest.price_minor)}${cheapest.tax_inclusive ? "" : " + GST"} for ${cheapest.seats} seats.`}
          </p>
          <Button className="mt-3" variant="secondary" isLoading={saving} onClick={onSaveDraft}>
            Save draft and add it
          </Button>
        </>
      )}
    </div>
  );
}
