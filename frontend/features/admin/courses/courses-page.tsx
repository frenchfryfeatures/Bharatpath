"use client";

import { CoursesStrip } from "@/features/admin/analytics/strips";
import { Button } from "@/components/ui/button";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  CircleOff,
  Clock3,
  FileVideo,
  GripVertical,
  Pencil,
  Play,
  Plus,
  Upload,
  X,
} from "lucide-react";

import { useAdminHeader } from "@/features/admin/shared/layout";
import { ErrorState, Modal, SelectDropdown } from "@/components/ui";
import { Skeleton } from "@/components/common/loading";
import { useScrollLock } from "@/hooks/use-scroll-lock";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { showAdminFeedback } from "@/store/admin";
import {
  type AdminCourse,
  type AdminCourseLesson,
  type AdminCourseModule,
  useConfirmAdminLessonUploadMutation,
  useCreateAdminCourseLessonMutation,
  useCreateAdminCourseModuleMutation,
  useGetAdminCoursesQuery,
  useIssueAdminLessonUploadMutation,
  useCreateAdminCourseMutation,
  usePublishAdminCourseMutation,
  useUpdateAdminCourseLessonMutation,
  useUpdateAdminCourseModuleMutation,
  useReorderAdminCourseLessonsMutation,
  useReorderAdminCourseModulesMutation,
} from "@/store/api/admin-api";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { useAppDispatch } from "@/store/hooks";

import { FormField, INPUT_HEIGHT, a11y, inputClass } from "../shared/form";
import { MAX_COURSE_RUPEES, MIN_COURSE_RUPEES, toPaise } from "./course-price";
import { MAX_LESSON_SECONDS, fromSeconds, toSeconds } from "./lesson-length";
import { useDragOrder, type RowOrder } from "./use-drag-order";

type ModuleDraft = { title: string };
type LessonDraft = {
  title: string;
  description: string;
  media: "YOUTUBE" | "UPLOAD";
  youtubeUrl: string;
  minutes: string;
  seconds: string;
  file: File | null;
};

const emptyModule = (): ModuleDraft => ({ title: "" });
const emptyLesson = (): LessonDraft => ({
  title: "",
  description: "",
  media: "YOUTUBE",
  youtubeUrl: "",
  minutes: "",
  seconds: "",
  file: null,
});

function lessonDraft(lesson: AdminCourseLesson): LessonDraft {
  return {
    title: lesson.title,
    description: lesson.description ?? "",
    media: lesson.media_kind,
    youtubeUrl: lesson.youtube_video_id
      ? `https://www.youtube.com/watch?v=${lesson.youtube_video_id}`
      : "",
    ...fromSeconds(lesson.duration_seconds),
    file: null,
  };
}

