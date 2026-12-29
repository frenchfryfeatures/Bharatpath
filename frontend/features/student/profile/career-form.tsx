"use client";

/**
 * One part of the profile in a window, for a server from before
 * /candidate/profile/career. Everywhere else `profile-editor.tsx` is the form.
 */
import { useEffect, useRef, useState } from "react";

import { FormSkeleton } from "@/components/common/loading";
import { AppSelect } from "@/components/ui/app-select";
import { MonthYearSelect } from "@/components/ui/month-year-select";
import { SELECT, focusField, selectClass } from "@/features/student/career/entry-parts";
import { ErrorNote, PillButton, fieldBorder, fieldClass } from "@/features/student/onboarding/components/ui";
import { getApiErrorCode, getApiErrorMessage, getApiErrorParams, givesWay } from "@/lib/api/error-message";
import { cleanName, nameProblem } from "@/lib/career/full-name";
import { lacks, profileProgress, requires } from "@/lib/career/profile-progress";
import { monthBefore } from "@/lib/career/quickResume";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { useGetStudentProfileQuery, useUpdateStudentNameMutation } from "@/store/student";
import { answerProblem, phoneOf } from "./answer-problem";
import {
  careerDetailsForSave, useGetCareerFieldsQuery, useGetCareerProfileQuery, useSaveCareerProfileMutation, type CareerDetails, type CareerField,
} from "./career-api";
import { OLDEST_STUDY_YEAR, applyCareerAnswer } from "./conversation-validation";
import { DetailBox, NamedBox } from "./detail-box";
import { PROFILE_TABS, fieldsOf, labelOf, type ProfileTab } from "./detail-rows";
import { EducationField, useEducationAutoNA } from "./education-field";
import { educationErrors, isEducationKey } from "./education-state";
import { ExperienceFields } from "./experience-fields";
import { TaxonomyField } from "./taxonomy-field";
import { isTaxonomyKey, taxonomyErrors } from "./taxonomy-state";

const NOTHING: CareerDetails = {};

