"use client";

import { useState } from "react";
import { AccentTitle } from "@/components/marketing/accent-title";
import type { Faq } from "@/content/faq";

export function FaqList({ items, heading = "Questions, *answered*", group = "faq" }: { items: Faq[]; heading?: string; group?: string }) {
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);

  return (
    <section aria-labelledby={`${group}-heading`} className="shell py-20 sm:py-24">
      <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-4">
          <h2 id={`${group}-heading`} className="bp-h2 lg:sticky lg:top-28">
            <AccentTitle text={heading} />
          </h2>
        </div>
        <div className="space-y-3 lg:col-span-8">
          {items.map(({ q, a }, index) => {
            const isOpen = openQuestion === q;
            const answerId = `${group}-answer-${index + 1}`;

            return (
              <div key={q} data-open={isOpen ? "" : undefined} className="faq-item group rounded-[20px] border border-line bg-paper shadow-card transition-colors data-open:border-lilac-line data-open:bg-lavender motion-reduce:transition-none">
                <h3>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={answerId}
                    className="flex min-h-[68px] w-full cursor-pointer items-center justify-between gap-6 rounded-[19px] px-5 py-4 text-left sm:px-6"
                    onClick={() => setOpenQuestion((current) => current === q ? null : q)}
                  >
                    <span className="text-[17px] font-semibold leading-snug sm:text-[18px]">{q}</span>
                    <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sand transition-colors group-data-open:bg-purple group-data-open:text-white motion-reduce:transition-none" aria-hidden="true">
                      <span className="absolute h-[2px] w-3.5 rounded-full bg-current" />
                      <span className="absolute h-[2px] w-3.5 rotate-90 rounded-full bg-current transition-transform duration-300 group-data-open:rotate-0 motion-reduce:transition-none" />
                    </span>
                  </button>
                </h3>
                <div id={answerId} className="faq-answer" inert={!isOpen}>
                  <div className="min-h-0 overflow-hidden">
                    <p className="max-w-[64ch] px-5 pb-6 text-[16px] leading-relaxed text-body sm:px-6">{a}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