function money(minor: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

function durationLabel(seconds: number) {
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes} min`;
}

function editorError(error: unknown) {
  return getApiErrorMessage(error, "The course could not be updated. Please try again.");
}

export function CoursesPage() {
  useAdminHeader("courses", "Build course modules and lessons, upload videos, and control publishing");
  const { data: courses = [], error, isLoading, isFetching, refetch } = useGetAdminCoursesQuery();
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [moduleEditor, setModuleEditor] = useState<AdminCourseModule | "new" | null>(null);
  const [lessonEditor, setLessonEditor] = useState<{ moduleId: string; lesson: AdminCourseLesson | null } | null>(null);
  const [publishTarget, setPublishTarget] = useState<AdminCourse | null>(null);
  const [creating, setCreating] = useState(false);
  const [reorderModules, moduleOrder] = useReorderAdminCourseModulesMutation();
  const [reorderLessons, lessonOrder] = useReorderAdminCourseLessonsMutation();
  const savingOrder = moduleOrder.isLoading || lessonOrder.isLoading;
  const canManage = useMayAct("courses.manage");
  const canPublish = useMayAct("courses.publish");
  // Not while saving or refreshing: the next drag must start from the saved list.
  const row = useDragOrder(canManage && !savingOrder && !isFetching);
  const [requestError, setRequestError] = useState<unknown>(null);

  const course = courses.find((item) => item.code === selectedCode) ?? courses[0];
  const totals = useMemo(() => {
    const modules = course?.modules.filter((item) => item.active) ?? [];
    const lessons = modules.flatMap((item) => item.lessons).filter((item) => item.active);
    return {
      modules: modules.length,
      lessons: lessons.length,
      ready: lessons.filter((item) => item.media_ready).length,
      seconds: lessons.reduce((sum, item) => sum + item.duration_seconds, 0),
    };
  }, [course]);

  if (isLoading) return <CoursesSkeleton />;
  if (error) return <ErrorState error={error} fallback="Courses could not be loaded." onRetry={() => refetch()} className="mt-4" />;
  if (!course) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-[#dfe2e8] bg-white px-6 py-14 text-center">
        <BookOpen className="mx-auto h-8 w-8 text-[#98a0ae]" />
        <h2 className="mt-3 text-[14px] font-semibold text-[#172033]">No courses yet</h2>
        <p className="mx-auto mt-1 max-w-md text-[12px] leading-5 text-[#7b8494]">
          Create a course, then add its modules and lessons.
        </p>
        {canManage ? (
          <div className="mt-4 flex justify-center">
            <Button type="button" icon={<Plus size={15} />} onClick={() => setCreating(true)}>New course</Button>
          </div>
        ) : null}
        {creating ? <CourseEditor onClose={() => setCreating(false)} onCreated={setSelectedCode} /> : null}
      </div>
    );
  }

  async function saveOrder(save: () => Promise<unknown>) {
    setRequestError(null);
    // A refused order also refreshes the list: the mutation invalidates it.
    try { await save(); } catch (error) { setRequestError(error); }
  }
  const moduleIds = course.modules.map((item) => item.id);

  return (
    <div className="min-w-0 space-y-4">
      <CoursesStrip />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:w-[320px]">
          <SelectDropdown
            value={course.code}
            onChange={(value) => setSelectedCode(value)}
            options={courses.map((item) => ({ value: item.code, label: item.title }))}
            ariaLabel="Select a course"
            className="h-10 rounded-lg text-[12px]"
          />
        </div>
        {canManage ? (
          <div className="flex gap-2">
            <Button type="button" variant="secondary" icon={<Plus size={15} />} onClick={() => setCreating(true)}>
              New course
            </Button>
            <Button
              type="button"
              icon={<Plus size={15} />}
              onClick={() => { setRequestError(null); setModuleEditor("new"); }}
            >
              Add module
            </Button>
          </div>
        ) : null}
      </div>

      {requestError ? <ErrorState error={requestError} fallback={editorError(requestError)} /> : null}

      <section className="rounded-xl border border-[#e5e8ee] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[18px] font-semibold text-[#151b2b]">{course.title}</h2>
              <StatusPill active={course.published} activeText="Published" inactiveText="Draft" />
            </div>
            <p className="mt-1 text-[11px] text-[#7b8494]">{course.code} · Version {course.version} · {money(course.price_minor)}</p>
          </div>
          {canPublish ? (
            <button
              type="button"
              onClick={() => setPublishTarget(course)}
              className={`inline-flex h-9 cursor-pointer items-center justify-center rounded-lg border px-4 text-[12px] font-semibold ${course.published ? "border-[#f1c8c8] text-[#a83d44] hover:bg-[#fff6f6]" : "border-[#c8d8f0] text-[#315c9f] hover:bg-[#f4f7fb]"}`}
            >
              {course.published ? "Unpublish course" : "Publish course"}
            </button>
          ) : null}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Active modules" value={totals.modules} />
          <Metric label="Active lessons" value={totals.lessons} />
          <Metric label="Videos ready" value={`${totals.ready}/${totals.lessons}`} />
          <Metric label="Total duration" value={durationLabel(totals.seconds)} />
        </div>
      </section>

      <div className="space-y-3">
        {canManage && course.modules.length ? (
          <p className="text-[11px] text-[#7b8494]" role="status">
            {savingOrder ? "Saving the new order…" : "Students see modules and lessons in this order. Drag them to change it."}
          </p>
        ) : null}
        {course.modules.length ? course.modules.map((module) => (
          <ModuleCard
            key={module.id}
            module={module}
            canManage={canManage}
            order={row("modules", module.id, moduleIds, (ids) => void saveOrder(() => reorderModules({ code: course.code, ids }).unwrap()))}
            lessonOrder={(lessonId) => row(module.id, lessonId, module.lessons.map((item) => item.id), (ids) => void saveOrder(() => reorderLessons({ moduleId: module.id, ids }).unwrap()))}
            onEdit={() => { setRequestError(null); setModuleEditor(module); }}
            onAddLesson={() => { setRequestError(null); setLessonEditor({ moduleId: module.id, lesson: null }); }}
            onEditLesson={(lesson) => { setRequestError(null); setLessonEditor({ moduleId: module.id, lesson }); }}
          />
        )) : (
          <div className="rounded-xl border border-dashed border-[#dfe2e8] bg-white px-6 py-12 text-center">
            <p className="text-[13px] font-semibold text-[#344054]">Start by adding the first module</p>
            <p className="mt-1 text-[11px] text-[#7b8494]">A course needs at least one playable lesson before it can be published.</p>
          </div>
        )}
      </div>

      {creating ? <CourseEditor onClose={() => setCreating(false)} onCreated={setSelectedCode} /> : null}
      {moduleEditor ? (
        <ModuleEditor
          course={course}
          module={moduleEditor === "new" ? null : moduleEditor}
          onClose={() => setModuleEditor(null)}
          onError={setRequestError}
        />
      ) : null}
      {lessonEditor ? (
        <LessonEditor
          moduleId={lessonEditor.moduleId}
          lesson={lessonEditor.lesson}
          onClose={() => setLessonEditor(null)}
          onError={setRequestError}
        />
      ) : null}
      {publishTarget ? (
        <PublishDialog
          course={publishTarget}
          onClose={() => setPublishTarget(null)}
          onError={setRequestError}
        />
      ) : null}
      {isFetching ? <span className="sr-only" role="status">Refreshing courses</span> : null}
    </div>
  );
}

function DragHandle({ label, onStep }: { label: string; onStep: (by: -1 | 1) => void }) {
  return (
    // A span, not a button: Firefox will not start a drag from a button.
    <span
      role="button"
      tabIndex={0}
      aria-label={`Move ${label}: drag it, or press the up and down arrow keys`}
      title="Drag to reorder"
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        onStep(event.key === "ArrowUp" ? -1 : 1);
      }}
      className="grid h-8 w-5 shrink-0 cursor-grab place-items-center text-[#98a0ae] active:cursor-grabbing"
    >
      <GripVertical size={15} />
    </span>
  );
}

function ModuleCard({ module, canManage, order, lessonOrder, onEdit, onAddLesson, onEditLesson }: {
  module: AdminCourseModule;
  canManage: boolean;
  order: RowOrder;
  lessonOrder: (lessonId: string) => RowOrder;
  onEdit: () => void;
  onAddLesson: () => void;
  onEditLesson: (lesson: AdminCourseLesson) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section {...order.target} className={`overflow-hidden rounded-xl border bg-white ${module.active ? "border-[#e5e8ee]" : "border-[#e5e8ee] opacity-65"}`}>
      <div {...order.source} className="flex items-center gap-3 px-4 py-3.5">
        {canManage ? <DragHandle label={module.title} onStep={order.step} /> : null}
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-[#687182] hover:bg-[#f5f6f8]">
          <ChevronDown size={17} className={`transition-transform ${open ? "" : "-rotate-90"}`} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[13px] font-semibold text-[#172033]">{module.title}</h3>
            {!module.active ? <StatusPill active={false} activeText="" inactiveText="Inactive" /> : null}
          </div>
          <p className="mt-0.5 text-[11px] text-[#7b8494]">{module.lessons.length} lesson{module.lessons.length === 1 ? "" : "s"}</p>
        </div>
        {canManage ? <button type="button" onClick={onEdit} aria-label={`Edit ${module.title}`} className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-[#e5e8ee] text-[#687182] hover:bg-[#f8f9fb]"><Pencil size={14} /></button> : null}
        {canManage ? <button type="button" onClick={onAddLesson} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#dfe2e8] px-3 text-[11px] font-semibold text-[#344054] hover:bg-[#f8f9fb]"><Plus size={14} /> Lesson</button> : null}
      </div>
      {open ? (
        <div className="border-t border-[#edf0f3]">
          {module.lessons.length ? module.lessons.map((lesson, index) => {
            const row = lessonOrder(lesson.id);
            return (
              <div key={lesson.id} {...row.source} {...row.target} className={`flex items-center gap-2 pl-4 ${index ? "border-t border-[#f0f1f3]" : ""}`}>
                {canManage ? <DragHandle label={lesson.title} onStep={row.step} /> : null}
                <button type="button" disabled={!canManage} onClick={() => onEditLesson(lesson)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-1 pr-5 text-left enabled:cursor-pointer enabled:hover:bg-[#fafbfc]">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${lesson.media_kind === "YOUTUBE" ? "bg-[#fff0f0] text-[#c43c42]" : "bg-[#eef3fa] text-[#315c9f]"}`}>
                    {lesson.media_kind === "YOUTUBE" ? <Play size={16} /> : <FileVideo size={16} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-semibold text-[#344054]">{lesson.title}</span>
                    <span className="mt-0.5 flex items-center gap-1 text-[10px] text-[#7b8494]"><Clock3 size={11} /> {durationLabel(lesson.duration_seconds)}</span>
                  </span>
                  {!lesson.active ? <StatusPill active={false} activeText="" inactiveText="Inactive" /> : lesson.media_ready ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#2f7b4b]"><CheckCircle2 size={13} /> Ready</span> : <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#9a6b18]"><Upload size={13} /> Upload needed</span>}
                  {canManage ? <Pencil size={13} className="text-[#98a0ae]" /> : null}
                </button>
              </div>
            );
          }) : <p className="px-5 py-5 text-center text-[11px] text-[#7b8494]">No lessons in this module yet.</p>}
        </div>
      ) : null}
    </section>
  );
}

