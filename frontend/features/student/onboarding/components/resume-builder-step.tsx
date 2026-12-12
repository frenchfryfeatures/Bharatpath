"use client";
import { ResumePreviewDialog } from "@/features/student/components/resume-preview-dialog";
import { ResumePreviewViewer } from "@/features/student/components/resume-preview-viewer";

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Download, Eye, Info, Loader2, Plus, RotateCcw, Save, Send, Trash2, X } from "lucide-react";

import type { StructuredResume } from "@/components/resume/structured-resume";
import { languageProficiencyOptions } from "@/components/resume/language-proficiency";
import { PartialDateSelect } from "@/components/resume/partial-date-select";
import { parseResumeDate, resumeDatesOutOfOrder } from "@/lib/resume/resume-date";
import { AppSelect } from "@/components/ui/app-select";
import { PhoneNumberInput } from "@/components/ui/phone-number-input";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { hasPhoneMask, indianMobileError } from "@/lib/phone/indian-mobile";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { showErrorFeedback, showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { OUTLINE_BUTTON } from "./ui";
import {
  useDownloadBuilderMutation,
  useGetBuilderDraftQuery,
  useGetBuilderTemplatesQuery,
  useKeepBuilderDraftMutation,
  usePreviewBuilderMutation,
  usePushBuilderMutation,
  useResetBuilderDraftMutation,
  useSaveBuilderDraftMutation,
  DEFAULT_BUILDER_STYLE,
  type BuilderPush,
  type BuilderStyle,
  type BuilderTemplateKey,
} from "@/store/student";
import { ResumeStylePanel } from "./resume-style-panel";

import {validateReviewedResume} from "./resume-review-validation";
import contract from "@/lib/resume/editor-contract.json";
import { CityCombobox } from "@/components/ui/city-combobox";

type Experience = StructuredResume["experience"][number];
type Education = StructuredResume["education"][number];
type Project = StructuredResume["projects"][number];
type Certification = StructuredResume["certifications"][number];
type Language = StructuredResume["languages"][number];
type OtherSection = StructuredResume["other_sections"][number];
type RowErrors = Record<string, string>;
const ResumeToastValidation = createContext(false);

function showValidationFeedback(messages: string[]) {
  const visible = messages.slice(0, 3);
  if (messages.length > visible.length) visible.push('Fix the remaining entries to continue.');
  showErrorFeedback(visible.join(' '));
}

const required = (value: string, label: string) => value.trim() ? "" : `Enter ${label}.`;
const dateError = (value: string, label: string, isRequired = true) => {
  if (!value.trim()) return isRequired ? `Select ${label}.` : "";
  return parseResumeDate(value) ? "" : `Select a valid date for ${label}.`;
};

const validateExperience = (item: Experience): RowErrors => ({
  job_title: required(item.job_title, "a job title"),
  company: required(item.company, "a company"),
  start_date: dateError(item.start_date, "a start date"),
  end_date: item.is_current ? "" : dateError(item.end_date, "an end date") || (resumeDatesOutOfOrder(item.start_date, item.end_date) ? "End date must follow the start date." : ""),
});
const validateEducation = (item: Education): RowErrors => ({
  qualification: required(item.qualification, "a qualification"),
  institution: required(item.institution, "an institution"),
  start_date: dateError(item.start_date, "a start date"),
  end_date: dateError(item.end_date, "an end or expected date") || (resumeDatesOutOfOrder(item.start_date, item.end_date) ? "End date must follow the start date." : ""),
});
const validateProject = (item: Project): RowErrors => ({
  name: required(item.name, "a project name"),
  description: required(item.description, "a project description"),
  start_date: dateError(item.start_date, "a start date", false),
  end_date: dateError(item.end_date, "an end date", false) || (resumeDatesOutOfOrder(item.start_date, item.end_date) ? "End date must follow the start date." : ""),
});
const validateCertification = (item: Certification): RowErrors => ({
  name: required(item.name, "a certification name"),
  issuer: required(item.issuer, "an issuer"),
  issue_date: dateError(item.issue_date, "an issue date"),
  expiry_date: dateError(item.expiry_date, "an expiry date", false) || (resumeDatesOutOfOrder(item.issue_date, item.expiry_date) ? "Expiry date must follow the issue date." : ""),
});
const validateLanguage = (item: Language): RowErrors => ({
  name: required(item.name, "a language"),
  proficiency: required(item.proficiency, "a proficiency"),
});
const validateOtherSection = (item: OtherSection): RowErrors => ({
  heading: required(item.heading, "a section heading"),
  items: item.items.length ? "" : "Add at least one item.",
});

const input =
  "w-full rounded-lg border border-[#DDD6C7] bg-white px-3 py-2 text-[14px] text-[#0A1931] outline-none transition placeholder:text-[#9AA1AE] focus:border-[#5F4DB2] focus:ring-2 focus:ring-[#5F4DB2]/15";

const blank = {
  experience: (): Experience => structuredClone(contract.entries.experience),
  education: (): Education => structuredClone(contract.entries.education),
  project: (): Project => structuredClone(contract.entries.projects),
  certification: (): Certification => structuredClone(contract.entries.certifications),
  language: (): Language => structuredClone(contract.entries.languages),
  otherSection: (): OtherSection => structuredClone(contract.entries.other_sections),
};

/**
 * The resume builder: a form on the left, the rendered resume on the right.
 * Template and content changes stay in the editor until the candidate saves
 * or submits them.
 */
export function ResumeBuilderStep({
  onBack,
  onSubmitted,
  initialTemplate,
  initialContent,
  profileMode = false,
  profileSubmissionLabel,
  profileSubmissionDisabled = false,
  profileSubmissionNotice,
  onBeforeSubmit,
  focusSection,
  fromUpload = false,
}: {
  onBack: () => void;
  onSubmitted: (result: BuilderPush) => void | Promise<void>;
  initialTemplate?: BuilderTemplateKey;
  initialContent?: StructuredResume;
  profileMode?: boolean;
  /** Overrides the profile submission button label. */
  profileSubmissionLabel?: string;
  profileSubmissionDisabled?: boolean;
  profileSubmissionNotice?: string;
  /** Runs immediately before saving/pushing a profile resume. */
  onBeforeSubmit?: () => Promise<boolean>;
  /** The builder section to scroll to when opened from a builder resume review. */
  focusSection?: string;
  /** The current resume is the candidate's own upload: say that this rebuilds it. */
  fromUpload?: boolean;
}) {
  const draftQuery = useGetBuilderDraftQuery();
  const templates = useGetBuilderTemplatesQuery();
  const [saveDraft, saveState] = useSaveBuilderDraftMutation();
  const [resetDraft, resetState] = useResetBuilderDraftMutation();
  const [keepDraft, keepState] = useKeepBuilderDraftMutation();
  const [preview, previewState] = usePreviewBuilderMutation();
  const [download] = useDownloadBuilderMutation();
  const [push, pushState] = usePushBuilderMutation();

  const [content, setContent] = useState<StructuredResume | null>(null);
  const [template, setTemplate] = useState<BuilderTemplateKey>("classic");
  const [style, setStyle] = useState<BuilderStyle>(DEFAULT_BUILDER_STYLE);
  const [savedSnapshot, setSavedSnapshot] = useState("");
  const [pages, setPages] = useState<{ mime: string; pages: string[] } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [resetOpen, setResetOpen] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [entryTemplateSave, setEntryTemplateSave] = useState<"idle" | "saving" | "error" | "done">("idle");
  const loaded = useRef(false);
  const previewSequence = useRef(0);
  const focusedSection = useRef<string | null>(null);
  const editorScrollRef = useRef<HTMLDivElement>(null);

  const snapshot = (resume: StructuredResume, key: BuilderTemplateKey, look: BuilderStyle) => JSON.stringify([key, look, resume]);
  const selectedTemplate = template;
  const dirty = content !== null && snapshot(content, selectedTemplate, style) !== savedSnapshot;
  const busy = saveState.isLoading || pushState.isLoading || downloading || resetState.isLoading || keepState.isLoading || finalizing;

  const draw = async (resume: StructuredResume, key: BuilderTemplateKey, look: BuilderStyle) => {
    const sequence = ++previewSequence.current;
    setPages(null);
    try {
      const result = await preview({ template_key: key, content: resume, style: look }).unwrap();
      if (sequence === previewSequence.current) setPages({ mime: result.mime, pages: result.pages });
    } catch (failure) {
      if (sequence === previewSequence.current) showErrorFeedback(getApiErrorMessage(failure, "The preview could not be drawn."));
    }
  };

  const saveEntryTemplate = async (resume: StructuredResume, key: BuilderTemplateKey, look: BuilderStyle) => {
    setEntryTemplateSave("saving");
    try {
      const result = await saveDraft({ template_key: key, content: resume, style: look }).unwrap();
      setContent(result.content);
      setTemplate(result.template_key);
      setStyle(result.style);
      setSavedSnapshot(snapshot(result.content, result.template_key, result.style));
      await draw(result.content, result.template_key, result.style);
      setEntryTemplateSave("done");
    } catch (failure) {
      showErrorFeedback(getApiErrorMessage(failure, "The selected template could not be saved. Please try again."));
      setEntryTemplateSave("error");
    }
  };

  // First load: show the draft (or the first draft from onboarding) and draw it once.
  useEffect(() => {
    if (!draftQuery.data || loaded.current) return;
    loaded.current = true;
    const { content: savedContent, template_key, saved } = draftQuery.data;
    const savedStyle = draftQuery.data.style ?? DEFAULT_BUILDER_STYLE;
    const source = initialContent ?? savedContent;
    const sourcePhone = source.contacts.phone;
    const fallback = hasPhoneMask(savedContent.contacts.phone) ? "" : savedContent.contacts.phone;
    const initial = hasPhoneMask(sourcePhone)
      ? { ...source, contacts: { ...source.contacts, phone: fallback } }
      : source;
    setContent(initial);
    const chosenTemplate = initialTemplate ?? template_key;
    setTemplate(chosenTemplate);
    setStyle(savedStyle);
    // An unsaved first draft counts as changed, so the candidate is nudged to save it.
    setSavedSnapshot(saved ? snapshot(savedContent, template_key, savedStyle) : "");
    queueMicrotask(() => {
      if (profileMode && chosenTemplate !== template_key && !indianMobileError(initial.contacts.phone)) {
        void saveEntryTemplate(initial, chosenTemplate, savedStyle);
      } else {
        setEntryTemplateSave("done");
        void draw(initial, chosenTemplate, savedStyle);
      }
    });
  }, [draftQuery.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focusSection || !content || focusedSection.current === focusSection) return;
    focusedSection.current = focusSection;
    const timer = window.setTimeout(() => {
      const editorPane = editorScrollRef.current;
      const section = document.getElementById(`builder-section-${focusSection}`);
      if (editorPane && section) {
        const paneTop = editorPane.getBoundingClientRect().top;
        const sectionTop = section.getBoundingClientRect().top;
        editorPane.scrollTo({ top: editorPane.scrollTop + sectionTop - paneTop - 16, behavior: "smooth" });
      }
      section?.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [content, focusSection]);

  useEffect(() => {
    if (draftQuery.isError) showErrorFeedback("We could not load your resume details.");
  }, [draftQuery.isError]);

  useEffect(() => {
    if (!draftQuery.isError && templates.isError) showErrorFeedback("Templates could not be loaded.");
  }, [draftQuery.isError, templates.isError]);

  const validateBeforeAction = () => {
    if (!content) return false;
    const issues = validateReviewedResume(content);
    const phoneError = indianMobileError(content.contacts.phone);
    if (phoneError) issues.unshift({ path: ["contacts", "phone"], message: phoneError });
    if (!issues.length) return true;
    setShowValidation(true);
    showValidationFeedback(issues.map(issue => issue.message));
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>('[data-resume-invalid="true"]');
      (first?.matches("input, textarea, button") ? first : first?.querySelector<HTMLElement>("input, textarea, button"))?.focus();
    });
    return false;
  };

  const save = async (announce = false): Promise<boolean> => {
    if (!content || !validateBeforeAction()) return false;
    try {
      const result = await saveDraft({ template_key: selectedTemplate, content, style }).unwrap();
      setSavedSnapshot(snapshot(result.content, result.template_key, result.style));
      setContent(result.content);
      setTemplate(result.template_key);
      setStyle(result.style);
      setShowValidation(false);
      if (announce) showSuccessFeedback(profileMode
        ? "Draft saved. Press Update Bharatpath Score to use it on your profile."
        : "Draft saved.");
      await draw(result.content, result.template_key, result.style);
      return true;
    } catch (failure) {
      const message = getApiErrorMessage(failure, "Your resume could not be saved. Check the details and try again.");
      showErrorFeedback(message);
      return false;
    }
  };

  const needsSave = dirty || savedSnapshot === "";

  const onDownload = async () => {
    if (busy || !validateBeforeAction()) return;
    if (profileMode && needsSave) {
      showErrorFeedback("Save your changes before downloading the resume.");
      return;
    }
    setDownloading(true);
    try {
      if (needsSave && !(await save())) return;
      const file = await download().unwrap();
      const link = document.createElement("a");
      link.href = file.url;
      link.download = file.filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(file.url), 10_000);
    } catch (failure) {
      showErrorFeedback(getApiErrorMessage(failure, "The resume could not be downloaded."));
    } finally {
      setDownloading(false);
    }
  };

  const onSubmit = async () => {
    if (profileMode && profileSubmissionDisabled) return;
    if (!validateBeforeAction()) return;
    if (content && content.experience.length === 0 && content.education.length === 0 && content.skills.length === 0) {
      showErrorFeedback("Add experience, education, or at least one skill before submitting your resume.");
      return;
    }
    if (profileMode && onBeforeSubmit && !(await onBeforeSubmit())) return;
    if (needsSave && !(await save())) return;
    try {
      setFinalizing(true);
      await onSubmitted(await push().unwrap());
    } catch (failure) {
      const message = getApiErrorMessage(failure, profileMode ? "The Bharatpath Score could not be updated. Your saved draft is still available." : "Your resume could not be submitted. Add your name and at least one job, qualification or skill.");
      showErrorFeedback(message);
    } finally {
      setFinalizing(false);
    }
  };

  const onReset = async () => {
    try {
      const result = await resetDraft().unwrap();
      setResetOpen(false);
      setContent(result.content);
      setShowValidation(false);
      setTemplate(result.template_key);
      setStyle(result.style);
      setSavedSnapshot(snapshot(result.content, result.template_key, result.style));
      setEditorKey((key) => key + 1);
      await draw(result.content, result.template_key, result.style);
    } catch (failure) {
      showErrorFeedback(getApiErrorMessage(failure, "The resume could not be reset."));
    }
  };

  // "Keep my draft" only dismisses the offer; the draft and the editor stay as they are.
  const onKeepDraft = async () => {
    try {
      await keepDraft().unwrap();
    } catch (failure) {
      showErrorFeedback(getApiErrorMessage(failure, "We couldn't keep your draft. Please try again."));
    }
  };

  const patch = (changes: Partial<StructuredResume>) => {
    setContent((current) => (current ? { ...current, ...changes } : current));
  };
  const contacts = useMemo(() => content?.contacts, [content]);
  const entryTemplateNeedsSave = profileMode && initialTemplate && draftQuery.data
    && initialTemplate !== draftQuery.data.template_key && entryTemplateSave !== "done";

  if (draftQuery.isError)
    return (
      <div className="mx-auto max-w-lg p-8 text-center">
        <button type="button" className="mt-4 rounded-full bg-[#5F4DB2] px-5 py-2 font-semibold text-white" onClick={() => void draftQuery.refetch()}>Try again</button>
        <div className="mt-3"><button type="button" className="text-sm underline" onClick={onBack}>Back</button></div>
      </div>
    );

  if (entryTemplateNeedsSave) {
    return entryTemplateSave === "error" ? (
      <div className="mx-auto max-w-lg p-8 text-center">
        <button type="button" onClick={() => void saveEntryTemplate(draftQuery.data.content, initialTemplate, draftQuery.data.style ?? DEFAULT_BUILDER_STYLE)} className="mt-4 rounded-full bg-[#5F4DB2] px-5 py-2 text-sm font-semibold text-white">Try again</button>
        <button type="button" onClick={onBack} className="ml-3 text-sm underline">Back to profile</button>
      </div>
    ) : <div className="grid min-h-[60dvh] place-items-center gap-2 text-sm text-[#5F4DB2]"><Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" /> Saving your template…</div>;
  }

  if (!content || !contacts)
    return <div className="grid min-h-[60dvh] place-items-center text-[#5F4DB2]"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" /></div>;

  // Beside the editor on a wide screen, in a popup on a narrow one.
  const previewPages = <>
    {pages ? <ResumePreviewViewer pages={pages.pages} mime={pages.mime}/> : previewState.isError
      ? <button type="button" onClick={() => void draw(content, selectedTemplate, style)} className="mx-auto my-20 text-sm text-[#5F4DB2] underline">Retry preview</button>
      : <p className="py-20 text-center text-sm text-[#5F6B80]">Drawing your resume…</p>}
    {previewState.isLoading && <p className="text-center text-xs text-[#5F6B80]">Updating preview…</p>}
  </>;

  return (
    <div className={`flex flex-col bg-[#FFFCF7] text-[#0A1931] ${profileMode ? "h-full" : "h-dvh"}`}>
      <header className="flex flex-wrap items-center gap-3 border-b border-[#F0EBDF] bg-white px-4 py-3">
        <button type="button" onClick={onBack} disabled={busy} className="flex items-center gap-2 rounded-full border border-[#DDD6C7] px-4 py-2 text-sm font-semibold disabled:opacity-50">
          <ArrowLeft size={16} aria-hidden="true" /> Back
        </button>
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-[16px] font-semibold leading-5">{profileMode ? "Update your resume" : "Generate your resume"}</h1>
          {needsSave && <p className="text-[12px] text-[#5F6B80]">Unsaved changes. Save to keep this template, its look and your edits.</p>}
        </div>
        <button type="button" onClick={() => void save(true)} disabled={busy || !needsSave} className="flex items-center gap-2 rounded-full border border-[#5F4DB2] px-4 py-2 text-sm font-semibold text-[#5F4DB2] disabled:opacity-50">
          {saveState.isLoading && !downloading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />} Save
        </button>
        <button type="button" onClick={() => void onDownload()} disabled={busy} aria-busy={downloading} className="flex items-center gap-2 rounded-full border border-[#DDD6C7] px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {downloading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />} Download
        </button>
        <button type="button" onClick={() => void onSubmit()} disabled={busy || (profileMode && profileSubmissionDisabled)} className="flex items-center gap-2 rounded-full bg-[#5F4DB2] px-5 py-2 text-sm font-semibold text-white hover:bg-[#4A3E8F] disabled:cursor-not-allowed disabled:opacity-60">
          {pushState.isLoading || finalizing ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />} {profileMode ? profileSubmissionLabel ?? "Update Bharatpath Score" : "Submit"}
        </button>
      </header>
      {profileMode && profileSubmissionNotice && (
        <div id="builder-score-availability" role="status" className="border-b border-[#E9D9A6] bg-[#FFFAE9] px-4 py-2 text-[12px] leading-5 text-[#6B4E0A]">
          {profileSubmissionNotice}
        </div>
      )}

      {draftQuery.data?.out_of_date && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-[#E9D9A6] bg-[#FBF3D9] px-4 py-3">
          <div className="mr-auto min-w-0">
            <p className="text-[13px] font-bold text-[#6B4E0A]">A newer resume was uploaded</p>
            <p className="text-[12px] leading-5 text-[#85650F]">This draft was not filled from it. Refill replaces your draft with the new resume; keep my draft leaves your edits as they are.</p>
          </div>
          <button type="button" onClick={() => void onReset()} disabled={busy} className="flex items-center gap-2 rounded-full bg-[#5F4DB2] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#4A3E8F] disabled:opacity-60">
            {resetState.isLoading && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Refill
          </button>
          <button type="button" onClick={() => void onKeepDraft()} disabled={busy} className="flex items-center gap-2 rounded-full border border-[#C9B46A] bg-white px-4 py-2 text-[13px] font-semibold text-[#6B4E0A] disabled:opacity-60">
            {keepState.isLoading && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Keep my draft
          </button>
        </div>
      )}

      <div className="flex justify-end border-b border-[#F0EBDF] px-4 py-2 lg:hidden">
        <button type="button" onClick={() => setPreviewOpen(true)} className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-[13px] font-semibold ${OUTLINE_BUTTON}`}>
          <Eye size={16} aria-hidden="true" /> Preview resume
        </button>
      </div>
      {previewOpen && <ResumePreviewDialog onClose={() => setPreviewOpen(false)}>{previewPages}</ResumePreviewDialog>}

      <div className="grid min-h-0 flex-1 lg:grid-cols-2">
        <div ref={editorScrollRef} className="min-h-0 overflow-y-auto px-4 py-5 sm:px-6">
          <div key={editorKey} className="mx-auto flex max-w-xl flex-col gap-6">
            <p className="text-[13px] leading-5 text-[#3A4761]">
              {profileMode ? "The preview shows your current details and template. Save your changes before downloading." : "We filled this in from your onboarding answers. Correct anything, add your projects, then press Save to keep your changes."}
            </p>

            <Section title="Template" action={
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => setResetOpen(true)} disabled={busy} className="flex items-center gap-1 text-xs text-[#5F6B80] underline disabled:opacity-50"><RotateCcw size={12} aria-hidden="true" /> Refill</button>
                <InfoHint label="What does Refill do?">
                  <strong className="mb-1 block text-[#0A1931]">What Refill does</strong>
                  Fills the editor again from your uploaded resume, replacing your edits. Anything your resume doesn&apos;t mention comes from your profile. Your template and style stay the same.
                </InfoHint>
              </div>
            }>
              {fromUpload && (
                <p role="note" className="rounded-xl border border-[#E9D9A8] bg-[#FFF8E5] px-3 py-2 text-[12px] leading-5 text-[#5C4A12]">
                  <strong>Uses a Bharatpath template.</strong> Your resume is rebuilt in the template you pick. Your uploaded file stays unchanged until you press Update Bharatpath Score.
                </p>
              )}
              {templates.isLoading && <p className="flex items-center gap-2 text-[12px] text-[#5F6B80]"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading templates…</p>}
              {templates.isError && <button type="button" onClick={() => void templates.refetch()} className="self-start text-xs text-[#5F4DB2] underline">Retry loading templates</button>}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Resume template">
                {(templates.data?.templates ?? []).map((item) => (
                  <button key={item.key} type="button" role="radio" aria-checked={selectedTemplate === item.key} disabled={busy} onClick={() => { if (item.key === selectedTemplate) return; setTemplate(item.key); void draw(content, item.key, style); }}
                    className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${selectedTemplate === item.key ? "border-[#5F4DB2] bg-[#F1EAF7]" : "border-[#DDD6C7] bg-white hover:border-[#5F4DB2]"}`}>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold"><span className="whitespace-nowrap">{item.name}</span><span className="whitespace-nowrap rounded-full bg-[#F7F4EC] px-2 py-0.5 text-[10px] font-medium text-[#5F6B80]">{item.columns === 2 ? "Two column" : "One column"}</span></span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-[#5F6B80]">{item.description}</span>
                  </button>
                ))}
              </div>
              <p className="text-[12px] leading-5 text-[#5F6B80]">Choose a template to preview it with your current details. Save to keep your choice.</p>
            </Section>

            <Section title="Font, colour and photo">
              <ResumeStylePanel
                template={(templates.data?.templates ?? []).find((item) => item.key === selectedTemplate)}
                fonts={templates.data?.fonts ?? []}
                accents={templates.data?.accents ?? []}
                style={style}
                photoAvailable={draftQuery.data?.photo_available ?? false}
                disabled={busy}
                onChange={(next) => { setStyle(next); void draw(content, selectedTemplate, next); }}
              />
            </Section>

            <ResumeToastValidation.Provider value={true}>
              <ResumeContentFields content={content} onChange={patch} showValidation={showValidation} />
            </ResumeToastValidation.Provider>

          </div>
        </div>

        <div className="hidden min-h-0 flex-col border-l border-[#F0EBDF] bg-[#EFEBE0] p-4 sm:p-6 lg:flex" aria-label="Resume preview">
          {previewPages}
        </div>
      </div>
      <ConfirmModal
        open={resetOpen}
        variant="student"
        icon={<RotateCcw size={18} aria-hidden="true" />}
        title="Refill your resume?"
        description="Your edits will be replaced with the details from your uploaded resume and your profile."
        confirmLabel="Refill resume"
        cancelLabel="Keep edits"
        confirmLoading={resetState.isLoading}
        onClose={() => setResetOpen(false)}
        onConfirm={() => void onReset()}
      />
    </div>
  );
}

