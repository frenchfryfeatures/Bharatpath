"use client";

/** Create or edit one assessment: where it sits, its rules, its questions, and publishing it. */

import { useState, type FormEvent } from "react";
import { Eye, Pencil, Plus } from "lucide-react";

import { Skeleton } from "@/components/common/loading";
import { ConfirmModal, ErrorState } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { getApiErrorCode, getApiErrorParams } from "@/lib/api/error-message";
import { showAdminFeedback } from "@/store/admin";
import {
  type AdminAssessmentView,
  type AdminCourse,
  type MarksMode,
  type ReviewPolicy,
  useCreateAdminCourseAssessmentMutation,
  useGetAdminCourseAssessmentQuery,
  usePublishAdminCourseAssessmentMutation,
  useUpdateAdminCourseAssessmentMutation,
} from "@/store/api/admin-api";
import { useAppDispatch } from "@/store/hooks";

import { FormField, INPUT_HEIGHT, a11y, inputClass } from "../shared/form";
import { type EditorQuestion, MAX_QUESTIONS, type QuestionType, addQuestion, fromDefinition, issueText, issues, moveQuestion, toDefinition, unsavable } from "./assessment-form";
import { AssessmentPreview } from "./assessment-preview";
import type { Anchor } from "./course-card";
import { CourseDrawer, FormAlert, StatusPill, editorError } from "./course-parts";
import { MarksToggle } from "./marks-panel";
import { QuestionEditor } from "./question-editor";

export type AssessmentTarget = { anchor: Anchor } | { id: string };

type Settings = { title: string; required: boolean; pass: string; attempts: string; cooldown: string; review: ReviewPolicy };
type SettingErrors = Partial<Record<"title" | "pass" | "attempts" | "cooldown", string>>;

const REVIEW: Array<{ value: ReviewPolicy; label: string }> = [
  { value: "AFTER_PASS_OR_EXHAUSTED", label: "After passing, or when attempts run out" },
  { value: "AFTER_EVERY_ATTEMPT", label: "After every attempt" },
  { value: "NEVER", label: "Never" },
];
const ADD: Array<{ type: QuestionType; label: string }> = [
  { type: "SINGLE", label: "One answer" },
  { type: "MULTI", label: "Several answers" },
  { type: "NUMBER", label: "Number" },
];

function settingsOf(view: AdminAssessmentView | null): Settings {
  return {
    title: view?.title ?? "",
    required: view?.required ?? true,
    pass: String(view?.pass_percent ?? 70),
    attempts: String(view?.max_attempts ?? 3),
    cooldown: String(view?.cooldown_hours ?? 24),
    review: view?.review_policy ?? "AFTER_PASS_OR_EXHAUSTED",
  };
}

function whole(value: string, min: number, max: number): string | undefined {
  const number = /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  return number >= min && number <= max ? undefined : `Use a whole number from ${min} to ${max}.`;
}

/** "Lesson: Introduction", for the places an assessment can follow. */
function places(course: AdminCourse) {
  return [
    { value: "COURSE", label: "The whole course (final assessment)" },
    ...course.modules.filter((module) => module.active).flatMap((module) => [
      { value: `MODULE:${module.id}`, label: `Module: ${module.title}` },
      ...module.lessons.filter((lesson) => lesson.active).map((lesson) => ({ value: `LESSON:${lesson.id}`, label: `Lesson: ${lesson.title}` })),
    ]),
  ];
}
const placeOf = (anchor: Anchor) => (anchor.kind === "COURSE" ? "COURSE" : `${anchor.kind}:${anchor.id}`);

function placeName(course: AdminCourse, view: AdminAssessmentView) {
  const parent = course.modules.find((item) => item.id === view.module_id);
  const lesson = course.modules.flatMap((item) => item.lessons).find((item) => item.id === view.lesson_id);
  if (view.anchor_kind === "LESSON") return `Follows the lesson “${lesson?.title ?? "removed"}”.`;
  if (view.anchor_kind === "MODULE") return `Follows the module “${parent?.title ?? "removed"}”.`;
  return "Follows the whole course.";
}

