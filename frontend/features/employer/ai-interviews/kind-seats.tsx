import { Mic, Video } from "lucide-react";

import { Button } from "@/components/ui/button";

import { kindWord, packageName, seatLine } from "./rules";
import { SeatMap } from "./seat-map";
import type { InterviewKind, Seats } from "./types";

/** One kind of seat on a job: how many are left, and a way to get more. */
export function KindSeats({
  kind,
  seats,
  onBuy,
}: Readonly<{
  kind: InterviewKind;
  /** Null when none of this kind were bought. */
  seats: Seats | null;
  /** Left out for somebody who cannot buy. */
  onBuy?: () => void;
}>) {
  const Icon = kind === "VIDEO" ? Video : Mic;
  return (
    <section aria-label={packageName(kind)} className="flex flex-col rounded-[12px] border border-[#e1e5ea] p-4">
      <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[#151b2b]">
        <Icon size={16} aria-hidden="true" />
        {packageName(kind)}
      </h3>
      <p className="mt-1 text-[13px] leading-[19px] text-[#4f5969]">{seats ? seatLine(seats) : "No seats bought yet"}</p>
      {seats ? (
        <div className="mt-3">
          <SeatMap seats={seats} />
        </div>
      ) : null}
      {onBuy ? (
        <div className="mt-auto pt-3">
          <Button variant="secondary" size="sm" onClick={onBuy}>
            {`Buy ${seats ? "more " : ""}${kindWord(kind)} seats`}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