/** An (i) that explains a control: opens on hover or focus, and on tap where there is no hover. */
function InfoHint({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <span ref={ref} className="relative inline-flex"
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setOpen(false); }}>
      <button type="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
        onClick={() => setOpen(true)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
        className="grid size-6 place-items-center rounded-full text-[#5F6B80] transition-colors hover:bg-[#F1EAF7] hover:text-[#5F4DB2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/40">
        <Info size={15} aria-hidden="true" />
      </button>
      {open && (
        // The padding, not a margin, so the pointer can travel into the box without leaving.
        <span id={id} role="tooltip" className="absolute right-0 top-full z-20 w-64 pt-1.5">
          <span className="block rounded-xl border border-[#E7E0D4] bg-white p-3 text-left text-[12px] font-normal leading-5 text-[#3A4761] shadow-[0_10px_24px_rgba(10,25,49,0.12)]">{children}</span>
        </span>
      )}
    </span>
  );
}

function Section({ id, title, action, children }: { id?: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-3 scroll-mt-4 rounded-2xl border border-[#E7E0D4] bg-white p-4">
      <div className="flex items-center justify-between gap-3"><h2 className="text-[15px] font-semibold">{title}</h2>{action}</div>
      {children}
    </section>
  );
}

const Row = ({ children }: { children: ReactNode }) => <div className="grid gap-3 sm:grid-cols-2">{children}</div>;

export function ResumeContentFields({content,onChange,showValidation=false}:{content:StructuredResume;onChange:(next:StructuredResume)=>void;showValidation?:boolean}) {
 const contacts=content.contacts;
 const patch=(values:Partial<StructuredResume>)=>onChange({...content,...values});
 return <>
            <Section id="builder-section-about" title="About you">
              <Text label="Full name" value={content.full_name} onChange={(full_name) => patch({ full_name })} error={showValidation ? required(content.full_name, "your full name") : ""} />
              <Text label="Headline" value={content.headline} onChange={(headline) => patch({ headline })} placeholder="e.g. Data Analyst" />
              <Text label="City" city value={content.location} onChange={(location) => patch({ location })} />
              <Text label="Summary" value={content.summary} onChange={(summary) => patch({ summary })} multiline placeholder="Two or three lines about your work." />
            </Section>

            <Section id="builder-section-contacts" title="Contact and links">
              <Text label="Email" error={showValidation ? validateReviewedResume(content).find(issue=>issue.path.join(".") === "contacts.email")?.message : undefined} value={contacts.email} onChange={(email) => patch({ contacts: { ...contacts, email } })} />
              <ResumePhoneField phone={contacts.phone} onChange={(phone) => patch({ contacts: { ...contacts, phone } })} showValidation={showValidation} />
              <Text label="LinkedIn" value={contacts.linkedin} onChange={(linkedin) => patch({ contacts: { ...contacts, linkedin } })} />
              <Text label="GitHub" value={contacts.github} onChange={(github) => patch({ contacts: { ...contacts, github } })} />
              <Text label="Website" value={contacts.website} onChange={(website) => patch({ contacts: { ...contacts, website } })} />
              {([['behance','Behance'],['instagram','Instagram'],['tiktok','TikTok'],['pinterest','Pinterest'],['x_twitter','X / Twitter'],['medium','Medium'],['dev_to','DEV Community'],['stack_overflow','Stack Overflow']] as const).map(([key,label])=><Text key={key} label={label} value={contacts[key]} onChange={value=>patch({contacts:{...contacts,[key]:value}})}/>)}
              <Repeater items={contacts.others} validate={item=>({label:required(item.label,"a link label"),url:required(item.url,"a link URL")})} showErrors={showValidation} blank={()=>structuredClone(contract.entries.others)} onChange={others=>patch({contacts:{...contacts,others}})} addLabel="Add another link" render={(item,set)=><Row><Text label="Link label" value={item.label} onChange={label=>set({label})}/><Text label="URL" value={item.url} onChange={url=>set({url})}/></Row>}/>

            </Section>

            <Section id="builder-section-experience" title="Experience">
              <Repeater items={content.experience} blank={blank.experience} validate={validateExperience} showErrors={showValidation} onChange={(experience) => patch({ experience })} addLabel="Add experience" empty="Freshers can leave this empty."
                render={(item, set, errors) => (<>
                  <Row><Text label="Job title" value={item.job_title} onChange={(job_title) => set({ job_title })} error={errors.job_title} /><Text label="Company" value={item.company} onChange={(company) => set({ company })} error={errors.company} /></Row>
                  <Row><PartialDateField label="Start date" value={item.start_date} onChange={(start_date) => set({ start_date })} error={errors.start_date} />
                    <PartialDateField label="End date" value={item.is_current ? "" : item.end_date} disabled={item.is_current} onChange={(end_date) => set({ end_date })} error={errors.end_date} /></Row>
                  <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={item.is_current} onChange={(event) => set({ is_current: event.target.checked, end_date: event.target.checked ? "" : item.end_date })} /> I work here now</label>
                  <Text label="Location" city value={item.location} onChange={(location) => set({ location })} />
                  <Text label="Employment type" value={item.employment_type} onChange={employment_type=>set({employment_type})}/>
                  <Text label="What you did" value={item.description} onChange={(description) => set({ description })} multiline />
                  <ListText label="Highlights (one per line)" value={item.highlights} onChange={(highlights) => set({ highlights })} lines />
                  <ListText label="Skills used (comma separated)" value={item.skills_used} onChange={skills_used=>set({skills_used})}/>
                </>)} />
            </Section>

            <Section id="builder-section-education" title="Education">
              <Repeater items={content.education} blank={blank.education} validate={validateEducation} showErrors={showValidation} onChange={(education) => patch({ education })} addLabel="Add education"
                render={(item, set, errors) => (<>
                  <Row><Text label="Qualification" value={item.qualification} onChange={(qualification) => set({ qualification })} placeholder="B.Com" error={errors.qualification} /><Text label="Field of study" value={item.field_of_study} onChange={(field_of_study) => set({ field_of_study })} /></Row>
                  <Text label="Institution" value={item.institution} onChange={(institution) => set({ institution })} error={errors.institution} />
                  <Text label="Institution city" city value={item.location} onChange={(location) => set({ location })} placeholder="e.g. Mumbai" />
                  <Row><PartialDateField label="Start date" value={item.start_date} onChange={(start_date) => set({ start_date })} error={errors.start_date} /><PartialDateField label="End / expected date" value={item.end_date} onChange={(end_date) => set({ end_date })} error={errors.end_date} /></Row>
                  <Text label="Grade" value={item.grade} onChange={(grade) => set({ grade })} placeholder="8.4 CGPA" />
                  <Text label="Description" value={item.description} onChange={description=>set({description})} multiline/>
                </>)} />
            </Section>

            <Section id="builder-section-skills" title="Skills">
              <BadgeListField label="Skills" singular="skill" value={content.skills} onChange={(skills) => patch({ skills })} maxItems={150} maxLength={300} />
            </Section>

            <Section id="builder-section-projects" title="Projects">
              <Repeater items={content.projects} blank={blank.project} validate={validateProject} showErrors={showValidation} onChange={(projects) => patch({ projects })} addLabel="Add a project" empty="Add projects to make your resume stronger."
                render={(item, set, errors) => (<>
                  <Row><Text label="Project name" value={item.name} onChange={(name) => set({ name })} error={errors.name} /><Text label="Your role" value={item.role} onChange={(role) => set({ role })} /></Row>
                  <Text label="Description" value={item.description} onChange={(description) => set({ description })} multiline placeholder="What it does and what you built." error={errors.description} />
                  <ListText label="Technologies (comma separated)" value={item.technologies} onChange={(technologies) => set({ technologies })} />
                  <Text label="Link" value={item.url} onChange={(url) => set({ url })} />
                  <Row><PartialDateField label="Start date" value={item.start_date} onChange={(start_date) => set({ start_date })} error={errors.start_date} /><PartialDateField label="End date" value={item.end_date} onChange={(end_date) => set({ end_date })} error={errors.end_date} /></Row>
                </>)} />
            </Section>

            <Section id="builder-section-certifications" title="Certifications">
              <Repeater items={content.certifications} blank={blank.certification} validate={validateCertification} showErrors={showValidation} onChange={(certifications) => patch({ certifications })} addLabel="Add certification"
                render={(item, set, errors) => (<>
                  <Row><Text label="Name" value={item.name} onChange={(name) => set({ name })} error={errors.name} /><Text label="Issued by" value={item.issuer} onChange={(issuer) => set({ issuer })} error={errors.issuer} /></Row>
                  <Row><PartialDateField label="Issue date" value={item.issue_date} onChange={(issue_date) => set({ issue_date })} error={errors.issue_date} /><PartialDateField label="Expiry date" value={item.expiry_date} onChange={(expiry_date) => set({ expiry_date })} error={errors.expiry_date} /></Row>
                  <Text label="Credential ID" value={item.credential_id} onChange={credential_id=>set({credential_id})}/>
                  <Text label="Credential URL" value={item.url} onChange={url=>set({url})}/>

                </>)} />
            </Section>

            <Section id="builder-section-languages" title="Languages">
              <Repeater items={content.languages} blank={blank.language} validate={validateLanguage} showErrors={showValidation} onChange={(languages) => patch({ languages })} addLabel="Add language"
                render={(item, set, errors) => (
                  <Row><Text label="Language" value={item.name} onChange={(name) => set({ name })} error={errors.name} /><ProficiencyField value={item.proficiency} onChange={(proficiency) => set({ proficiency })} error={errors.proficiency} /></Row>
                )} />
            </Section>

            <Section id="builder-section-achievements-and-interests" title="Achievements and interests">
              <BadgeListField label="Achievements" singular="achievement" value={content.achievements} onChange={(achievements) => patch({ achievements })} maxItems={60} maxLength={5000} />
              <BadgeListField label="Interests" singular="interest" value={content.interests} onChange={(interests) => patch({ interests })} maxItems={40} maxLength={300} />
            </Section>
            <Section id="builder-section-other-sections" title="Other sections">
              <Repeater items={content.other_sections} blank={blank.otherSection} validate={validateOtherSection} showErrors={showValidation} onChange={(other_sections) => patch({ other_sections })} addLabel="Add other section" empty="Add an extra section for details that do not fit elsewhere."
                render={(item, set, errors) => <><Text label="Section heading" value={item.heading} onChange={(heading) => set({ heading })} error={errors.heading} /><ListText label="Items (one per line)" value={item.items} onChange={(items) => set({ items })} lines /></>} />
            </Section>
 </>;
}

function Text({ label, value, onChange, multiline, placeholder, disabled, error, city }: {
  label: string; value: string; onChange: (value: string) => void; multiline?: boolean; placeholder?: string; disabled?: boolean; error?: string;
  /** Suggest Indian cities as the user types. */
  city?: boolean;
}) {
  const errorId = useId();
  const toastValidation = useContext(ResumeToastValidation);
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[12px] font-semibold text-[#3A4761]">{label}</span>
      {multiline
        ? <textarea className={`${input} min-h-20 resize-y ${error ? "border-red-500" : ""}`} value={value} placeholder={placeholder} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} data-resume-invalid={error ? "true" : undefined} onChange={(event) => onChange(event.target.value)} />
        : city
          ? <CityCombobox inputClassName={`${input} w-full disabled:bg-[#F7F4EC] ${error ? "border-red-500" : ""}`} value={value} disabled={disabled} placeholder={placeholder ?? "Search a city"} invalid={Boolean(error)} describedBy={error ? errorId : undefined} onChange={onChange} />
          : <input className={`${input} disabled:bg-[#F7F4EC] ${error ? "border-red-500" : ""}`} value={value} disabled={disabled} placeholder={placeholder} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} data-resume-invalid={error ? "true" : undefined} onChange={(event) => onChange(event.target.value)} />}
      {error && <span id={errorId} className={toastValidation ? "sr-only" : "text-xs text-red-700"}>{error}</span>}
    </label>
  );
}

