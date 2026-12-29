"use client";

/**
 * Profile details as it is changed: one form over every tab, saved by one Save.
 * A missing answer stops nothing; only what cannot be right does. Each job and
 * study is in `career`, which is saved first; the other answers follow it.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CircleAlert, Mail, X } from "lucide-react";

import { ChoiceDialog } from "@/components/ui/choice-dialog";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { focusField } from "@/features/student/career/entry-parts";
import { ErrorNote, PillButton, fieldBorder, fieldClass } from "@/features/student/onboarding/components/ui";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { getApiErrorCode, getApiErrorMessage, getApiErrorParams } from "@/lib/api/error-message";
import { cleanName, nameProblem } from "@/lib/career/full-name";
import { lacks, profileProgress, requires } from "@/lib/career/profile-progress";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { useUpdateStudentNameMutation } from "@/store/student";
import { answerProblem, phoneOf } from "./answer-problem";
import { careerDetailsForSave, useSaveCareerProfileMutation, type CareerDetails, type CareerField, type CareerProfile, type SaveCareerListsRequest } from "./career-api";
import { DetailBox, NamedBox } from "./detail-box";
import { SectionStatus } from "./detail-cards";
import { PROFILE_TABS, fieldsOf, labelOf, tabOf, type ProfileTab } from "./detail-rows";
import { EntryTabs, MAX_TEAM, neededOn, type EntryTabsHandle } from "./entry-tabs";
import type { CareerListsState } from "./use-career-lists";

/** What Save asks of somebody whose resume is not one of ours. */
const THEIRS = {
  FILE: { title: "Your resume is the file you uploaded", words: "Employers read that file. Should we make a new resume with these changes?", keep: "Keep my file" },
  TEXT: { title: "Your resume is the text you pasted", words: "Employers read that text. Should we make a new resume with these changes?", keep: "Keep my text" },
};
const FALLBACK = "Check your details and try again.";

