"use client";

/**
 * The resume builder: choose a template, then five steps of boxes, with the
 * resume itself drawn beside them. What they type saves by itself; "Save
 * resume" is what makes it their resume. The app's screen is ResumeBuilderScreen.tsx.
 */
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, CloudAlert, Download, Eye, EyeOff, Loader2, RefreshCw, X } from "lucide-react";

import { usePinnedBar } from "@/components/assistant/pinned-bar";
import type { StructuredResume } from "@/components/resume/structured-resume";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Modal } from "@/components/ui/modal";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { focusField } from "@/features/student/career/entry-parts";
import { MoreSections, type MorePart } from "@/features/student/career/more-sections";
import type { SaveAnswers } from "@/features/student/career/use-entries";
import { ResumePreviewViewer } from "@/features/student/components/resume-preview-viewer";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
import { withoutEmpty, type EntryKind } from "@/lib/career/quickResume";
import { showErrorFeedback, showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { indianMobileError } from "@/lib/phone/indian-mobile";
import { draftChanges, type ComparedResume } from "@/lib/resume/draft-changes";
import {
  useDownloadBuilderMutation, useGetBuilderTemplatesQuery, useKeepBuilderDraftMutation, usePreviewBuilderMutation, usePushBuilderMutation, useResetBuilderDraftMutation,
  type BuilderPreview, type BuilderPush, type BuilderStyle,
} from "@/store/student";
import { useResumeDraft } from "../use-resume-draft";
import { BasicsBoxes, EntryBoxes, Panel, SkillsBoxes, type EntryStep, type OpenWrong } from "./resume-builder-boxes";
import { LookBoxes, TemplatePage, type LookProps } from "./resume-builder-look";
import { changeRenderer } from "./resume-draft-changes";
import { issuesInWords, validateReviewedResume, type ReviewIssue } from "./resume-review-validation";
import { ResumePhotoDialog } from "./resume-style-panel";
import { ErrorNote, PillButton } from "./ui";

type Step = "basics" | EntryStep | "skills" | "more";
const TABS: { key: Step; label: string }[] = [
  { key: "basics", label: "Basics" }, { key: "work", label: "Work" }, { key: "education", label: "Education" }, { key: "skills", label: "Skills" }, { key: "more", label: "More" },
];
/** `?section=` in the page's address, and where that is now. */
const SECTIONS: Record<string, { step: Step; kind?: EntryKind; part?: MorePart; links?: true }> = {
  about: { step: "basics" }, contacts: { step: "basics", links: true }, experience: { step: "work", kind: "job" }, projects: { step: "work", kind: "project" },
  education: { step: "education" }, skills: { step: "skills" }, certifications: { step: "more", part: "certifications" }, languages: { step: "more", part: "languages" },
  "achievements-and-interests": { step: "more", part: "achievements" }, "other-sections": { step: "more", part: "other_sections" },
};
/** The step holding what an issue is about. */
const stepOf = ({ path: [first] }: ReviewIssue): Step | null =>
  first === undefined ? null : first === "full_name" || first === "contacts" ? "basics" : first === "skills" ? "skills" : "more";

const NOT_SAVED = "Your changes could not be saved. Check your connection and retry.";
const LEAVE = {
  changed: { description: "You have unsaved changes from this session. If you discard them, your updated information will be lost.", keep: "Save and exit", lose: "Discard changes" },
  failed: { description: "Your last changes could not be saved. Retry before leaving, or they may be lost.", keep: "Retry", lose: "Leave without saving" },
};
const ICON_BUTTON = "relative grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-[#F1ECFC] text-[#5F4DB2] transition-colors hover:bg-[#E5DDF8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none";
const LINK = "inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[14px] font-semibold text-[#5F4DB2] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-50";
const CENTRED = "mx-auto grid min-h-[60dvh] max-w-md content-center justify-items-center gap-4 p-8 text-center text-[15px] leading-6 text-[#3A4761]";

/** There is room for the resume beside the boxes. */
const WIDE = "(min-width: 1024px)";
const onWide = (changed: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** A project is hidden by its name, so one renamed while it is hidden is hidden by the new one. */
function stillHidden(style: BuilderStyle, before: StructuredResume["projects"], after?: StructuredResume["projects"]): BuilderStyle {
  const hidden = style.hidden_projects;
  if (!hidden?.length || !after || before.length !== after.length) return style;
  const renamed = after.filter((project, i) => project.name !== before[i].name && hidden.includes(before[i].name));
  if (!renamed.length) return style;
  const left = hidden.filter((name) => after.some((project) => project.name === name) || !before.some((project) => project.name === name));
  return { ...style, hidden_projects: [...new Set([...left, ...renamed.map((project) => project.name)])] };
}

export function ResumeBuilderStep({ onBack, onSubmitted, focusSection, fromUpload = false, compareWith }: {
  onBack: () => void;
  onSubmitted: (result: BuilderPush) => void | Promise<void>;
  /** Opens the step holding this section, and not the templates. */
  focusSection?: string;
  /** The resume on the profile was uploaded, so its own design is about to be replaced. */
  fromUpload?: boolean;
  /** The current resume, to show what the draft changes on it: null when it
      cannot be compared, absent when there is none. */
  compareWith?: ComparedResume | null;
}) {
  const builder = useResumeDraft();
  const templates = useGetBuilderTemplatesQuery();
  const [previewResume, previewState] = usePreviewBuilderMutation();
  const [download] = useDownloadBuilderMutation();
  const [push] = usePushBuilderMutation();
  const [reset] = useResetBuilderDraftMutation();
  const [keep] = useKeepBuilderDraftMutation();

  const asked = SECTIONS[focusSection ?? ""];
  const [selecting, setSelecting] = useState(!asked);
  const [step, setStep] = useState<Step>(asked?.step ?? "basics");
  const [links, setLinks] = useState<boolean | null>(asked?.links ?? null);
  const [linkAt, setLinkAt] = useState<{ index?: number } | null>(null);
  const [moreAt, setMoreAt] = useState<{ section: MorePart; index?: number } | null>(asked?.part ? { section: asked.part } : null);
  /** The box to put the cursor in, once its step is showing. */
  const [seek, setSeek] = useState<{ step: Step; key: string } | null>(null);
  const [tried, setTried] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [pages, setPages] = useState<BuilderPreview | null>(null);
  const [resolution, setResolution] = useState<"draft" | "profile">();
  const [operation, setOperation] = useState<"download" | "submit" | "leave" | "next" | "reset" | null>(null);
  const [dialog, setDialog] = useState<"sync" | "templates" | "photo" | null>(null);
  /** Adding a photo from "Change template" goes back to it. */
  const [photoFrom, setPhotoFrom] = useState<"templates" | null>(null);
  const [leaveFailed, setLeaveFailed] = useState(false);

  const editorScrollRef = useRef<HTMLDivElement>(null);
  const wrongRef = useRef<OpenWrong | null>(null);
  const sequence = useRef(0);
  const ownExit = useRef(false);
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => false);

  const { draft, changedElsewhere, status } = builder;
  const content = draft?.content;
  const active = operation !== null;
  const guard = useLeaveGuard(Boolean(draft) && !changedElsewhere && builder.hasUnsaved(), { onLeave: () => { if (ownExit.current) onBack(); } });

  /* The resume as it would be printed. Nothing of `records` is ever in it. */
  const printed = draft && JSON.stringify({ template_key: draft.template_key, content: withoutEmpty(draft.content), style: draft.style });
  const askedFor = useRef<string | null>(null);
  const draw = async () => {
    if (!printed) return;
    askedFor.current = printed;
    const mine = ++sequence.current;
    try {
      const result = await previewResume({ ...JSON.parse(printed), __suppressSuccessFeedback: true }).unwrap();
      if (mine === sequence.current) setPages(result);
    } catch { /* `previewState` has the reason, for the line under the resume. */ }
  };
  const wrongPhone = indianMobileError(content?.contacts.phone);
  const drawAgain = useEffectEvent(() => { if (printed !== askedFor.current && !wrongPhone) void draw(); });
  const seen = wide || previewing;
  useEffect(() => {
    if (!printed || !seen) return;
    // At once the first time, then when they stop typing.
    const timer = window.setTimeout(() => drawAgain(), askedFor.current ? 900 : 0);
    return () => window.clearTimeout(timer);
  }, [printed, seen]);

  useEffect(() => { editorScrollRef.current?.scrollTo({ top: 0 }); }, [step, selecting]);
  useEffect(() => { if (seek) focusField(seek.key, document.getElementById(`builder-${seek.step}`) ?? undefined); }, [seek]);

  if (builder.loading) return <div role="status" className={CENTRED}><Loader2 size={24} className="animate-spin text-[#5F4DB2] motion-reduce:animate-none" aria-hidden="true" />Preparing your resume…</div>;
  if (!draft || !content)
    return (
      <div role="alert" className={CENTRED}>
        <p>{builder.notLoaded}</p>
        <PillButton size="compact" onClick={() => void builder.load()}>Try again</PillButton>
        <button type="button" className={LINK} onClick={onBack}>Back</button>
      </div>
    );
  if (changedElsewhere)
    return (
      <div className={CENTRED}>
        <h1 className="text-[24px] font-semibold leading-[30px] text-[#0A1931]">Your answers changed on another device</h1>
        <p>Open the newer ones to go on. What you typed here since then is not kept.</p>
        {builder.failed && <ErrorNote>{builder.notLoaded}</ErrorNote>}
        <PillButton size="compact" onClick={() => void builder.openNewer()}>Open the newer one</PillButton>
      </div>
    );

  /** Says why, unless another tab or phone saved since: then the page itself does. */
  const failed = (error: unknown, words: string) => {
    if (getApiErrorCode(error) === "draft_changed") builder.markChangedElsewhere(error);
    else showErrorFeedback(getApiErrorMessage(error, words));
  };
  const patch: SaveAnswers = (values, records) => {
    const latest = builder.getLatest();
    if (latest) builder.update({ content: { ...latest.content, ...values }, style: stillHidden(latest.style, latest.content.projects, values.projects), ...(records ? { records } : {}) });
  };
  const goTo = (next: Step) => { setSelecting(false); setPreviewing(false); setStep(next); };

  /** Nothing stops these steps from being saved. Otherwise says what does, and opens it. */
  const ready = (steps: Step[], whole = false) => {
    setTried(true);
    for (const each of steps) {
      const key = each === "work" || each === "education" ? wrongRef.current?.(each) : undefined;
      if (!key) continue;
      showErrorFeedback("Fix what is marked in red first.");
      goTo(each);
      setSeek({ step: each, key });
      return false;
    }
    const issues = validateReviewedResume(builder.getLatest()?.content ?? content).filter((issue) => { const at = stepOf(issue); return at ? steps.includes(at) : whole; });
    if (issues.length) {
      showErrorFeedback(issuesInWords(issues));
      open(issues[0]);
    }
    return !issues.length;
  };
  const open = (issue: ReviewIssue) => {
    const at = stepOf(issue);
    if (!at) return;
    const { path } = issue;
    goTo(at);
    if (path[1] === "others") { setLinks(true); setLinkAt({ index: Number(path[2]) }); }
    if (at === "more") setMoreAt({ section: path[0] as MorePart, ...(path.length > 1 ? { index: Number(path[1]) } : {}) });
    // The cards of "More" bring themselves into view.
    else setSeek({ step: at, key: String(path.at(-1)) });
  };

  const next = async () => {
    if (!selecting && !ready([step])) return;
    setOperation("next");
    try {
      await builder.flush();
      if (selecting) setSelecting(false);
      else setStep(TABS[Math.min(TABS.length - 1, at + 1)].key);
    } catch (error) { failed(error, NOT_SAVED); }
    setOperation(null);
  };
  const submit = async () => {
    if (draft.draft_conflicts?.length && !resolution) { showErrorFeedback("Choose the profile or draft for the conflicting sections first."); return; }
    if (!ready(TABS.map(({ key }) => key), true)) return;
    setOperation("submit");
    try {
      await builder.flush();
      await onSubmitted(await push({ resolution, expected_updated_at: builder.getLatest()?.updated_at ?? undefined }).unwrap());
    } catch (error) { failed(error, "Your resume could not be finalized. Check your details and retry."); }
    setOperation(null);
  };
  /** A number that is not one stops the resume from being made. */
  const phoneIsRight = () => {
    const message = indianMobileError(builder.getLatest()?.content.contacts.phone);
    if (!message) return true;
    setTried(true);
    showErrorFeedback(message);
    open({ path: ["contacts", "phone"], message });
    return false;
  };
  const togglePreview = () => {
    if (previewing) { setPreviewing(false); return; }
    if (!phoneIsRight()) return;
    setPreviewing(true);
    if (previewState.isError) void draw();
  };
  const saveFile = async () => {
    if (!phoneIsRight()) return;
    setOperation("download");
    try {
      await builder.flush();
      const file = await download().unwrap();
      const link = document.createElement("a");
      link.href = file.url;
      link.download = file.filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(file.url), 10_000);
    } catch (error) { failed(error, "Your PDF could not be downloaded. Your edits are still here; please try again."); }
    setOperation(null);
  };
  const refill = async (source: "PROFILE" | "RESUME") => {
    setDialog(null);
    setOperation("reset");
    // A save still waiting would land on top of the refilled draft.
    await builder.flush().catch(() => {});
    try {
      const filled = await reset({ source, __suppressSuccessFeedback: true }).unwrap();
      await builder.openNewer();
      setResolution(undefined);
      // It could not be read again, so what is here is the older one.
      if (builder.getLatest()?.updated_at !== filled.updated_at) builder.markChangedElsewhere(null);
      else showSuccessFeedback(source === "PROFILE" ? "Synced with your profile." : "Filled in from your new resume.");
    } catch (error) { showErrorFeedback(getApiErrorMessage(error, "Your resume could not be synced. Please try again.")); }
    setOperation(null);
  };
  const keepMine = () => keep().unwrap()
    .then(() => builder.update({ out_of_date: false }))
    .catch((error) => showErrorFeedback(getApiErrorMessage(error, "We couldn’t keep your draft. Please try again.")));

  /** Saves what is waiting, then goes. When it cannot, they are asked. */
  const saveAndGo = async (go: () => void) => {
    setOperation("leave");
    try {
      await builder.flush();
      go();
    } catch (error) {
      setLeaveFailed(true);
      failed(error, NOT_SAVED);
      if (!guard.asked) askToLeave();
    }
    setOperation(null);
  };
  const askToLeave = () => { ownExit.current = true; guard.ask(); };
  const stay = () => { ownExit.current = false; setLeaveFailed(false); guard.stay(); };
  const discard = async () => {
    setOperation("reset");
    try {
      await builder.discardChanges();
      guard.go();
    } catch (error) { failed(error, "Your changes could not be discarded. Please try again."); }
    setOperation(null);
  };
  const back = () => {
    if (previewing) setPreviewing(false);
    else if (selecting) void saveAndGo(onBack);
    else if (at > 0) setStep(TABS[at - 1].key);
    else setSelecting(true);
  };

  const at = TABS.findIndex(({ key }) => key === step);
  const last = !selecting && at === TABS.length - 1;
  const style = draft.style;
  const templateName = templates.data?.templates.find((item) => item.key === draft.template_key)?.name ?? "Classic";
  // Follows the boxes as they type: what "Save resume" would change.
  const changes = compareWith && templates.data ? draftChanges(compareWith, { content, templateKey: draft.template_key, style, photoAvailable: draft.photo_available }, templates.data.templates) : [];
  const renderChange = changes.length ? changeRenderer(changes) : undefined;
  const boxes = { content, patch, changes };
  const errors: Record<string, string> = tried ? Object.fromEntries(validateReviewedResume(content).filter(({ path }) => path.length && path[1] !== "others").map(({ path, message }) => [path.at(-1), message])) : {};
  const look: LookProps = {
    draft, changes, catalogue: templates, disabled: active, onChange: (values) => builder.update(values),
    onAddPhoto: () => { setPhotoFrom(dialog === "templates" ? dialog : null); setDialog("photo"); },
  };
  const saveFailed = status === "error";
  const saving = operation === "reset" || status === "saving";
  const syncLabel = saveFailed ? "Save failed. Click to retry" : "Sync with your profile";
  const previewLabel = previewing ? "Close preview" : "Preview resume";
  const leave = leaveFailed ? LEAVE.failed : LEAVE.changed;

  return (
    <div className="flex h-full flex-col bg-[#FFFCF7] text-[#0A1931]">
      <header className="flex shrink-0 items-center gap-2 border-b border-[#E7E0D4] px-3 py-2.5 sm:px-5">
        <button type="button" aria-label="Back" title="Back" disabled={active} onClick={back} className={`${ICON_BUTTON} !text-[#0A1931]`}><ArrowLeft size={18} aria-hidden="true" /></button>
        <h1 className="mr-auto min-w-0 truncate pl-1 text-[18px] font-semibold leading-[25px]">Resume Builder</h1>
        <span role="status" className="sr-only">{saving ? "Saving…" : saveFailed ? "Save failed" : status === "saved" ? "Resume saved" : ""}</span>
        <button type="button" aria-label={syncLabel} title={syncLabel} aria-busy={saving} disabled={active || previewing} className={ICON_BUTTON}
          onClick={() => { if (saveFailed) builder.flush().catch((error) => failed(error, NOT_SAVED)); else setDialog("sync"); }}>
          {saving ? <Spinner /> : saveFailed ? <CloudAlert size={18} className="text-[#993A22]" aria-hidden="true" /> : <RefreshCw size={18} aria-hidden="true" />}
          {!saving && status === "saved" && <span className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full border border-[#1F6B45] bg-white text-[#1F6B45]"><Check size={10} strokeWidth={3} aria-hidden="true" /></span>}
        </button>
        <button type="button" aria-label={previewLabel} title={previewLabel} aria-controls="builder-resume-preview" aria-expanded={previewing} disabled={active} onClick={togglePreview} className={`${ICON_BUTTON} lg:hidden`}>
          {previewing ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
        <button type="button" aria-label="Download resume PDF" title="Download resume PDF" aria-busy={operation === "download"} disabled={active} onClick={() => void saveFile()} className={ICON_BUTTON}>
          {operation === "download" ? <Spinner /> : <Download size={18} aria-hidden="true" />}
        </button>
        <button type="button" aria-label="Cancel and leave the resume builder" title="Cancel and leave the resume builder" disabled={active} className={`${ICON_BUTTON} !text-[#0A1931]`}
          onClick={() => { if (builder.hasUnsaved()) askToLeave(); else void saveAndGo(onBack); }}><X size={18} aria-hidden="true" /></button>
      </header>
      {saveFailed && builder.problem && <p className="shrink-0 border-b border-[#EBC7BA] bg-[#F8E6E0] px-4 py-2 text-[13px] leading-5 text-[#993A22] sm:px-6">{builder.problem}</p>}

      <div className="grid min-h-0 flex-1 lg:grid-cols-2">
        <div className={`min-h-0 min-w-0 flex-col ${previewing ? "hidden lg:flex" : "flex"}`}>
          {!selecting && (
            <div className="shrink-0 px-4 pt-3 sm:px-6">
              <div className="mx-auto max-w-xl">
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <p className="text-[13px] font-medium text-[#5F6B80]">Step {at + 1} of {TABS.length}</p>
                  <button type="button" disabled={active} onClick={() => setDialog("templates")} className={`${LINK} no-underline hover:underline`}>{templateName} · Change template</button>
                </div>
                <SlidingTabs label="Resume sections" selected={step} disabled={active} onChange={setStep} options={TABS} />
              </div>
            </div>
          )}
          <div ref={editorScrollRef} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-24 pt-5 sm:px-6 ${active ? "opacity-70" : ""}`}>
            <div inert={active} className="mx-auto flex max-w-xl flex-col gap-6">
              {builder.recovery && (
                <Notice actions={[["Restore edits", builder.restore], ["Keep saved version", builder.dismissRecovery]]}>Unsaved edits from this browser are available.</Notice>
              )}
              {!!draft.draft_conflicts?.length && (
                <Notice actions={(["profile", "draft"] as const).map((source) => [`Use ${source}`, () => setResolution(source), resolution === source])}>
                  Both versions changed in {draft.draft_conflicts.join(", ")}. Which should be saved for these sections?
                </Notice>
              )}
              {(!!style.hidden_sections?.length || !!style.hidden_projects?.length) && (
                <Notice actions={[["Show them", () => builder.update({ style: { ...style, hidden_sections: [], hidden_projects: [] } })]]}>Some details are hidden on this resume.</Notice>
              )}
              {draft.out_of_date && (
                <Notice title="A newer resume was uploaded" actions={[["Refill", () => void refill("RESUME")], ["Keep my draft", () => void keepMine()]]}>
                  This draft was not filled from it. Refill replaces your draft with the new resume; keep my draft leaves your edits as they are.
                </Notice>
              )}
              {selecting && (
                <TemplatePage {...look} about={[
                  "Pick a clear, professional layout for your story. You can change it later, and every detail in the next steps.",
                  ...(compareWith !== undefined ? [`${fromUpload ? "Your resume will use the template you pick. " : ""}Your new resume will be used for future applications. Applications you already sent stay as they are.`] : []),
                ]} />
              )}
              <div key={builder.round} hidden={selecting}>
                <Panel tab="basics" label="Basics" shown={step === "basics"}>
                  <BasicsBoxes {...boxes} errors={errors} links={links} setLinks={setLinks} linkAt={linkAt} renderChange={renderChange} />
                </Panel>
                <EntryBoxes content={content} records={draft.records} patch={patch} step={step === "work" || step === "education" ? step : null} firstKind={asked?.kind} wrongRef={wrongRef} disabled={active} renderChange={renderChange} />
                <Panel tab="skills" label="Skills" shown={step === "skills"}><SkillsBoxes {...boxes} error={errors.skills} /></Panel>
                <Panel tab="more" label="More" shown={step === "more"}><MoreSections content={content} patch={patch} openAt={moreAt} renderChange={renderChange} /></Panel>
              </div>
            </div>
          </div>
        </div>

        <div id="builder-resume-preview" role="region" aria-label="Resume preview" aria-busy={previewState.isLoading}
          className={`min-h-0 min-w-0 flex-col border-l border-[#F0EBDF] bg-[#EFEBE0] p-3 sm:p-6 lg:flex ${previewing ? "flex" : "hidden"}`}>
          {/* It stays while it is drawn again, so its zoom and place do too. */}
          {pages && <ResumePreviewViewer pages={pages.pages} mime={pages.mime} />}
          {previewState.isError ? (
            <p className="mx-auto max-w-md py-3 text-center text-sm text-[#3A4761]">
              {getApiErrorMessage(previewState.error, "Your resume preview could not be opened. Check your details and connection, then try again.")}{" "}
              <button type="button" onClick={() => void draw()} className={LINK}>Retry</button>
            </p>
          ) : (previewState.isLoading || !pages) && <p role="status" className="py-2 text-center text-[13px] text-[#5F6B80]">{pages ? "Updating preview…" : wrongPhone || "Drawing your resume…"}</p>}
        </div>
      </div>

      <BottomBar>
        <PillButton size="compact" isLoading={operation === "next" || operation === "submit" || operation === "leave"} disabled={active} onClick={() => { if (last) void submit(); else void next(); }}
          className={`w-full ${previewing ? "!hidden lg:!inline-flex" : ""}`}>
          {selecting ? "Continue" : last ? "Save resume" : "Next Step"}
          {!last && <ArrowRight size={18} aria-hidden="true" />}
        </PillButton>
        {previewing && <PillButton size="compact" onClick={() => setPreviewing(false)} className="w-full lg:!hidden">Edit resume</PillButton>}
      </BottomBar>

      <ConfirmModal open={dialog === "sync"} variant="student" icon={<RefreshCw size={18} aria-hidden="true" />} title="Sync with your profile?"
        description="Everything in this draft will be replaced with what your profile says. Your template and style stay the same."
        cancelLabel="Keep my draft" confirmLabel="Sync now" onClose={() => setDialog(null)} onConfirm={() => void refill("PROFILE")} />
      <ConfirmModal open={guard.asked} variant="student" title="Leave Resume Builder?" description={leave.description} confirmLoading={active}
        confirmLabel={leave.keep} cancelLabel={leave.lose} onClose={stay} onConfirm={() => void saveAndGo(guard.go)} onCancel={() => { if (leaveFailed) guard.go(); else void discard(); }} />
      <Modal open={dialog === "templates"} variant="student" title="Change template" description="Your details stay the same when you switch layouts." panelClassName="max-w-[640px]" onClose={() => setDialog(null)}>
        <LookBoxes {...look} />
        <PillButton size="compact" className="mt-5 w-full" onClick={() => setDialog(null)}>Keep {templateName}</PillButton>
      </Modal>
      <ResumePhotoDialog open={dialog === "photo"} name={content.full_name} photoAvailable={draft.photo_available} onClose={() => setDialog(photoFrom)}
        // Only they switch a photo on, since employers open this resume. One that was removed cannot be printed.
        onPhotoChanged={(available) => builder.update({ photo_available: available, ...(style.show_photo && !available ? { style: { ...style, show_photo: false } } : {}) })} />
    </div>
  );
}

const Spinner = () => <Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />;

/** Something to answer, above every step until it is. */
function Notice({ title, actions, children }: { title?: string; actions: [label: string, press: () => void, chosen?: boolean][]; children: ReactNode }) {
  return (
    <div role="status" className="rounded-[14px] border border-[#E9D9A6] bg-[#FFFAE9] px-4 pb-1 pt-3 text-[14px] leading-[21px] text-[#5C430A]">
      {title && <p className="font-semibold">{title}</p>}
      <p>{children}</p>
      <div className="flex flex-wrap gap-x-5">
        {actions.map(([label, press, chosen]) => (
          <button key={label} type="button" aria-pressed={chosen} onClick={press} className={LINK}>{chosen && <Check size={15} aria-hidden="true" />}{label}</button>
        ))}
      </div>
    </div>
  );
}

function BottomBar({ children }: { children: ReactNode }) {
  const bar = usePinnedBar();
  return (
    <div ref={bar} data-pinned-bar className="shrink-0 border-t border-[#E7E0D4] bg-[#FFFCF7] px-4 py-3 sm:px-6 lg:grid lg:grid-cols-2">
      <div className="mx-auto w-full max-w-xl lg:pr-6">{children}</div>
    </div>
  );
}