function ResumePhoneField({ phone, onChange, showValidation }: { phone: string; onChange: (phone: string) => void; showValidation: boolean }) {
  const builder = useContext(ResumeToastValidation);
  const invalid = builder && showValidation && Boolean(indianMobileError(phone));
  return (
    <div className="flex min-w-0 flex-col gap-1" data-resume-invalid={invalid ? "true" : undefined}>
      <span className="text-[12px] font-semibold text-[#3A4761]">Phone</span>
      <PhoneNumberInput variant="student-compact" value={phone} onChange={onChange} ariaLabel="Phone"
        inputClassName={input} indianMobile={builder} ariaInvalid={invalid} />
    </div>
  );
}

const selectClass = "[&>button]:h-[42px] [&>button]:text-[13px] [&>button>span]:font-medium";

function PartialDateField({ label, value, onChange, disabled = false, error }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean; error?: string;
}) {
  const errorId = useId();
  const toastValidation = useContext(ResumeToastValidation);
  return (
    <div className="flex min-w-0 flex-col gap-1" role="group" aria-label={label} data-resume-invalid={error ? "true" : undefined}>
      <span className="text-[12px] font-semibold text-[#3A4761]">{label}</span>
      <PartialDateSelect label={label} value={value} onChange={onChange} disabled={disabled}
        invalid={Boolean(error)} describedBy={error ? errorId : undefined} variant="student-compact" />
      {error && <span id={errorId} className={toastValidation ? "sr-only" : "text-xs text-red-700"}>{error}</span>}
    </div>
  );
}