function CourseEditor({ onClose, onCreated }: { onClose: () => void; onCreated: (code: string) => void }) {
  const dispatch = useAppDispatch();
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [create, { isLoading }] = useCreateAdminCourseMutation();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (!title.trim()) return setFormError("Enter a course title.");
    const paise = toPaise(price);
    if (paise === null) return setFormError(`Enter a price from ₹${MIN_COURSE_RUPEES} to ₹${MAX_COURSE_RUPEES.toLocaleString("en-IN")}.`);
    try {
      const created = await create({ title: title.trim(), price_minor: paise }).unwrap();
      dispatch(showAdminFeedback("Course created. Add a module and a lesson, then publish it."));
      onCreated(created.code);
      onClose();
    } catch (error) {
      setFormError(editorError(error));
    }
  }

  return (
    <CourseDrawer title="New course" description="It stays off sale until you publish it." onClose={onClose} closeDisabled={isLoading}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {formError ? <p role="alert" className="rounded-lg border border-[#f2c8c5] bg-[#fff7f6] px-3 py-2.5 text-[12px] text-[#b42318]">{formError}</p> : null}
        <FormField id="course-title" label="Course title">
          <input id="course-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={inputClass(false, INPUT_HEIGHT)} placeholder="e.g. Interview preparation" autoFocus />
        </FormField>
        <FormField id="course-price" label="Price (₹)" hint="The title and price can't be changed later.">
          <input id="course-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass(false, INPUT_HEIGHT)} placeholder="499" />
        </FormField>
        <div className="flex justify-end gap-2 border-t border-[#edf0f3] pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isLoading}>Cancel</Button>
          <Button type="submit" disabled={isLoading}>{isLoading ? "Creating…" : "Create course"}</Button>
        </div>
      </form>
    </CourseDrawer>
  );
}

