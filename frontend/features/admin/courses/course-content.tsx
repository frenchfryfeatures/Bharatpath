"use client";

/** The Content tab: modules, their lessons, and the assessments that follow them. */

import { useState } from "react";
import { CheckCircle2, ChevronDown, ClipboardCheck, Clock3, FileVideo, Pencil, Play, Plus, Upload } from "lucide-react";

import { ErrorState } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useMayAct } from "@/features/admin/shared/use-staff";
import {
  type AdminAssessmentSummary,
  type AdminCourse,
  type AdminCourseLesson,
  type AdminCourseModule,
  useGetAdminCoursesQuery,
  useReorderAdminCourseLessonsMutation,
  useReorderAdminCourseModulesMutation,
} from "@/store/api/admin-api";

import { AssessmentEditor, type AssessmentTarget } from "./assessment-editor";
import { assessmentsFor, durationLabel } from "./course-card";
import { LessonEditor, ModuleEditor } from "./course-editors";
import { DragHandle, StatusPill, editorError } from "./course-parts";
import { MarksPanel } from "./marks-panel";
import { type RowOrder, useDragOrder } from "./use-drag-order";

type LessonTarget = { moduleId: string; lesson: AdminCourseLesson | null };

export function CourseContent({ course }: { course: AdminCourse }) {
  const { isFetching } = useGetAdminCoursesQuery();
  const [moduleEditor, setModuleEditor] = useState<AdminCourseModule | "new" | null>(null);
  const [lessonEditor, setLessonEditor] = useState<LessonTarget | null>(null);
  const [assessmentEditor, setAssessmentEditor] = useState<AssessmentTarget | null>(null);
  const [reorderModules, moduleOrder] = useReorderAdminCourseModulesMutation();
  const [reorderLessons, lessonOrder] = useReorderAdminCourseLessonsMutation();
  const savingOrder = moduleOrder.isLoading || lessonOrder.isLoading;
  const canManage = useMayAct("courses.manage");
  // Not while saving or refreshing: the next drag must start from the saved list.
  const row = useDragOrder(canManage && !savingOrder && !isFetching);
  const [requestError, setRequestError] = useState<unknown>(null);

  async function saveOrder(save: () => Promise<unknown>) {
    setRequestError(null);
    // A refused order also refreshes the list: the mutation invalidates it.
    try { await save(); } catch (error) { setRequestError(error); }
  }
  /** Opening an editor clears the last failure: it was about something else. */
  function open(show: () => void) {
    setRequestError(null);
    show();
  }
  const openAssessment = (target: AssessmentTarget) => open(() => setAssessmentEditor(target));
  const moduleIds = course.modules.map((item) => item.id);
  const final = assessmentsFor(course, { kind: "COURSE" });

  return (
    <div className="min-w-0 space-y-4">
      {canManage ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-[#7b8494]" role="status">
            {savingOrder ? "Saving the new order…" : course.modules.length ? "Students see modules and lessons in this order. Drag them to change it." : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" icon={<ClipboardCheck size={15} />} onClick={() => openAssessment({ anchor: { kind: "COURSE" } })}>
              Add assessment
            </Button>
            <Button type="button" icon={<Plus size={15} />} onClick={() => open(() => setModuleEditor("new"))}>Add module</Button>
          </div>
        </div>
      ) : null}
      {requestError ? <ErrorState error={requestError} fallback={editorError(requestError)} /> : null}

      <MarksPanel course={course} canManage={canManage} />

      <div className="space-y-3">
        {course.modules.length ? course.modules.map((module) => (
          <ModuleCard
            key={module.id}
            course={course}
            module={module}
            canManage={canManage}
            order={row("modules", module.id, moduleIds, (ids) => void saveOrder(() => reorderModules({ code: course.code, ids }).unwrap()))}
            lessonOrder={(lessonId) => row(module.id, lessonId, module.lessons.map((item) => item.id), (ids) => void saveOrder(() => reorderLessons({ moduleId: module.id, ids }).unwrap()))}
            onEdit={() => open(() => setModuleEditor(module))}
            onLesson={(lesson) => open(() => setLessonEditor({ moduleId: module.id, lesson }))}
            onAssessment={openAssessment}
          />
        )) : (
          <div className="rounded-xl border border-dashed border-[#dfe2e8] bg-white px-6 py-12 text-center">
            <p className="text-[13px] font-semibold text-[#344054]">Start by adding the first module</p>
            <p className="mt-1 text-[11px] text-[#7b8494]">A course needs at least one playable lesson before it can be published.</p>
          </div>
        )}
      </div>

      <section className="overflow-hidden rounded-xl border border-[#e5e8ee] bg-white">
        <div className="flex items-center gap-3 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="text-[13px] font-semibold text-[#172033]">Final assessment</h3>
            <p className="mt-0.5 text-[11px] text-[#7b8494]">Opens once every lesson in the course is watched.</p>
          </div>
          {canManage ? <AddButton label="Assessment" name="Add a final assessment" onClick={() => openAssessment({ anchor: { kind: "COURSE" } })} /> : null}
        </div>
        <div className="border-t border-[#edf0f3]">
          {final.length
            ? <AssessmentRows items={final} canManage={canManage} onOpen={(id) => openAssessment({ id })} />
            : <p className="px-5 py-5 text-center text-[11px] text-[#7b8494]">No final assessment.</p>}
        </div>
      </section>

      {moduleEditor ? (
        <ModuleEditor course={course} module={moduleEditor === "new" ? null : moduleEditor} onClose={() => setModuleEditor(null)} onError={setRequestError} />
      ) : null}
      {lessonEditor ? (
        <LessonEditor moduleId={lessonEditor.moduleId} lesson={lessonEditor.lesson} onClose={() => setLessonEditor(null)} onError={setRequestError} />
      ) : null}
      {assessmentEditor ? (
        <AssessmentEditor
          course={course}
          target={assessmentEditor}
          onClose={() => setAssessmentEditor(null)}
        />
      ) : null}
      {isFetching ? <span className="sr-only" role="status">Refreshing the course</span> : null}
    </div>
  );
}

/** `compact` leaves only the plus on a phone, where a lesson's title needs the room. */
function AddButton({ label, name, onClick, compact = false }: { label: string; name: string; onClick: () => void; compact?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={name} className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#dfe2e8] px-3 text-[11px] font-semibold text-[#344054] hover:bg-[#f8f9fb]">
      <Plus size={14} /> <span className={compact ? "hidden sm:inline" : ""}>{label}</span>
    </button>
  );
}

function ModuleCard({ course, module, canManage, order, lessonOrder, onEdit, onLesson, onAssessment }: {
  course: AdminCourse;
  module: AdminCourseModule;
  canManage: boolean;
  order: RowOrder;
  lessonOrder: (lessonId: string) => RowOrder;
  onEdit: () => void;
  onLesson: (lesson: AdminCourseLesson | null) => void;
  onAssessment: (target: AssessmentTarget) => void;
}) {
  const [open, setOpen] = useState(true);
  const after = assessmentsFor(course, { kind: "MODULE", id: module.id });
  const openAssessment = (id: string) => onAssessment({ id });
  return (
    <section {...order.target} className={`overflow-hidden rounded-xl border border-[#e5e8ee] bg-white ${module.active ? "" : "opacity-65"}`}>
      <div {...order.source} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
        {canManage ? <DragHandle label={module.title} onStep={order.step} /> : null}
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} the lessons of ${module.title}`} className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-[#687182] hover:bg-[#f5f6f8]">
          <ChevronDown size={17} className={`transition-transform ${open ? "" : "-rotate-90"}`} />
        </button>
        <div className="min-w-0 flex-1 basis-40">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[13px] font-semibold text-[#172033]">{module.title}</h3>
            {!module.active ? <StatusPill active={false} activeText="" inactiveText="Inactive" /> : null}
          </div>
          <p className="mt-0.5 text-[11px] text-[#7b8494]">{module.lessons.length} lesson{module.lessons.length === 1 ? "" : "s"}</p>
        </div>
        {canManage ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={onEdit} aria-label={`Edit ${module.title}`} className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-[#e5e8ee] text-[#687182] hover:bg-[#f8f9fb]"><Pencil size={14} /></button>
            <AddButton label="Lesson" name={`Add a lesson to ${module.title}`} onClick={() => onLesson(null)} />
            {module.active ? <AddButton label="Assessment" name={`Add an assessment after ${module.title}`} onClick={() => onAssessment({ anchor: { kind: "MODULE", id: module.id } })} /> : null}
          </div>
        ) : null}
      </div>
      {open ? (
        <div className="border-t border-[#edf0f3]">
          {module.lessons.length ? module.lessons.map((lesson, index) => {
            const row = lessonOrder(lesson.id);
            const following = assessmentsFor(course, { kind: "LESSON", id: lesson.id });
            return (
              <div key={lesson.id} {...row.target} className={index ? "border-t border-[#f0f1f3]" : ""}>
                <div {...row.source} className="flex items-center gap-2 pl-4 pr-4">
                  {canManage ? <DragHandle label={lesson.title} onStep={row.step} /> : null}
                  <button type="button" disabled={!canManage} onClick={() => onLesson(lesson)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-1 pr-2 text-left enabled:cursor-pointer enabled:hover:bg-[#fafbfc]">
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
                  {canManage && module.active && lesson.active ? <AddButton compact label="Assessment" name={`Add an assessment after ${lesson.title}`} onClick={() => onAssessment({ anchor: { kind: "LESSON", id: lesson.id } })} /> : null}
                </div>
                <AssessmentRows items={following} canManage={canManage} onOpen={openAssessment} indent />
              </div>
            );
          }) : <p className="px-5 py-5 text-center text-[11px] text-[#7b8494]">No lessons in this module yet.</p>}
          {after.length ? (
            <div className="border-t border-[#edf0f3] bg-[#fcfcfd]">
              <p className="px-5 pt-3 text-[10px] font-semibold uppercase tracking-wide text-[#7b8494]">After the whole module</p>
              <AssessmentRows items={after} canManage={canManage} onOpen={openAssessment} />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Plain text for a role that may only look: opening one shows its answers, which needs `courses.manage`. */
function AssessmentRows({ items, canManage, onOpen, indent = false }: { items: AdminAssessmentSummary[]; canManage: boolean; onOpen: (id: string) => void; indent?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className={indent ? "pb-2 pl-10" : ""}>
      {items.map((item) => (
        <li key={item.id}>
          <button type="button" disabled={!canManage} onClick={() => onOpen(item.id)} className="flex w-full min-w-0 items-center gap-3 py-2.5 pl-5 pr-5 text-left enabled:cursor-pointer enabled:hover:bg-[#fafbfc]">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#f1effc] text-[#5b4fcf]"><ClipboardCheck size={16} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold text-[#344054]">{item.title}</span>
              <span className="mt-0.5 block text-[10px] text-[#7b8494]">
                {item.question_count} question{item.question_count === 1 ? "" : "s"} · Pass at {item.pass_percent}% · {item.required ? "Required" : "Optional"}
              </span>
            </span>
            {item.active
              ? <StatusPill active={item.status === "PUBLISHED"} activeText="Published" inactiveText="Draft" />
              : <StatusPill active={false} activeText="" inactiveText="Switched off" />}
            {canManage ? <Pencil size={13} className="shrink-0 text-[#98a0ae]" /> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
