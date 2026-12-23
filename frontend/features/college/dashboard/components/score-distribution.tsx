import { figure } from "../../withheld";
import { DashboardBand } from "../types";

interface ScoreDistributionProps {
  bands: DashboardBand[];
  medianScore: number | null;
  belowFloor: boolean;
  scoredStudents: number | null;
  minCohortSize: number;
}

const barColors = [
  "bg-[#8b7ef0]",
  "bg-[#6f80e8]",
  "bg-[#1f8a4c]",
  "bg-[#151b2b]",
];

const MAX_BAR_HEIGHT = 96;

export function ScoreDistribution({
  bands,
  medianScore,
  belowFloor,
  scoredStudents,
  minCohortSize,
}: Readonly<ScoreDistributionProps>) {
  const withheld = bands.length === 0;
  const someHidden = bands.some((band) => band.count === null);

  const maxCount = Math.max(
    ...bands.map((band) => band.count ?? 0),
    1,
  );

  return (
    <div className="rounded-xl border border-[#e5e7ec] bg-white p-5">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[#252b3b]">
            Cohort Bharatpath Score distribution
          </h2>

          <p className="mt-1 text-xs text-[#8a91a0]">
            {belowFloor
              ? `Fewer than ${minCohortSize} students linked`
              : withheld || scoredStudents === null
                ? `Fewer than ${minCohortSize} students with a score`
                : `${scoredStudents} students with a score`}
          </p>
        </div>

        <span className="text-xl font-semibold text-[#151b2b]">
          {figure(medianScore)}{" "}
          <span className="text-xs font-normal text-[#8a91a0]">
            median
          </span>
        </span>
      </div>

      {withheld ? (
        <p className="mt-8 rounded-lg bg-[#f5f6f8] p-4 text-xs text-[#697386]">
          {belowFloor
            ? `Scores appear once ${minCohortSize} students are linked and ${minCohortSize} of them have a score.`
            : `Scores appear once ${minCohortSize} students have a score.`}
        </p>
      ) : (
        <div className="mt-8 grid grid-cols-4 gap-4">
          {bands.map((band, index) => {
            const count = band.count ?? 0;
            const barHeight = band.count === null ? 0 : Math.max(
              4,
              Math.round((count / maxCount) * MAX_BAR_HEIGHT),
            );

            return (
              <div key={band.label}>
                <p className="text-lg font-semibold text-[#151b2b]">
                  {figure(band.count)}
                </p>

                <div
                  className="mt-3 flex items-end"
                  style={{ height: MAX_BAR_HEIGHT }}
                >
                  <div
                    className={`w-full rounded-t-sm ${
                      barColors[index % barColors.length]
                    }`}
                    style={{ height: barHeight }}
                  />
                </div>

                <p className="mt-3 text-sm font-semibold text-[#252b3b]">
                  {band.label}
                </p>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-6 text-xs text-[#8a91a0]">
        Only students who consented to share are counted.
        {someHidden ? " A dash is a group too small to show." : ""}
      </p>
    </div>
  );
}
