import type { Seats } from "./types";

/** Drawn one square to a seat up to here; past it the squares say nothing. */
const MOST_DRAWN = 100;

const LEGEND = [
  { key: "used", label: "Used", className: "bg-[#151b2b]" },
  { key: "reserved", label: "Invited", className: "bg-[#8eafd5]" },
  { key: "remaining", label: "Left", className: "border border-[#b9c2cf] bg-white" },
] as const;

/** Every seat of the job, one square each, with the numbers beside them. */
export function SeatMap({ seats }: Readonly<{ seats: Seats }>) {
  return (
    <div>
      {seats.total <= MOST_DRAWN ? (
        <div aria-hidden="true" className="flex max-w-[420px] flex-wrap gap-1">
          {LEGEND.flatMap(({ key, className }) =>
            Array.from({ length: seats[key] }, (_, index) => (
              <span key={`${key}-${index}`} className={`h-3 w-3 rounded-[3px] ${className}`} />
            )),
          )}
        </div>
      ) : null}
      <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-[#4f5969]">
        <div className="flex gap-1.5">
          <dt>Total</dt>
          <dd className="font-semibold text-[#151b2b]">{seats.total}</dd>
        </div>
        {LEGEND.map(({ key, label, className }) => (
          <div key={key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-[3px] ${className}`} />
            <dt>{label}</dt>
            <dd className="font-semibold text-[#151b2b]">{seats[key]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