export function ProfileEditor({ tab: opened, at, fields, profile: latest, career, name, email, onDone, onClose, onReload }: {
  tab: ProfileTab;
  /** The answer they came to fill. */
  at?: string;
  fields: CareerField[];
  profile: CareerProfile;
  career: CareerListsState;
  name: string;
  email: string;
  /** Everything was saved. */
  onDone: () => void;
  /** Left without saving, with nothing kept. */
  onClose: () => void;
  /** Leaves, and asks the server again. */
  onReload: () => void;
}) {
  const [saveName] = useUpdateStudentNameMutation();
  const [saveProfile] = useSaveCareerProfileMutation();
  const [tab, setTab] = useState(opened);
  const [held, setHeld] = useState(latest);
  const [typed, setTyped] = useState<CareerDetails>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [typedName, setTypedName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unread, setUnread] = useState(false);
  const [asked, setAsked] = useState(0);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<"resume" | "changed" | null>(null);
  /** The jobs and studies went through, and what followed them did not. */
  const [half, setHalf] = useState(false);
  const [target, setTarget] = useState<{ key: string } | null>(at && ["basic", "preferences"].includes(opened) ? { key: at } : null);
  const page = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const entries = useRef<EntryTabsHandle>(null);

  const typing = typedName !== null || Object.keys(typed).length > 0;
  const changed = typing || career.changed || unread;
  // The browser asks again whenever they come back to the tab. A newer answer waits until nothing is being typed.
  if (latest !== held && !typing && !busy) setHeld(latest);

  const details = { ...held.details, ...typed };
  const fullName = typedName ?? name;
  const never = !held.details.work_status;
  const saved = profileProgress(fields, held.details, name);
  const missingIn = (section: ProfileTab) => saved.missing.filter(({ key }) => fields.find((field) => field.key === key)?.section === section).length;
  const typedNeeds = neededOn(career, never, { employment: missingIn("employment"), education: missingIn("education") });
  const neededAt = (where: ProfileTab) => (where === "employment" || where === "education" ? typedNeeds[where] : where === "more" ? 0
    : fieldsOf(where, fields, details, true).filter((field) => lacks(field, details)).length + Number(where === "basic" && !fullName.trim()));
  const pages = PROFILE_TABS.filter(({ key }) => key !== "more" || career.saved?.certifications);
  const entryTab = tab === "employment" || tab === "education" || tab === "more" ? tab : null;

  const leaving = useLeaveGuard(changed, { onLeave: () => { career.discard(); onClose(); } });
  const close = () => (changed ? leaving.ask() : onClose());

  useEffect(() => { if (!at) title.current?.focus({ preventScroll: true }); }, [at]);
  useEffect(() => { if (target && page.current) focusField(target.key, page.current); }, [target]);
  useEffect(() => { if (error) page.current?.scrollIntoView({ block: "start" }); }, [error]);

  const update = (key: string, value: CareerDetails[string], text?: string) => {
    setTyped((now) => ({ ...now, [key]: value }));
    if (text !== undefined) setTexts((now) => ({ ...now, [key]: text }));
    setErrors((now) => ({ ...now, [key]: "" }));
  };
  /** Opens the tab an answer is on, with the cursor in its box. */
  const jump = (key: string) => {
    const place = tabOf(fields, key, true);
    if (!place) return;
    setTab(place);
    if (place === "employment" || place === "education") entries.current?.open(place, key);
    else setTarget({ key });
  };

  const save = async (choice?: SaveCareerListsRequest["resume_choice"]) => {
    if (busy) return;
    setAsking(null);
    setError("");
    const wrong: Record<string, string> = {};
    const wrongName = typedName === null ? null : nameProblem(typedName);
    if (wrongName) wrong.full_name = wrongName;
    for (const field of fields) {
      const problem = field.key in typed && answerProblem(field, typed[field.key], texts[field.key], details);
      if (problem) wrong[field.key] = problem;
    }
    setErrors(wrong);
    const [first] = Object.keys(wrong);
    if (first) { jump(first); return; }
    if (career.changed || unread) {
      const place = (career.teamSize ?? 0) > MAX_TEAM ? "employment" : entries.current?.wrong();
      if (place) {
        setTab(place);
        if ((career.teamSize ?? 0) > MAX_TEAM) entries.current?.open(place, "team_size_managed");
        return;
      }
    }

    setBusy(true);
    try {
      let now = held;
      if (career.changed) {
        now = (await career.save(choice)) ?? now;
        setHalf(true);
        setHeld(now);
      }
      if (typing) {
        const answers = "phone" in typed ? { ...typed, phone: phoneOf(typed.phone) } : typed;
        const next = careerDetailsForSave({ ...now.details, ...answers });
        if (typedName !== null) await saveName(cleanName(typedName)).unwrap();
        await saveProfile({
          details: next, resume_version_id: now.resume_version_id, expected_details_revision: now.details_revision,
          complete: !profileProgress(fields, next, fullName).missing.length,
        }).unwrap();
      }
      showSuccessFeedback("Profile saved.");
      onDone();
    } catch (failure) {
      const code = getApiErrorCode(failure);
      const params = getApiErrorParams(failure);
      const message = getApiErrorMessage(failure, FALLBACK);
      const lacking = Array.isArray(params?.fields) ? params.fields.map(String) : [];
      const known = lacking.find((key) => tabOf(fields, key, true));
      if (code === "resume_choice_needed") setAsking("resume");
      else if (code === "profile_changed") setAsking("changed");
      else if (code === "career_entry_invalid" && entries.current) {
        const refused = entries.current.refuse({ section: String(params?.section), entry: Number(params?.entry), field: String(params?.field), message });
        setTab(refused.tab);
        setError(`${refused.name}: ${message}`);
      } else if (known) {
        const missing = code === "career_profile_incomplete";
        const field = fields.find(({ key }) => key === known);
        setErrors(Object.fromEntries(lacking.map((key) => [key, missing ? "This field is required." : message])));
        setError(missing ? `Please complete the required field: ${field ? labelOf(field, details) : "Full name"}.` : message);
        jump(known);
      } else setError(message);
    } finally {
      setBusy(false);
    }
  };

  const start = useEffectEvent(() => void save());
  useEffect(() => { if (asked) void Promise.resolve().then(() => start()); }, [asked]);
  /** Leaving a box may still add what was typed in it, so the save starts after that. */
  const submit = () => {
    const box = document.activeElement;
    if (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) box.blur();
    setAsked((times) => times + 1);
  };

  const theirs = THEIRS[career.saved?.resume === "TEXT" ? "TEXT" : "FILE"];
  const here = PROFILE_TABS.find(({ key }) => key === tab);
  const saveButton = (className: string) => (
    // The box is left when the click arrives: a badge added under the pointer moves the button away from it.
    <PillButton type="submit" size="compact" onMouseDown={(event) => event.preventDefault()} disabled={busy} isLoading={busy} className={className}>{busy ? "Saving…" : "Save"}</PillButton>
  );
  return (
    <div ref={page} className="mx-auto w-full max-w-[760px] scroll-mt-4 font-sans text-[#0A1931]">
      <form noValidate onSubmit={(event) => { event.preventDefault(); submit(); }} aria-busy={busy || undefined}>
        <div className="sticky top-0 z-20 -mx-1 space-y-3 border-b border-[#E7E0D4] bg-[#FFFCF7] px-1 pb-3 pt-2">
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Close" disabled={busy} onClick={close}
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full border border-[#E7E0D4] bg-white transition-colors hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-50">
              <X size={18} aria-hidden="true" />
            </button>
            <h1 ref={title} tabIndex={-1} className="min-w-0 flex-1 text-[18px] font-semibold leading-7 outline-none">Profile details</h1>
            {saveButton("!min-h-10 !py-2 !text-[14px]")}
          </div>
          <SlidingTabs label="Profile sections" selected={tab} disabled={busy} onChange={(key) => { setTab(key); setError(""); }}
            options={pages.map(({ key, tab: label }) => ({ key, label, needed: neededAt(key) }))} />
        </div>
        <fieldset disabled={busy} role="tabpanel" aria-label={here?.title} className="min-w-0 space-y-4 border-0 px-0 py-5">
          {error && <ErrorNote>{error}</ErrorNote>}
          <EntryTabs key={career.saved?.revision} career={career} tab={entryTab} at={opened === tab ? at : null} never={never} handleRef={entries} onUnread={setUnread} />
          {!entryTab && <>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold leading-6">{here?.title}</h2>
              <SectionStatus needed={neededAt(tab)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {tab === "basic" && <>
                <NamedBox name="full_name" label="Full name" required needed={!fullName.trim()} error={errors.full_name}>
                  {({ id, invalid, describedBy }) => (
                    <input id={id} type="text" autoComplete="name" value={fullName} aria-required aria-invalid={invalid || undefined} aria-describedby={describedBy} className={`${fieldClass} ${fieldBorder(invalid)}`}
                      onChange={(event) => { setTypedName(event.target.value); setErrors((now) => ({ ...now, full_name: "" })); }} />
                  )}
                </NamedBox>
                {email && (
                  <NamedBox name="email" label="Email ID" plain hint="Your verified account email.">
                    {({ id, describedBy }) => (
                      <div className="relative">
                        <Mail size={17} aria-hidden="true" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5F6B80]" />
                        <input id={id} type="email" readOnly value={email} aria-describedby={describedBy} className={`${fieldClass} ${fieldBorder(false)} !bg-[#F7F4EC] !pl-10 text-ellipsis !text-[#5F6B80]`} />
                      </div>
                    )}
                  </NamedBox>
                )}
              </>}
              {fieldsOf(tab, fields, details, true).map((field) => (
                <DetailBox key={field.key} field={field} label={labelOf(field, details)} details={details} text={texts[field.key]} required={requires(field, details)} needed={lacks(field, details)}
                  error={errors[field.key]} onChange={(value, text) => update(field.key, value, text)} />
              ))}
            </div>
          </>}
          {saveButton("w-full sm:w-auto sm:min-w-[200px]")}
        </fieldset>
      </form>
      <ConfirmModal variant="student" tone="danger" open={leaving.asked} icon={<CircleAlert size={19} />} title="Leave without saving?" description="The changes you made here are not saved yet."
        cancelLabel="Keep editing" confirmLabel="Discard changes" onClose={leaving.stay} onConfirm={leaving.go} />
      <ChoiceDialog open={asking === "resume"} title={theirs.title} description={theirs.words} onClose={() => setAsking(null)}
        first={{ label: "Make a new resume", onPress: () => void save("NEW") }} second={{ label: theirs.keep, onPress: () => void save("KEEP") }} />
      <ChoiceDialog open={asking === "changed"} title="Your profile was changed somewhere else"
        description={`${half ? "" : "Nothing was saved. "}Load the newer one to go on, and what you typed here goes. Or keep it, to copy it first.`} onClose={() => setAsking(null)}
        first={{ label: "Load the newer one", onPress: () => { career.discard(); onReload(); } }} second={{ label: "Keep what I typed", onPress: () => setAsking(null) }} />
    </div>
  );
}