export function AssessmentEditor({ course, target, onClose }: { course: AdminCourse; target: AssessmentTarget; onClose: () => void }) {
  if ("anchor" in target) return <EditorForm course={course} initial={null} anchor={target.anchor} onClose={onClose} />;
  return <LoadedEditor course={course} id={target.id} onClose={onClose} />;
}

function LoadedEditor({ course, id, onClose }: { course: AdminCourse; id: string; onClose: () => void }) {
  // Fresh each time it is opened: someone else may have edited it since.
  const { currentData, error, isFetching, refetch } = useGetAdminCourseAssessmentQuery(id, { refetchOnMountOrArgChange: true });
  const [opened, setOpened] = useState<AdminAssessmentView | null>(null);
  // Held from the first answer on, so a refresh after saving never replaces what is being typed.
  if (!opened && currentData && !isFetching) setOpened(currentData);
  if (opened) return <EditorForm course={course} initial={opened} anchor={{ kind: "COURSE" }} onClose={onClose} />;
  return (
    <CourseDrawer title="Assessment" description="Loading its questions." onClose={onClose} wide>
      {error
        ? <ErrorState error={error} fallback="The assessment could not be loaded." onRetry={() => refetch()} />
        : <div className="space-y-3"><Skeleton className="h-10 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>}
    </CourseDrawer>
  );
}

function EditorForm({ course, initial, anchor, onClose }: { course: AdminCourse; initial: AdminAssessmentView | null; anchor: Anchor; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const [saved, setSaved] = useState(initial);
  const [place, setPlace] = useState(placeOf(anchor));
  const [settings, setSettings] = useState(() => settingsOf(initial));
  const [content, setContent] = useState<{ mode: MarksMode; questions: EditorQuestion[] }>(() => (initial ? fromDefinition(initial.definition) : { mode: "AUTOMATIC", questions: addQuestion([], "SINGLE") }));
  const [errors, setErrors] = useState<SettingErrors>({});
  const [formError, setFormError] = useState<string | string[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [create, createState] = useCreateAdminCourseAssessmentMutation();
  const [update, updateState] = useUpdateAdminCourseAssessmentMutation();
  const [publish, publishState] = usePublishAdminCourseAssessmentMutation();
  const canPublish = useMayAct("courses.publish");
  const busy = createState.isLoading || updateState.isLoading || publishState.isLoading;

  const { mode, questions } = content;
  const set = (patch: Partial<Settings>) => setSettings((old) => ({ ...old, ...patch }));
  const setQuestions = (next: EditorQuestion[]) => setContent((old) => ({ ...old, questions: next }));
  const definition = toDefinition(mode, questions);
  const contentKey = JSON.stringify(definition);
  const [savedContent, setSavedContent] = useState(initial ? contentKey : "");
  const contentChanged = contentKey !== savedContent;
  const dirty = saved
    ? contentChanged || JSON.stringify(settings) !== JSON.stringify(settingsOf(saved))
    : Boolean(settings.title.trim()) || questions.some((question) => question.prompt.trim());
  const waiting = issues(questions, mode);

  function fail(error: unknown) {
    const codes = getApiErrorParams(error)?.issues;
    if (getApiErrorCode(error) === "assessment_not_publishable" && Array.isArray(codes)) setFormError(codes.map((code) => issueText(String(code))));
    else setFormError(editorError(error));
  }

  /** The saved assessment, or null when something on the form has to change first. */
  async function persist(): Promise<AdminAssessmentView | null> {
    setFormError(null);
    const title = settings.title.trim();
    const found: SettingErrors = {
      title: title ? undefined : "Enter a title.",
      pass: whole(settings.pass, 1, 100),
      attempts: whole(settings.attempts, 1, 100),
      cooldown: whole(settings.cooldown, 0, 8760),
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) { setFormError("Check the highlighted fields."); return null; }
    const problem = unsavable(questions);
    if (problem) { setFormError(problem); return null; }
    if (saved && !dirty) return saved;
    const body = {
      title,
      required: settings.required,
      pass_percent: Number(settings.pass),
      max_attempts: Number(settings.attempts),
      cooldown_hours: Number(settings.cooldown),
      review_policy: settings.review,
    };
    try {
      let view: AdminAssessmentView;
      if (saved) {
        // Questions go only when they changed: each send is a new version.
        view = await update({ id: saved.id, body: contentChanged ? { ...body, definition } : body }).unwrap();
      } else {
        const [kind, id] = place.split(":") as [Anchor["kind"], string | undefined];
        view = await create({ code: course.code, body: { ...body, anchor_kind: kind, lesson_id: kind === "LESSON" ? id : null, module_id: kind === "MODULE" ? id : null, definition } }).unwrap();
      }
      setSaved(view);
      setSettings(settingsOf(view));
      setSavedContent(contentKey);
      return view;
    } catch (error) { fail(error); return null; }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await persist()) dispatch(showAdminFeedback(saved ? "Assessment saved." : "Assessment saved as a draft."));
  }
  async function setPublished(published: boolean) {
    const view = published ? await persist() : saved;
    if (!view) return;
    setFormError(null);
    try {
      setSaved(await publish({ id: view.id, published }).unwrap());
      dispatch(showAdminFeedback(published ? "Assessment published." : "Assessment taken down. It is a draft again."));
      if (published) onClose();
    } catch (error) { fail(error); }
  }
  async function toggleActive() {
    if (!saved) return;
    setFormError(null);
    try {
      setSaved(await update({ id: saved.id, body: { active: !saved.active } }).unwrap());
      dispatch(showAdminFeedback(saved.active ? "Assessment switched off." : "Assessment switched on."));
    } catch (error) { fail(error); }
  }
  const close = () => { if (dirty) setLeaving(true); else onClose(); };

  const live = saved?.status === "PUBLISHED";
  return (
    <CourseDrawer
      title={previewing ? "Preview" : saved ? "Edit assessment" : "Add assessment"}
      description={saved ? placeName(course, saved) : "Saved as a draft first. Students see it only once you publish it."}
      headerExtra={saved ? <StatusPill active={live && saved.active} activeText="Published" inactiveText={saved.active ? "Draft" : "Switched off"} /> : null}
      onClose={close}
      // While the question about unsaved changes is up, Escape answers that and not this.
      closeDisabled={busy || leaving}
      wide
    >
      <ConfirmModal
        open={leaving}
        title="Leave without saving?"
        description="The changes you made to this assessment will be lost."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        tone="danger"
        icon={<Pencil size={17} />}
        onClose={() => setLeaving(false)}
        onConfirm={onClose}
      />
      {previewing && saved ? <AssessmentPreview assessmentId={saved.id} questions={questions} onBack={() => setPreviewing(false)} /> : (
        <form onSubmit={submit} noValidate className="space-y-5">
          <FormField id="assessment-title" label="Title" error={errors.title}>
            <input {...a11y("assessment-title", errors.title)} value={settings.title} maxLength={200} autoFocus={!saved} onChange={(event) => set({ title: event.target.value })} placeholder="e.g. Check your understanding" className={inputClass(Boolean(errors.title), INPUT_HEIGHT)} />
          </FormField>
          {saved ? null : (
            <FormField id="assessment-place" label="Comes after" hint="Students open it once they have watched this. It never blocks later videos. This can't be changed later.">
              <SelectDropdown id="assessment-place" ariaLabel="What the assessment comes after" options={places(course)} value={place} onChange={setPlace} />
            </FormField>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="assessment-pass" label="Pass mark (%)" error={errors.pass}>
              <input {...a11y("assessment-pass", errors.pass)} inputMode="numeric" maxLength={3} value={settings.pass} onChange={(event) => set({ pass: event.target.value })} className={inputClass(Boolean(errors.pass), INPUT_HEIGHT)} />
            </FormField>
            <FormField id="assessment-attempts" label="Attempts" error={errors.attempts}>
              <input {...a11y("assessment-attempts", errors.attempts)} inputMode="numeric" maxLength={3} value={settings.attempts} onChange={(event) => set({ attempts: event.target.value })} className={inputClass(Boolean(errors.attempts), INPUT_HEIGHT)} />
            </FormField>
            <FormField id="assessment-cooldown" label="Wait after that (hours)" error={errors.cooldown}>
              <input {...a11y("assessment-cooldown", errors.cooldown)} inputMode="numeric" maxLength={4} value={settings.cooldown} onChange={(event) => set({ cooldown: event.target.value })} className={inputClass(Boolean(errors.cooldown), INPUT_HEIGHT)} />
            </FormField>
          </div>
          <FormField id="assessment-review" label="Show correct answers and reasons">
            <SelectDropdown id="assessment-review" ariaLabel="When a student sees the correct answers" options={REVIEW} value={settings.review} onChange={(review) => set({ review: review as ReviewPolicy })} />
          </FormField>
          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" checked={settings.required} onChange={(event) => set({ required: event.target.checked })} className="mt-0.5 h-4 w-4 accent-[#5b4fcf]" />
            <span>
              <span className="block text-[12px] font-semibold text-[#344054]">Required to complete the course</span>
              <span className="text-[11px] text-[#7b8494]">An optional one is offered but never counts toward the percentage.</span>
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0f3] pt-4">
            <div className="min-w-0 flex-1 basis-52">
              <h3 className="text-[14px] font-semibold text-[#172033]">Questions</h3>
              <p className="mt-0.5 text-[11px] text-[#7b8494]">{mode === "AUTOMATIC" ? "Every question carries equal marks." : "You set the marks for each question."}</p>
            </div>
            <MarksToggle label="How marks are set for these questions" value={mode} onChange={(next) => setContent((old) => ({ ...old, mode: next }))} />
          </div>
          {questions.map((question, index) => (
            <QuestionEditor
              key={question.key}
              question={question}
              index={index}
              count={questions.length}
              mode={mode}
              onChange={(next) => setQuestions(questions.map((item) => (item.key === question.key ? next : item)))}
              onMove={(by) => setQuestions(moveQuestion(questions, index, index + by))}
              onRemove={() => setQuestions(questions.filter((item) => item.key !== question.key))}
            />
          ))}
          {questions.length < MAX_QUESTIONS ? (
            <div className="rounded-xl border border-dashed border-[#dfe2e8] p-4">
              <p className="text-[12px] font-semibold text-[#344054]">Add a question</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {ADD.map(({ type, label }) => <Button key={type} type="button" size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => setQuestions(addQuestion(questions, type))}>{label}</Button>)}
              </div>
            </div>
          ) : null}

          {waiting.length ? (
            <div className="rounded-lg bg-[#fdf8ee] px-3 py-2.5 text-[12px] text-[#7a5a2b]">
              <p className="font-semibold">Before it can be published</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">{waiting.map((code) => <li key={code}>{issueText(code)}</li>)}</ul>
            </div>
          ) : null}
          {formError ? <FormAlert>{Array.isArray(formError) ? <ul className="list-disc space-y-0.5 pl-4">{formError.map((text) => <li key={text}>{text}</li>)}</ul> : formError}</FormAlert> : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#edf0f3] pt-4">
            <div className="flex flex-wrap gap-2">
              {saved ? <Button type="button" variant="ghost" disabled={busy} onClick={() => void toggleActive()}>{saved.active ? "Switch off" : "Switch on"}</Button> : null}
              {live && canPublish ? <Button type="button" variant="ghost" disabled={busy} onClick={() => void setPublished(false)}>Take down</Button> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" icon={<Eye size={14} />} disabled={busy || !questions.length} onClick={async () => { if (await persist()) setPreviewing(true); }}>Preview</Button>
              <Button type="submit" variant={live || !canPublish ? "primary" : "secondary"} disabled={busy || Boolean(saved && !dirty)}>{createState.isLoading || updateState.isLoading ? "Saving…" : live ? "Save changes" : "Save draft"}</Button>
              {!live && canPublish ? <Button type="button" disabled={busy || waiting.length > 0 || saved?.active === false} onClick={() => void setPublished(true)}>{publishState.isLoading ? "Publishing…" : "Publish"}</Button> : null}
            </div>
          </div>
        </form>
      )}
    </CourseDrawer>
  );
}
