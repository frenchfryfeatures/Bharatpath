import { Check } from "lucide-react";
import { AccentTitle } from "@/components/marketing/accent-title";

import { FitToFrame } from "./fit-to-frame";

/**
 * Capability cards: each workflow step or capability is framed in its own
 * elevated card with a step badge, headline, body, bullet highlights, and a
 * contrasting preview stage. Rows alternate visual side on desktop for rhythm.
 */
export function SplitRow({
  step,
  eyebrow,
  title,
  body,
  points,
  fragment,
  stage = "lavender",
  flip = false,
}: {
  step?: string;
  eyebrow?: string;
  title: string;
  body: string;
  points?: string[];
  fragment: React.ReactNode;
  stage?: "lavender" | "purple" | "gold" | "sand";
  flip?: boolean;
}) {
  const s = {
    lavender: "bg-lavender border-lilac-line/60",
    purple: "bg-purple border-purple-deep",
    gold: "bg-gold-soft border-[#efe0b0]",
    sand: "bg-sand border-line",
  }[stage];

  const badgeTone = {
    lavender: "bg-lavender text-purple-deep",
    purple: "bg-purple text-white",
    gold: "bg-gold-soft text-gold-ink",
    sand: "bg-sand text-body",
  }[stage];

  return (
    <li
      data-reveal
      className="rounded-[24px] border border-line bg-paper p-4 shadow-card sm:rounded-[28px] sm:p-8 lg:p-10"
    >
      <div className="grid items-center gap-6 sm:gap-8 lg:grid-cols-12 lg:gap-12">
        <div className={`min-w-0 lg:col-span-6 ${flip ? "lg:order-2" : ""}`}>
          {(step || eyebrow) && (
            <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-4">
              {step && (
                <span className={`inline-flex items-center rounded-full px-3 py-1 text-[12px] font-bold uppercase tracking-wider ${badgeTone}`}>
                  {step}
                </span>
              )}
              {eyebrow && (
                <span className="text-[13px] font-semibold text-muted">
                  {eyebrow}
                </span>
              )}
            </div>
          )}

          <h3 className="text-[22px] font-semibold leading-[1.14] tracking-[-0.03em] text-ink sm:text-[30px]">
            {title}
          </h3>
          <p className="mt-3 text-[15px] leading-relaxed text-body sm:mt-3.5 sm:text-[17px]">
            {body}
          </p>

          {points && points.length > 0 && (
            <ul className="mt-5 flex flex-wrap gap-2 sm:mt-6">
              {points.map((pt) => (
                <li key={pt} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sand px-3 py-1.5 text-[13px] font-semibold text-ink">
                  <Check className="h-3.5 w-3.5 shrink-0 text-green" strokeWidth={3} aria-hidden="true" />
                  {pt}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div
          inert
          className={`bp-mock flex min-h-[240px] min-w-0 items-center justify-center rounded-[18px] border p-3.5 sm:h-[320px] sm:rounded-[22px] sm:p-8 lg:col-span-6 ${s} ${
            flip ? "lg:order-1" : ""
          }`}
        >
          <FitToFrame>{fragment}</FitToFrame>
        </div>
      </div>
    </li>
  );
}

export function SplitRows({
  heading,
  lead,
  eyebrow,
  id,
  children,
}: {
  heading: string;
  lead?: string;
  eyebrow?: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="shell py-16 sm:py-24">
      <div className="mb-10 grid gap-3.5 sm:mb-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-16">
        <div>
          {eyebrow && (
            <span className="mb-3 inline-flex rounded-full bg-lavender px-3.5 py-1 text-[13px] font-semibold text-purple-deep">
              {eyebrow}
            </span>
          )}
          <h2 id={id} className="bp-h2">
            <AccentTitle text={heading} />
          </h2>
        </div>
        {lead && <p className="max-w-[58ch] text-[17px] leading-relaxed text-muted">{lead}</p>}
      </div>
      <ol className="space-y-6 sm:space-y-8">{children}</ol>
    </section>
  );
}