export function CareerForm({ section, at, onDone }: {
  section: Exclude<ProfileTab, "more">;
  /** The answer they came to fill. */
  at?: string;
  onDone: () => void;
}) {
  const fields = useGetCareerFieldsQuery();
  const saved = useGetCareerProfileQuery();
  const identity = useGetStudentProfileQuery();
  const [saveName] = useUpdateStudentNameMutation();
  const [save] = useSaveCareerProfileMutation();
  const [editedDraft, setDraft] = useState<CareerDetails | null>(null);
  const draft = editedDraft ?? saved.data?.details ?? NOTHING;
  const [typedName, setTypedName] = useState<string | null>(null);
  const fullName = typedName ?? identity.data?.fullName ?? "";
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(at ? { key: at } : null);
  const form = useRef<HTMLFormElement>(null);
  /** A course with nothing to specialize in: not asked, and answered for them. */
  const plain = useEducationAutoNA(saved.data ? draft : null, setDraft);
  const loaded = Boolean(fields.data && saved.data);
  useEffect(() => { if (target && loaded && form.current) focusField(target.key, form.current); }, [target, loaded]);

  if (givesWay(fields) || givesWay(saved)) {
    return (
      <ErrorNote action={<button type="button" className="self-start font-semibold underline underline-offset-2" onClick={() => { void fields.refetch(); void saved.refetch(); }}>Try again</button>}>
        Your profile details could not be loaded. Check your connection and try again.
      </ErrorNote>
    );
  }
  if (!fields.data || !saved.data) return <div className="min-h-72"><FormSkeleton fields={5} /></div>;

  const all = fields.data;
  const profile = saved.data;
  const asked = fieldsOf(section, all, draft, false).filter((field) => !(field.key === "specialization" && plain));
  const longest = all.find((field) => field.key === "passing_year")?.rules?.education_max_years ?? 7;
  const clear = (key: string) => setErrors((now) => ({ ...now, [key]: "" }));
  const update = (key: string, value: CareerDetails[string], text?: string) => {
    setDraft(applyCareerAnswer(draft, key, value));
    if (text !== undefined) setTexts((now) => ({ ...now, [key]: text }));
    clear(key);
  };
  const choose = (key: string) => (next: CareerDetails) => { setDraft(next); clear(key); };

  const submit = async () => {
    if (busy) return;
    const wrong: Record<string, string> = {};
    const wrongName = section === "basic" ? nameProblem(fullName) : null;
    if (wrongName) wrong.full_name = wrongName;
    const chosen: Record<string, string> = { ...taxonomyErrors(draft), ...educationErrors(draft) };
    for (const field of asked) {
      const { key } = field;
      const problem = chosen[key] || (key === "experience_years" && lacks(field, draft) ? "Enter at least one month of experience, or choose fresher." : answerProblem(field, draft[key], texts[key], draft))
        || (lacks(field, draft) ? "This field is required." : undefined);
      if (problem) wrong[key] = problem;
    }
    setErrors(wrong);
    setError("");
    const [first] = Object.keys(wrong);
    if (first) { setTarget({ key: first }); return; }
    setBusy(true);
    try {
      if (typedName !== null) await saveName(cleanName(typedName)).unwrap();
      const details = careerDetailsForSave({ ...draft, ...(draft.phone ? { phone: phoneOf(draft.phone) } : {}) });
      await save({
        details, resume_version_id: profile.resume_version_id, expected_details_revision: profile.details_revision,
        // This part is kept even while another still needs something.
        complete: !profileProgress(all, details, fullName).missing.length,
      }).unwrap();
      showSuccessFeedback("Profile saved.");
      onDone();
    } catch (failure) {
      const named = getApiErrorParams(failure)?.fields;
      const keys = (Array.isArray(named) ? named.map(String) : []).filter((key) => key === "full_name" || asked.some((field) => field.key === key));
      const message = getApiErrorMessage(failure, "Check your details and try again.");
      if (keys.length) {
        setErrors(Object.fromEntries(keys.map((key) => [key, getApiErrorCode(failure) === "career_profile_incomplete" ? "This field is required." : message])));
        setTarget({ key: keys[0] });
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const years = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ value: String(to - i), label: String(to - i) }));
  const thisYear = new Date().getFullYear();
  const started = Number(draft.starting_year) || undefined;
  const box = (field: CareerField) => {
    const { key } = field;
    const label = labelOf(field, draft);
    if (key === "experience_months") return null;
    if (key === "experience_years") return <ExperienceFields key={key} details={draft} errors={errors} needed={lacks(field, draft)} onChange={update} />;
    const named = { name: key, label, required: requires(field, draft), needed: lacks(field, draft), error: errors[key] };
    if (key === "notice_period" && draft.currently_employed === "NO") {
      return <NamedBox key={key} {...named} plain>{({ id }) => <AppSelect {...SELECT} id={id} className={selectClass()} disabled value="IMMEDIATE" ariaLabel={label} options={[{ value: "IMMEDIATE", label: "Immediate" }]} onChange={() => {}} />}</NamedBox>;
    }
    if (isEducationKey(key)) return <NamedBox key={key} {...named}>{({ id, invalid }) => <EducationField fieldKey={key} id={id} label={label} details={draft} invalid={invalid} onChange={choose(key)} />}</NamedBox>;
    if (isTaxonomyKey(key)) return <NamedBox key={key} {...named}>{({ id, invalid }) => <TaxonomyField fieldKey={key} id={id} label={label} details={draft} invalid={invalid} onChange={choose(key)} />}</NamedBox>;
    if (field.type === "month") {
      const ending = key === "employment_end";
      return (
        <NamedBox key={key} {...named} group>
          {({ id, invalid, describedBy }) => (
            <MonthYearSelect id={id} label={label} value={String(draft[key] ?? "")} after={ending ? monthBefore(draft.employment_start) : undefined} disabled={ending && !draft.employment_start}
              invalid={invalid} describedBy={describedBy} onChange={(next) => update(key, next)} />
          )}
        </NamedBox>
      );
    }
    if (key === "starting_year" || key === "passing_year") {
      const last = key === "starting_year" ? thisYear : Math.min(thisYear + 7, (started ?? thisYear) + longest);
      return (
        <NamedBox key={key} {...named}>
          {({ id, invalid, describedBy }) => (
            <AppSelect {...SELECT} id={id} className={selectClass(invalid)} value={String(draft[key] ?? "")} options={[{ value: "", label: "Select year" }, ...years(key === "passing_year" && started ? started : OLDEST_STUDY_YEAR, last)]}
              scrollToSelectedOnOpen ariaLabel={label} ariaInvalid={invalid} ariaDescribedBy={describedBy} onChange={(year) => update(key, year ? Number(year) : null)} />
          )}
        </NamedBox>
      );
    }
    return <DetailBox key={key} field={field} label={label} details={draft} text={texts[key]} required={named.required} needed={named.needed} error={errors[key]} onChange={(value, text) => update(key, value, text)} />;
  };

  return (
    <form ref={form} noValidate className="space-y-4 font-sans text-[#0A1931]" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {error && <ErrorNote>{error}</ErrorNote>}
      <fieldset disabled={busy} aria-label={PROFILE_TABS.find(({ key }) => key === section)?.title} className="m-0 grid min-w-0 gap-4 border-0 p-0 sm:grid-cols-2">
        {section === "basic" && (
          <NamedBox name="full_name" label="Full name" required needed={!fullName.trim()} error={errors.full_name}>
            {({ id, invalid, describedBy }) => (
              <input id={id} type="text" autoComplete="name" value={fullName} aria-required aria-invalid={invalid || undefined} aria-describedby={describedBy} className={`${fieldClass} ${fieldBorder(invalid)}`}
                onChange={(event) => { setTypedName(event.target.value); clear("full_name"); }} />
            )}
          </NamedBox>
        )}
        {asked.map(box)}
      </fieldset>
      <PillButton type="submit" size="compact" isLoading={busy} className="w-full sm:w-auto sm:min-w-[200px]">{busy ? "Saving…" : "Save"}</PillButton>
    </form>
  );
}