function ModuleEditor({ course, module, onClose, onError }: { course: AdminCourse; module: AdminCourseModule | null; onClose: () => void; onError: (error: unknown) => void }) {
  const dispatch = useAppDispatch();
  const [draft, setDraft] = useState<ModuleDraft>(module ? { title: module.title } : emptyModule());
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [create, createState] = useCreateAdminCourseModuleMutation();
  const [update, updateState] = useUpdateAdminCourseModuleMutation();
  const saving = createState.isLoading || updateState.isLoading;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title || title.length > 200) return setFieldError(!title ? "Enter a module title." : "Use 200 characters or fewer.");
    try {
      if (module) await update({ moduleId: module.id, body: { title } }).unwrap();
      else await create({ code: course.code, body: { title } }).unwrap();
      dispatch(showAdminFeedback(module ? "Module updated." : "Module added."));
      onClose();
    } catch (error) { onError(error); }
  }

  async function toggleActive() {
    if (!module) return;
    try {
      await update({ moduleId: module.id, body: { active: !module.active } }).unwrap();
      dispatch(showAdminFeedback(module.active ? "Module deactivated." : "Module activated."));
      onClose();
    } catch (error) { onError(error); }
  }

  return (
    <CourseDrawer title={module ? "Edit module" : "Add module"} description={`Organise lessons within ${course.title}.`} onClose={onClose} closeDisabled={saving}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormField id="module-title" label="Module title" error={fieldError ?? undefined}>
          <input {...a11y("module-title", fieldError ?? undefined)} value={draft.title} onChange={(e) => { setDraft({ ...draft, title: e.target.value }); setFieldError(null); }} maxLength={200} className={inputClass(Boolean(fieldError), INPUT_HEIGHT)} placeholder="e.g. Getting started" autoFocus />
        </FormField>
        <div className="flex items-center justify-between gap-3 border-t border-[#edf0f3] pt-4">
          {module ? <button type="button" onClick={toggleActive} disabled={saving} className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#a83d44] disabled:opacity-50"><CircleOff size={14} /> {module.active ? "Deactivate" : "Activate"} module</button> : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : module ? "Save changes" : "Add module"}</Button>
          </div>
        </div>
      </form>
    </CourseDrawer>
  );
}

