import { BriefcaseBusiness, Check, ChevronRight, CloudUpload, FileText, Pencil, Wrench } from "lucide-react";
import { AccentTitle } from "@/components/marketing/accent-title";

function UploadPreview() {
  return (
    <div inert className="bp-step-preview bp-step-upload" role="img" aria-label="Resume upload preview with an option to build a CV from templates">
      <CloudUpload className="h-12 w-12 text-purple" strokeWidth={1.8} aria-hidden="true" />
      <p className="mt-3 text-[18px] font-semibold tracking-tight">Upload your resume</p>
      <p className="mt-1 text-[13px] text-muted">PDF or DOCX · Up to 10 pages</p>
      <div className="bp-step-divider"><span />or<span /></div>
      <span className="bp-step-template"><FileText className="h-5 w-5 text-purple" aria-hidden="true" />Build with templates<ChevronRight className="ml-auto h-5 w-5 text-purple" aria-hidden="true" /></span>
    </div>
  );
}

function DetailsPreview() {
  return (
    <div inert className="bp-step-preview bp-step-details" role="img" aria-label="CV review preview showing experience and skills ready for confirmation">
      <div className="flex items-center justify-between border-b border-line pb-3"><p className="text-[19px] font-semibold tracking-tight">Your details</p><Pencil className="h-4 w-4 text-muted" aria-hidden="true" /></div>
      <dl className="my-4 space-y-4">
        <div className="flex items-start gap-3"><BriefcaseBusiness className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" /><div><dt className="text-[14px] text-muted">Experience</dt><dd className="mt-1 text-[14px] leading-relaxed">Machine operator, auto-components unit, Chakan · 2 years</dd></div></div>
        <div className="flex items-start gap-3"><Wrench className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" /><div><dt className="text-[14px] text-muted">Skills</dt><dd className="mt-1.5 flex flex-wrap gap-1.5">{["CNC turning", "Fanuc controls", "Vernier"].map(skill => <span key={skill} className="bp-step-skill">{skill}</span>)}</dd></div></div>
      </dl>
      <span className="bp-step-confirm">Looks good, confirm</span>
    </div>
  );
}

function ProgressPreview() {
  return (
    <div inert className="bp-step-preview bp-step-progress" role="img" aria-label="Application tracking preview showing a CNC machine operator application at the interview stage">
      <div className="flex items-center gap-3 border-b border-line pb-4">
        <span className="bp-step-company">CNC</span>
        <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold leading-snug tracking-tight">CNC machine operator</p><p className="mt-1 text-[12px] text-muted">Precision auto-parts maker</p></div>
        <span className="rounded-full bg-green-soft px-2.5 py-1.5 text-[11px] font-semibold">Interview</span>
      </div>
      <ol className="mt-4 space-y-4">
        {[{label: "Submitted", time: "2 days ago", state: "done"}, {label: "Viewed", time: "1 day ago", state: "done"}, {label: "Interview", time: "Today", state: "current"}, {label: "Decision", time: "-", state: "pending"}].map(stage => (
          <li key={stage.label} className="flex items-center gap-3 text-[14px]">
            <span className={`bp-step-status bp-step-status-${stage.state}`} aria-hidden="true">{stage.state === "done" && <Check className="h-3.5 w-3.5" strokeWidth={3} />}{stage.state === "current" && <span />}</span>
            <span className={stage.state === "current" ? "font-semibold" : stage.state === "pending" ? "text-muted" : ""}>{stage.label}{stage.state === "current" && <span className="sr-only"> (current stage)</span>}</span>
            <span className="ml-auto text-[12px] text-muted">{stage.time}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const STEPS = [
  { title: "Start with your CV", body: "Upload the one you have, or build one from thirteen templates in minutes. Free.", preview: <UploadPreview /> },
  { title: "Check what we read", body: "See every line we took from your CV and fix it if something looks off.", preview: <DetailsPreview /> },
  { title: "Apply and follow it", body: "Each application shows its stage, from viewed to hired. You can track your progress.", preview: <ProgressPreview /> },
];

/** A simple, illustrative walkthrough of the candidate journey. */
export function Steps({ heading = "Three steps to your *next job*" }: { heading?: string }) {
  return (
    <section aria-labelledby="steps-heading" className="shell py-16 sm:py-20">
      <div className="bp-steps-heading"><div><span aria-hidden="true" /><h2 id="steps-heading" className="bp-h2"><AccentTitle text={heading} /></h2></div><p>No guessing where your CV went. Every step is on screen.</p></div>
      <ol className="grid gap-4 lg:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="bp-step-card">
            <div className="bp-step-intro"><div className="flex items-center gap-4"><span className="bp-step-number">{index + 1}</span><h3>{step.title}</h3></div><p>{step.body}</p></div>
            {step.preview}
          </li>
        ))}
      </ol>
    </section>
  );
}
