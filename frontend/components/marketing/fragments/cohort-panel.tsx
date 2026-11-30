/**
 * A college's placement view for one cohort. Figures are an example and add
 * up: every stage is a subset of the one before. One hue, no ramp.
 */
const ROWS = [
  { label: "Linked students", value: 214 },
  { label: "Applied to a role", value: 162 },
  { label: "Shortlisted", value: 71 },
  { label: "Interviewed", value: 44 },
  { label: "Hired", value: 23 },
];

export function CohortPanel({ compact = false }: { compact?: boolean }) {
  const max = ROWS[0].value;
  return (
    <div data-ui className="w-full max-w-[440px] rounded-[20px] border border-line bg-paper shadow-card p-5 text-ink">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[15px] font-semibold">B.Com and BBA, final year</p>
          <p className="text-[13px] text-muted">Placement season 2026–27</p>
        </div>
        <span className="rounded-full bg-sand px-2.5 py-1 text-[13px] font-medium text-body">Example</span>
      </div>
      <dl className={compact ? "mt-4 grid grid-cols-2 gap-x-4 gap-y-3" : "mt-5 space-y-3"}>
        {ROWS.map((r) => (
          <div key={r.label} className={compact && r.label === "Hired" ? "col-span-2" : undefined}>
            <div className="flex justify-between gap-2 text-[13px]">
              <dt className="text-muted">{r.label}</dt>
              <dd className="tabular font-medium">{r.value}</dd>
            </div>
            <div className="mt-1 h-2 rounded-full bg-sand" aria-hidden="true">
              <div className="h-2 rounded-full bg-purple" style={{ width: `${(r.value / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </dl>
      <p className="mt-4 border-t border-line pt-3 text-[13px] text-muted">
        Students are named only when they choose to share with you.
      </p>
    </div>
  );
}