function LessonEditor({ moduleId, lesson, onClose, onError }: { moduleId: string; lesson: AdminCourseLesson | null; onClose: () => void; onError: (error: unknown) => void }) {
  const dispatch = useAppDispatch();
  const [draft, setDraft] = useState<LessonDraft>(lesson ? lessonDraft(lesson) : emptyLesson());
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [create, createState] = useCreateAdminCourseLessonMutation();
  const [update, updateState] = useUpdateAdminCourseLessonMutation();
  const [issueUpload, issueState] = useIssueAdminLessonUploadMutation();
  const [confirmUpload, confirmState] = useConfirmAdminLessonUploadMutation();
  const saving = createState.isLoading || updateState.isLoading || issueState.isLoading || confirmState.isLoading || Boolean(uploadProgress);

  async function uploadVideo(lessonId: string, file: File) {
    setUploadProgress("Preparing upload…");
    const ticket = await issueUpload(lessonId).unwrap();
    if (!ticket.accepted_types.includes(file.type)) throw new Error(`Choose one of: ${ticket.accepted_types.join(", ")}.`);
    if (file.size > ticket.max_bytes) throw new Error(`The video must be smaller than ${Math.floor(ticket.max_bytes / 1024 / 1024)} MB.`);
    setUploadProgress("Uploading video…");
    const response = await fetch(ticket.url, { method: ticket.method, body: file, headers: { "Content-Type": file.type } });
    if (!response.ok) throw new Error("The video upload did not finish. Please try again.");
    setUploadProgress("Checking video…");
    await confirmUpload(lessonId).unwrap();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const title = draft.title.trim();
    const description = draft.description.trim();
    if (!title) return setFormError("Enter a lesson title.");
    if (title.length > 200) return setFormError("The lesson title must be 200 characters or fewer.");
    if (description.length > 2000) return setFormError("The description must be 2,000 characters or fewer.");
    if (draft.media === "YOUTUBE" && !draft.youtubeUrl.trim()) return setFormError("Enter a YouTube video URL.");
    if (draft.media === "UPLOAD" && (!lesson || lesson.media_kind !== "UPLOAD") && !draft.file) return setFormError("Choose an MP4 or WebM video to upload.");
    const length = toSeconds(draft.minutes, draft.seconds);
    if (length === null) return setFormError(`Enter the video length, from 1 second to ${MAX_LESSON_SECONDS / 60} minutes.`);
    try {
      let lessonId = lesson?.id;
      const body = { title, description: description || null, duration_seconds: length };
      if (lesson) {
        await update({ lessonId: lesson.id, body: { ...body, ...(draft.media === "YOUTUBE" ? { youtube_url: draft.youtubeUrl.trim() } : {}) } }).unwrap();
      } else {
        const created = await create({ moduleId, body: { ...body, youtube_url: draft.media === "YOUTUBE" ? draft.youtubeUrl.trim() : null } }).unwrap();
        lessonId = created.id;
      }
      if (draft.media === "UPLOAD" && draft.file && lessonId) await uploadVideo(lessonId, draft.file);
      dispatch(showAdminFeedback(lesson ? "Lesson updated." : "Lesson added."));
      onClose();
    } catch (error) {
      setUploadProgress(null);
      if (error instanceof Error) setFormError(error.message);
      else onError(error);
    }
  }

  async function toggleActive() {
    if (!lesson) return;
    try {
      await update({ lessonId: lesson.id, body: { active: !lesson.active } }).unwrap();
      dispatch(showAdminFeedback(lesson.active ? "Lesson deactivated." : "Lesson activated."));
      onClose();
    } catch (error) { onError(error); }
  }

  return (
    <CourseDrawer title={lesson ? "Edit lesson" : "Add lesson"} description="Add a YouTube link or upload an MP4/WebM video." onClose={onClose} closeDisabled={saving} wide>
      <form onSubmit={submit} noValidate className="space-y-4">
        {formError ? <p role="alert" className="rounded-lg border border-[#f2c8c5] bg-[#fff7f6] px-3 py-2.5 text-[12px] text-[#b42318]">{formError}</p> : null}
        <FormField id="lesson-title" label="Lesson title">
          <input id="lesson-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={200} className={inputClass(false, INPUT_HEIGHT)} placeholder="e.g. Writing a strong profile" autoFocus />
        </FormField>
        <FormField id="lesson-description" label="Description" hint={`${draft.description.length}/2,000 characters`}>
          <textarea id="lesson-description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={2000} rows={3} className={inputClass(false, "resize-y py-2.5")} placeholder="What will the student learn?" />
        </FormField>
        <fieldset>
          <legend className="mb-2 text-[12px] font-semibold text-[#344054]">Video source</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["YOUTUBE", "UPLOAD"] as const).map((media) => (
              <button key={media} type="button" onClick={() => setDraft({ ...draft, media })} className={`flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border text-[12px] font-semibold ${draft.media === media ? "border-[#315c9f] bg-[#f2f6fb] text-[#315c9f]" : "border-[#dfe2e8] text-[#687182]"}`}>
                {media === "YOUTUBE" ? <Play size={16} /> : <Upload size={15} />} {media === "YOUTUBE" ? "YouTube" : "Upload video"}
              </button>
            ))}
          </div>
        </fieldset>
        {draft.media === "YOUTUBE" ? (
          <FormField id="youtube-url" label="YouTube URL" hint="Public or unlisted YouTube links are supported.">
            <input id="youtube-url" type="url" value={draft.youtubeUrl} onChange={(e) => setDraft({ ...draft, youtubeUrl: e.target.value })} maxLength={500} className={inputClass(false, INPUT_HEIGHT)} placeholder="https://www.youtube.com/watch?v=…" />
          </FormField>
        ) : (
          <FormField id="lesson-file" label={lesson?.media_kind === "UPLOAD" && lesson.media_ready ? "Replace video (optional)" : "Video file"} hint={lesson?.media_kind === "UPLOAD" && lesson.media_ready ? "Leave empty to keep the current video. MP4 or WebM only." : "MP4 or WebM only. The server checks the file after upload."}>
            <input id="lesson-file" type="file" accept="video/mp4,video/webm" onChange={(e) => setDraft({ ...draft, file: e.target.files?.[0] ?? null })} className="block w-full cursor-pointer rounded-lg border border-[#dfe2e8] bg-white text-[12px] text-[#687182] file:mr-3 file:h-10 file:border-0 file:border-r file:border-[#dfe2e8] file:bg-[#f7f8fa] file:px-3 file:text-[11px] file:font-semibold file:text-[#344054]" />
          </FormField>
        )}
        <fieldset>
          <legend className="mb-2 text-[12px] font-semibold text-[#344054]">Video length</legend>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="lesson-minutes" label="Minutes">
              <input id="lesson-minutes" type="number" min={0} max={MAX_LESSON_SECONDS / 60} value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} className={inputClass(false, INPUT_HEIGHT)} placeholder="0" />
            </FormField>
            <FormField id="lesson-seconds" label="Seconds">
              <input id="lesson-seconds" type="number" min={0} max={59} value={draft.seconds} onChange={(e) => setDraft({ ...draft, seconds: e.target.value })} className={inputClass(false, INPUT_HEIGHT)} placeholder="0" />
            </FormField>
          </div>
          <p className="mt-1.5 text-[11px] text-[#7b8494]">Enter the exact length. Students must watch 90% of it to finish the lesson.</p>
        </fieldset>
        {uploadProgress ? <p role="status" className="text-[11px] font-semibold text-[#315c9f]">{uploadProgress}</p> : null}
        <div className="flex items-center justify-between gap-3 border-t border-[#edf0f3] pt-4">
          {lesson ? <button type="button" onClick={toggleActive} disabled={saving} className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#a83d44] disabled:opacity-50"><CircleOff size={14} /> {lesson.active ? "Deactivate" : "Activate"} lesson</button> : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? uploadProgress ?? "Saving…" : lesson ? "Save changes" : "Add lesson"}</Button>
          </div>
        </div>
      </form>
    </CourseDrawer>
  );
}

