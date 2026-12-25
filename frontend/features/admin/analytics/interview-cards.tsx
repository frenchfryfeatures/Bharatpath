"use client";

/**
 * Interviews on the Add-ons tab, audio and video apart (the client,
 * 2026-12-25): the practice ones students buy, and the AI Interviews employers
 * buy for a job. How many and how much; never what a camera saw.
 */

import type { AddonsAnalytics } from "@/store/api/admin-analytics-api";

import { ChartCard, FigureTable, Funnel } from "./charts";
import { downloadCsv } from "./csv";
import { formatCount, formatMoney } from "./format";
import { ExportButton } from "./parts";

const KIND = { AUDIO: "Audio", VIDEO: "Video" } as const;

export function InterviewCards({ data }: { readonly data: AddonsAnalytics }) {
  // Absent from a server older than this page.
  const practice = data.interviews.by_kind ?? [];
  const employers = data.employer_interviews ?? [];
  const dates = `${data.window.start}-${data.window.end}`;
  return (
    <>
      <ChartCard
        title="Practice interviews"
        subtitle="Bought by students. Feedback only; never moves a score beyond its fixed points"
        action={
          <ExportButton
            onClick={() =>
              downloadCsv(
                `practice-interviews-${dates}.csv`,
                [
                  "kind",
                  "bought",
                  "started",
                  "completed",
                  "feedback",
                  "feedback_failed",
                  "revenue_inr",
                ],
                practice.map((p) => [
                  KIND[p.kind],
                  p.purchased,
                  p.started,
                  p.completed,
                  p.evaluated,
                  p.evaluation_failed,
                  p.revenue_minor / 100,
                ]),
              )
            }
          />
        }
      >
        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
          {practice.map((p) => (
            <section key={p.kind} className="flex flex-col gap-3">
              <h4 className="flex items-baseline justify-between gap-3 text-[14px] font-medium text-[#18181b]">
                {KIND[p.kind]}
                <span className="text-[13px] font-normal tabular-nums text-[#52525b]">
                  {formatMoney(p.revenue_minor)}
                </span>
              </h4>
              <Funnel
                stages={[
                  { key: "b", label: "Bought", value: p.purchased },
                  { key: "s", label: "Started", value: p.started },
                  { key: "c", label: "Completed", value: p.completed },
                  { key: "e", label: "Feedback", value: p.evaluated },
                ]}
              />
              {p.evaluation_failed > 0 && (
                <p className="text-[12px] text-[#b4530a]">
                  Feedback failed for {formatCount(p.evaluation_failed)}
                </p>
              )}
            </section>
          ))}
        </div>
      </ChartCard>
      <ChartCard
        title="AI Interviews bought by employers"
        subtitle="By the kind of package. A student may answer a video one in audio"
        action={
          <ExportButton
            onClick={() =>
              downloadCsv(
                `employer-ai-interviews-${dates}.csv`,
                [
                  "kind",
                  "packages",
                  "seats",
                  "invited",
                  "started",
                  "submitted",
                  "revenue_inr",
                ],
                employers.map((e) => [
                  KIND[e.kind],
                  e.packages,
                  e.seats,
                  e.invited,
                  e.started,
                  e.submitted,
                  e.revenue_minor / 100,
                ]),
              )
            }
          />
        }
      >
        <FigureTable
          columns={[
            { key: "kind", label: "Kind" },
            { key: "packages", label: "Packages", align: "right" },
            { key: "seats", label: "Seats", align: "right" },
            { key: "invited", label: "Invited", align: "right" },
            { key: "started", label: "Started", align: "right" },
            { key: "submitted", label: "Submitted", align: "right" },
            { key: "revenue", label: "Revenue", align: "right" },
          ]}
          rows={employers.map((e) => ({
            kind: KIND[e.kind],
            packages: formatCount(e.packages),
            seats: formatCount(e.seats),
            invited: formatCount(e.invited),
            started: formatCount(e.started),
            submitted: formatCount(e.submitted),
            revenue: formatMoney(e.revenue_minor),
          }))}
        />
      </ChartCard>
    </>
  );
}
