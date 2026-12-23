"use client";

/** How the course shares out its progress: every item the same, or marks set by hand. */

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { showAdminFeedback } from "@/store/admin";
import { type AdminCourse, type MarksMode, useSetAdminCourseMarksMutation } from "@/store/api/admin-api";
import { useAppDispatch } from "@/store/hooks";

import { inputClass } from "../shared/form";
import { averageWeight, shares } from "./assessment-form";
import { type MarksItem, marksItems } from "./course-card";
import { FormAlert, editorError } from "./course-parts";

const MODES: Array<{ mode: MarksMode; label: string }> = [
  { mode: "AUTOMATIC", label: "Automatic" },
  { mode: "MANUAL", label: "Manual" },
];

export function MarksToggle({ value, onChange, disabled, label }: { value: MarksMode; onChange: (mode: MarksMode) => void; disabled?: boolean; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-lg border border-[#dfe2e8] bg-[#f7f8fa] p-0.5">
      {MODES.map(({ mode, label: text }) => (
        <button
          key={mode}
          type="button"
          aria-pressed={value === mode}
          disabled={disabled}
          onClick={() => { if (value !== mode) onChange(mode); }}
          className={`h-8 cursor-pointer rounded-md px-3 text-[12px] font-semibold disabled:cursor-not-allowed ${value === mode ? "bg-white text-[#315c9f] shadow-[0_1px_2px_rgba(16,24,40,0.12)]" : "text-[#687182]"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function MarksPanel({ course, canManage }: { course: AdminCourse; canManage: boolean }) {
  const dispatch = useAppDispatch();
  const [save, { isLoading }] = useSetAdminCourseMarksMutation();
  const [error, setError] = useState<string | null>(null);
  const manual = course.marks_mode === "MANUAL";
  const items = marksItems(course);

  async function send(mode: MarksMode, weights?: Record<string, number>) {
    setError(null);
    try {
      await save({ code: course.code, mode, weights }).unwrap();
      dispatch(showAdminFeedback(weights ? "Marks saved." : mode === "MANUAL" ? "Marks are now set by hand." : "Every item now counts the same."));
      return true;
    } catch (failure) {
      setError(editorError(failure));
      return false;
    }
  }

  return (
    <section className="overflow-hidden rounded-xl border border-[#e5e8ee] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="text-[13px] font-semibold text-[#172033]">Course marks</h3>
          <p className="mt-0.5 text-[11px] leading-4 text-[#7b8494]">
            {manual
              ? "You set how much each video and required assessment counts toward a student's percentage."
              : "Every video and required assessment counts the same toward a student's percentage."}
          </p>
        </div>
        <MarksToggle label="How marks are set for this course" value={course.marks_mode} disabled={!canManage || isLoading} onChange={(mode) => void send(mode)} />
      </div>
      {error ? <div className="px-5 pb-4"><FormAlert>{error}</FormAlert></div> : null}
      {manual ? (
        items.length
          // A new list of items is a new form: a lesson added elsewhere must appear here.
          ? <WeightsTable key={items.map((item) => `${item.id}:${item.weight ?? ""}`).join()} items={items} canManage={canManage} saving={isLoading} onSave={(weights) => send("MANUAL", weights)} />
          : <p className="border-t border-[#edf0f3] px-5 py-5 text-center text-[11px] text-[#7b8494]">Add a lesson or an assessment first.</p>
      ) : null}
    </section>
  );
}

function WeightsTable({ items, canManage, saving, onSave }: { items: MarksItem[]; canManage: boolean; saving: boolean; onSave: (weights: Record<string, number>) => Promise<boolean> }) {
  // What the server uses for an item nobody has set: the average of those that were.
  const average = averageWeight(items.filter((item) => item.live && item.weight !== null).map((item) => item.weight as number));
  const saved = items.map((item) => String(item.weight ?? average));
  const [draft, setDraft] = useState(saved);
  const weights = draft.map((value) => (/^\d+$/.test(value.trim()) ? Number(value) : NaN));
  const invalid = weights.some((weight) => !(weight >= 1 && weight <= 100));
  const counted = shares(items.map((item, index) => (item.live && weights[index] >= 1 ? weights[index] : 0)));
  const changed = draft.some((value, index) => value !== saved[index] || items[index].weight === null);

  return (
    <div className="border-t border-[#edf0f3]">
      <ul className="divide-y divide-[#f0f1f3]">
        {items.map((item, index) => {
          const bad = !(weights[index] >= 1 && weights[index] <= 100);
          return (
            <li key={item.id} className="flex items-center gap-3 px-5 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-semibold text-[#344054]">{item.title}</span>
                <span className="text-[10px] text-[#7b8494]">{item.kind === "lesson" ? "Video" : "Assessment"}{item.live ? "" : item.kind === "lesson" ? " · counts once its video is ready" : " · counts once published"}</span>
              </span>
              <input
                inputMode="numeric"
                aria-label={`Marks for ${item.title}`}
                aria-invalid={bad || undefined}
                disabled={!canManage || saving}
                value={draft[index]}
                onChange={(event) => setDraft((old) => old.map((value, at) => (at === index ? event.target.value : value)))}
                maxLength={3}
                className={inputClass(bad, "h-9 max-w-[72px] text-right")}
              />
              <span className="w-14 shrink-0 text-right text-[12px] tabular-nums text-[#5f6b80]">{item.live ? `${counted[index]}%` : "–"}</span>
            </li>
          );
        })}
      </ul>
      {canManage ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0f3] px-5 py-3">
          <p className={`text-[11px] ${invalid ? "font-medium text-[#b42318]" : "text-[#7b8494]"}`}>{invalid ? "Use whole numbers from 1 to 100." : "A share is an item's marks out of them all."}</p>
          <Button type="button" size="sm" isLoading={saving} disabled={invalid || !changed} onClick={() => void onSave(Object.fromEntries(items.map((item, index) => [item.id, weights[index]])))}>Save marks</Button>
        </div>
      ) : null}
    </div>
  );
}