function ProficiencyField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  const errorId = useId();
  const toastValidation = useContext(ResumeToastValidation);
  return (
    <div className="flex min-w-0 flex-col gap-1" role="group" aria-label="Proficiency" aria-describedby={error ? errorId : undefined} data-resume-invalid={error ? "true" : undefined}>
      <span className="text-[12px] font-semibold text-[#3A4761]">Proficiency</span>
      <AppSelect value={value} onChange={onChange} options={languageProficiencyOptions(value)}
        ariaLabel="Proficiency" placeholder="Select proficiency" variant="student-compact" menuPlacement="auto" portal className={selectClass} />
      {error && <span id={errorId} className={toastValidation ? "sr-only" : "text-xs text-red-700"}>{error}</span>}
    </div>
  );
}

function BadgeListField({ label, singular, value, onChange, maxItems, maxLength }: {
  label: string; singular: string; value: string[]; onChange: (value: string[]) => void; maxItems: number; maxLength: number;
}) {
  const inputId = useId();
  const messageId = useId();
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const toastValidation = useContext(ResumeToastValidation);
  const reportError = (message: string) => {
    setMessage(message);
    if (toastValidation) showErrorFeedback(message);
  };

  const add = () => {
    const parts = draft.split(singular === "achievement" ? /\r?\n/ : /[,\r\n]+/).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) return;
    const next = [...value];
    for (const part of parts) {
      if (part.length > maxLength) {
        reportError(`Keep each ${singular} under ${maxLength} characters.`);
        return;
      }
      if (next.some((existing) => existing.toLocaleLowerCase() === part.toLocaleLowerCase())) continue;
      if (next.length >= maxItems) {
        reportError(`You can add up to ${maxItems} ${label.toLowerCase()}.`);
        return;
      }
      next.push(part);
    }
    if (next.length !== value.length) onChange(next);
    setDraft("");
    setMessage("");
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-[12px] font-semibold text-[#3A4761]">{label}</label>
      <input id={inputId} className={input} value={draft} maxLength={maxLength} placeholder={`Type a ${singular} and press Enter`}
        aria-describedby={message ? messageId : undefined} aria-invalid={Boolean(message)}
        onChange={(event) => { setDraft(event.target.value); setMessage(""); }}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }}
        onBlur={add} />
      {message && <p id={messageId} role={toastValidation ? undefined : "alert"} className={toastValidation ? "sr-only" : "text-xs text-red-700"}>{message}</p>}
      {value.length > 0 && <ul className="flex flex-wrap gap-2" aria-label={`Added ${label.toLowerCase()}`}>
        {value.map((item, index) => (
          <li key={`${item}-${index}`} className="flex max-w-full items-center gap-1.5 rounded-full border border-[#D6C9F0] bg-[#F1EAF7] py-1 pl-3 pr-1.5 text-xs font-medium text-[#4A3E8F]">
            <span className="min-w-0 break-words">{item}</span>
            <button type="button" aria-label={`Remove ${singular}: ${item}`} onClick={() => onChange(value.filter((_, position) => position !== index))}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-[#E2D6F5] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]">
              <X size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>}
    </div>
  );
}

/** A list typed as one text box; the raw text is kept so a trailing comma is not eaten. */
function ListText({ label, value, onChange, lines }: { label: string; value: string[]; onChange: (value: string[]) => void; lines?: boolean }) {
  const separator = lines ? /\n/ : /,|\n/;
  const [text, setText] = useState(value.join(lines ? "\n" : ", "));
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] font-semibold text-[#3A4761]">{label}</span>
      <textarea className={`${input} min-h-16 resize-y`} value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange(event.target.value.split(separator).map((item) => item.trim()).filter(Boolean));
        }} />
    </label>
  );
}