function PublishDialog({ course, onClose, onError }: { course: AdminCourse; onClose: () => void; onError: (error: unknown) => void }) {
  const dispatch = useAppDispatch();
  const [publish, state] = usePublishAdminCourseMutation();
  async function confirm() {
    try {
      await publish({ code: course.code, published: !course.published }).unwrap();
      dispatch(showAdminFeedback(course.published ? "Course unpublished." : "Course published."));
      onClose();
    } catch (error) { onError(error); onClose(); }
  }
  return (
    <Modal open title={course.published ? "Unpublish course?" : "Publish course?"} description={course.published ? "New students will no longer be able to purchase it. Existing buyers keep access." : "The course will be available for students to purchase. It must contain at least one playable lesson."} onClose={onClose} closeDisabled={state.isLoading}>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={state.isLoading}>Cancel</Button>
        <Button type="button" onClick={confirm} disabled={state.isLoading} className={course.published ? "!bg-[#b4454b] hover:!bg-[#9e3b41]" : ""}>{state.isLoading ? "Saving…" : course.published ? "Unpublish" : "Publish"}</Button>
      </div>
    </Modal>
  );
}

function CourseDrawer({ title, description, onClose, closeDisabled = false, wide = false, children }: {
  title: string;
  description: string;
  onClose: () => void;
  closeDisabled?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  useScrollLock(true);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !closeDisabled) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [closeDisabled, onClose]);

  return (
    <div data-scroll-lock-root className="fixed inset-0 z-[100]">
      <button
        type="button"
        aria-label="Close drawer"
        disabled={closeDisabled}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[#172033]/30 disabled:cursor-wait"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="course-drawer-title"
        aria-describedby="course-drawer-description"
        className={`absolute right-0 top-0 flex h-full max-w-full flex-col bg-white shadow-[-20px_0_60px_-24px_rgba(0,0,0,0.5)] ${wide ? "w-[620px]" : "w-[480px]"}`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#e5e8ee] px-5 py-4">
          <div>
            <h2 id="course-drawer-title" className="text-[18px] font-semibold text-[#172033]">{title}</h2>
            <p id="course-drawer-description" className="mt-1 text-[12px] leading-[18px] text-[#7b8494]">{description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label="Close drawer"
            className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-[#7b8494] hover:bg-[#f5f6f8] hover:text-[#151b2b] disabled:cursor-wait disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-lg bg-[#f7f8fa] px-3.5 py-3"><p className="text-[10px] font-medium uppercase tracking-wide text-[#7b8494]">{label}</p><p className="mt-1 text-[16px] font-semibold text-[#172033]">{value}</p></div>;
}

function StatusPill({ active, activeText, inactiveText }: { active: boolean; activeText: string; inactiveText: string }) {
  return <span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-semibold uppercase tracking-wide ${active ? "bg-[#eef7f1] text-[#2f7b4b]" : "bg-[#f0f2f5] text-[#687182]"}`}>{active ? activeText : inactiveText}</span>;
}

function CoursesSkeleton() {
  return <div className="space-y-4"><Skeleton className="h-10 w-[320px]" /><Skeleton className="h-40 w-full" /><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" /></div>;
}
