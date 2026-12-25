"use client";

/** The drawers that create a course, a module and a lesson, and the publish question. */

import { useState, type FormEvent } from "react";
import { CircleOff, Play, Upload } from "lucide-react";

import { Modal } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { showAdminFeedback } from "@/store/admin";
import {
  type AdminCourse,
  type AdminCourseLesson,
  type AdminCourseModule,
  useConfirmAdminLessonUploadMutation,
  useCreateAdminCourseLessonMutation,
  useCreateAdminCourseModuleMutation,
  useCreateAdminCourseMutation,
  useIssueAdminLessonUploadMutation,
  usePublishAdminCourseMutation,
  useUpdateAdminCourseLessonMutation,
  useUpdateAdminCourseModuleMutation,
} from "@/store/api/admin-api";
import { useAppDispatch } from "@/store/hooks";

import { FormField, INPUT_HEIGHT, a11y, inputClass } from "../shared/form";
import { CourseDrawer, FormAlert, editorError } from "./course-parts";
import { MAX_COURSE_RUPEES, MIN_COURSE_RUPEES, toPaise } from "./course-price";
import { MAX_LESSON_SECONDS, fromSeconds, toSeconds } from "./lesson-length";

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

export function CourseEditor({ onClose, onCreated }: { onClose: () => void; onCreated: (code: string) => void }) {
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

export function ModuleEditor({ course, module, onClose, onError }: { course: AdminCourse; module: AdminCourseModule | null; onClose: () => void; onError: (error: unknown) => void }) {
  const dispatch = useAppDispatch();
  const [draft, setDraft] = useState<ModuleDraft>(module ? { title: module.title } : emptyModule());
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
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
    setFormError(null);
    try {
      await update({ moduleId: module.id, body: { active: !module.active } }).unwrap();
      dispatch(showAdminFeedback(module.active ? "Module deactivated." : "Module activated."));
      onClose();
      // Said here, beside the button: an assessment that follows it has to come down first.
    } catch (error) { setFormError(editorError(error)); }
  }

  return (
    <CourseDrawer title={module ? "Edit module" : "Add module"} description={`Organise lessons within ${course.title}.`} onClose={onClose} closeDisabled={saving}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormField id="module-title" label="Module title" error={fieldError ?? undefined}>
          <input {...a11y("module-title", fieldError ?? undefined)} value={draft.title} onChange={(e) => { setDraft({ ...draft, title: e.target.value }); setFieldError(null); }} maxLength={200} className={inputClass(Boolean(fieldError), INPUT_HEIGHT)} placeholder="e.g. Getting started" autoFocus />
        </FormField>
        {formError ? <FormAlert>{formError}</FormAlert> : null}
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

export function LessonEditor({ moduleId, lesson, onClose, onError }: { moduleId: string; lesson: AdminCourseLesson | null; onClose: () => void; onError: (error: unknown) => void }) {
  const dispatch = useAppDispatch();
  const [draft, setDraft] = useState<LessonDraft>(lesson ? lessonDraft(lesson) : emptyLesson());
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  // A lesson is added before its video is sent. If the video fails, saving
  // again carries on with that lesson; it used to add a second one.
  const [savedId, setSavedId] = useState(lesson?.id ?? null);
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
    // A dropped connection throws the browser's own words ("Failed to fetch").
    const response = await fetch(ticket.url, { method: ticket.method, body: file, headers: { "Content-Type": file.type } }).catch(() => null);
    if (!response?.ok) throw new Error("The video upload did not finish. Check your connection and try again.");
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
      let lessonId = savedId;
      const body = { title, description: description || null, duration_seconds: length };
      if (lessonId) {
        await update({ lessonId, body: { ...body, ...(draft.media === "YOUTUBE" ? { youtube_url: draft.youtubeUrl.trim() } : {}) } }).unwrap();
      } else {
        const created = await create({ moduleId, body: { ...body, youtube_url: draft.media === "YOUTUBE" ? draft.youtubeUrl.trim() : null } }).unwrap();
        lessonId = created.id;
        setSavedId(lessonId);
      }
      if (draft.media === "UPLOAD" && draft.file) await uploadVideo(lessonId, draft.file);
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
    } catch (error) { setFormError(editorError(error)); }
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
          <p className="mt-1.5 text-[11px] text-[#7b8494]">Enter the exact length. A student can finish the lesson 10 seconds after opening it.</p>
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

export function PublishDialog({ course, onClose, onError }: { course: AdminCourse; onClose: () => void; onError: (error: unknown) => void }) {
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