function Repeater<T>({ items, blank: makeBlank, onChange, render, validate, showErrors, addLabel, empty }: {
  items: T[]; blank: () => T; onChange: (items: T[]) => void; addLabel: string; empty?: string;
  validate: (item: T) => RowErrors; showErrors: boolean;
  render: (item: T, set: (changes: Partial<T>) => void, errors: RowErrors) => ReactNode;
}) {
  const [keys, setKeys] = useState(() => items.map((_, index) => index));
  const counter = useRef(items.length);
  const [attempted, setAttempted] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const toastValidation = useContext(ResumeToastValidation);

  const add = () => {
    const messages = items.flatMap(item => Object.values(validate(item)).filter(Boolean));
    if (messages.length) {
      setAttempted(true);
      if (toastValidation) showValidationFeedback(messages);
      requestAnimationFrame(() => {
        const first = groupRef.current?.querySelector<HTMLElement>('[data-resume-invalid="true"]');
        (first?.matches("input, textarea, button") ? first : first?.querySelector<HTMLElement>("input, textarea, button"))?.focus();
      });
      return;
    }
    setAttempted(false);
    const nextKey = counter.current++;
    setKeys((current) => [...current, nextKey]);
    onChange([...items, makeBlank()]);
  };
  return (
    <div ref={groupRef} className="flex flex-col gap-3">
      {items.length === 0 && empty && <p className="text-[13px] text-[#5F6B80]">{empty}</p>}
      {items.map((item, index) => (
        <div key={keys[index] ?? index} className="flex flex-col gap-3 rounded-xl border border-[#EFE9DB] bg-[#FFFCF7] p-3">
          {render(item, (changes) => onChange(items.map((current, position) => (position === index ? { ...current, ...changes } : current))), attempted || showErrors ? validate(item) : {})}
          <button type="button" onClick={() => { setKeys((current) => current.filter((_, position) => position !== index)); onChange(items.filter((_, position) => position !== index)); }}
            className="flex items-center gap-1 self-end text-xs text-[#9A3B42] underline"><Trash2 size={12} aria-hidden="true" /> Remove</button>
        </div>
      ))}
      <button type="button" onClick={add}
        className="flex items-center gap-2 self-start rounded-full border border-dashed border-[#5F4DB2] px-4 py-2 text-sm font-semibold text-[#5F4DB2]"><Plus size={14} aria-hidden="true" /> {addLabel}</button>
    </div>
  );
}
