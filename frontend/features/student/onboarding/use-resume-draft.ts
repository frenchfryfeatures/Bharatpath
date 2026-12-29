"use client";

/**
 * The student's saved resume draft while it is edited: the quick screens, Check
 * your details and the resume builder. It owns what they type, so nothing the
 * server answers replaces it, and saves 700 ms after they stop. The app's
 * `useResumeBuilderDraft.ts` keeps the same rules.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
import { withoutEmpty } from "@/lib/career/quickResume";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import { hasPhoneMask } from "@/lib/phone/indian-mobile";
import { DraftQueue, type SaveState } from "@/lib/resume/draft-queue";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { studentResumeBuilderApi, type BuilderDraft } from "@/store/student/resume-builder.api";
import { BUILDER_TEMPLATE_KEYS } from "@/store/student/resume-builder-keys";

/** What they can change. The rest of a draft is the server's to say. */
type Typed = Pick<BuilderDraft, "template_key" | "content" | "style" | "quick_step" | "records">;

const NOT_LOADED = "Your resume could not be loaded. Check your connection and try again.";
const NOT_SAVED = "Your changes could not be saved. Check your connection and retry.";
const NOT_SAVED_BUT_KEPT = "Your changes could not be saved. They are kept in this browser. Check your connection and retry.";

// A server that did not send the screen they are on, or their salaries, is not sent any: a guess of ours would clear them.
const typedOf = ({ template_key, content, style, quick_step, records }: Typed): Typed => ({
  template_key, content, style, ...(quick_step === undefined ? {} : { quick_step }), ...(records ? { records } : {}),
});
/** Everything the resume is made of. A salary changes the profile, and an empty entry changes nothing. */
const printed = ({ template_key, content, style }: Typed) => JSON.stringify([template_key, withoutEmpty(content), style]);
const said = (draft: Typed) => printed(draft) + JSON.stringify(draft.records ?? null);

function withoutMask(content: BuilderDraft["content"], saved: BuilderDraft["content"]): BuilderDraft["content"] {
  if (!hasPhoneMask(content.contacts?.phone ?? "")) return content;
  const phone = saved.contacts?.phone ?? "";
  return { ...content, contacts: { ...content.contacts, phone: hasPhoneMask(phone) ? "" : phone } };
}

/* What has not reached the server, kept in this browser under the person's own id. */
const COPY = "bharatpath:student-resume-draft:v1:";
function dropCopies(but?: string): void {
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(COPY) && key !== but) window.localStorage.removeItem(key);
  } catch { /* A browser that keeps nothing has nothing to drop. */ }
}
/** For every way of signing out. */
export const clearResumeDraftCopies = () => dropCopies();
/** Null takes it away. False when this browser keeps nothing. */
function keepCopy(person: string | undefined, draft: Typed | null): boolean {
  if (!person) return false;
  try {
    if (draft) window.localStorage.setItem(COPY + person, JSON.stringify(draft));
    else window.localStorage.removeItem(COPY + person);
    return true;
  } catch { return false; }
}
/** This person's copy, when it says something the saved draft does not. */
function unsavedCopy(person: string, saved: BuilderDraft): BuilderDraft | null {
  try {
    const copy = JSON.parse(window.localStorage.getItem(COPY + person) ?? "null") as Partial<Typed> | null;
    if (!copy?.content || !copy.template_key || !BUILDER_TEMPLATE_KEYS.includes(copy.template_key)) return null;
    const draft = {
      ...saved, template_key: copy.template_key, content: withoutMask(copy.content, saved.content), style: copy.style ?? saved.style,
      ...(saved.records && copy.records ? { records: copy.records } : {}), ...(saved.quick_step !== undefined && copy.quick_step !== undefined ? { quick_step: copy.quick_step } : {}),
    };
    return said(draft) === said(saved) ? null : draft;
  } catch { return null; }
}

export type ResumeDraft = ReturnType<typeof useResumeDraft>;

export function useResumeDraft() {
  const dispatch = useAppDispatch();
  const person = useAppSelector((state) => state.auth.user?.id);
  const [draft, setDraft] = useState<BuilderDraft | null>(null);
  const [round, setRound] = useState(0);
  const [status, setStatus] = useState<SaveState>("idle");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState("");
  const [recovery, setRecovery] = useState<BuilderDraft | null>(null);
  const [changedElsewhere, setChangedElsewhere] = useState(false);

  const latest = useRef<BuilderDraft | null>(null);
  /** The draft as this page found it. */
  const opened = useRef<BuilderDraft | null>(null);
  const queue = useRef<DraftQueue<Typed> | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  /** They changed something since it was loaded. Only then is it saved without being asked. */
  const typed = useRef(false);
  const kept = useRef(false);
  /** The server's refusal once another tab or phone saved. Nothing more is sent until that is opened. */
  const refused = useRef<unknown>(null);
  /** Saves the page waits for, and says itself what went wrong with. */
  const awaited = useRef(0);
  /** The failure was said once, and not again at every pause in the typing. */
  const told = useRef(false);
  const mounted = useRef(false);
  const loads = useRef(0);
  const flash = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((next: BuilderDraft) => {
    latest.current = next;
    if (mounted.current) setDraft(next);
  }, []);
  const read = useCallback(
    () => dispatch(studentResumeBuilderApi.endpoints.getBuilderDraft.initiate(undefined, { forceRefetch: true, subscribe: false })).unwrap(),
    [dispatch],
  );

  const queueFor = useCallback((initial: BuilderDraft, saved: boolean) => {
    const own: DraftQueue<Typed> = new DraftQueue(typedOf(initial), saved, async (value) => {
      if (refused.current) throw refused.current;
      if (own !== queue.current) return;
      const answer = dispatch(studentResumeBuilderApi.endpoints.saveBuilderDraft.initiate({
        ...value,
        expected_updated_at: latest.current?.updated_at ?? null, expected_profile_revision: latest.current?.profile_revision,
        // It runs while they type: no "Saved" message each time.
        __suppressSuccessFeedback: true,
      }, { track: false })).unwrap();
      saving.current = answer.catch(() => {});
      const answered = await answer;
      if (own !== queue.current || !latest.current) return;
      const now = typedOf(latest.current);
      show({ ...answered, ...now });
      if (JSON.stringify(now) === JSON.stringify(value)) keepCopy(person, null);
    }, (state, error) => {
      if (own !== queue.current) return;
      const elsewhere = state === "error" && getApiErrorCode(error) === "draft_changed";
      if (elsewhere) refused.current = error;
      if (state === "saved") told.current = false;
      if (!mounted.current) return;
      clearTimeout(flash.current);
      setStatus(state);
      if (elsewhere) setChangedElsewhere(true);
      if (state === "saved") {
        setProblem("");
        flash.current = setTimeout(() => setStatus("idle"), 1600);
      }
      if (state !== "error" || elsewhere) return;
      const words = kept.current ? NOT_SAVED_BUT_KEPT : NOT_SAVED;
      // A server that answered says what is wrong.
      const why = typeof (error as { status?: unknown } | undefined)?.status === "number" ? getApiErrorMessage(error, words) : words;
      setProblem(why);
      if (awaited.current || told.current) return;
      told.current = true;
      showErrorFeedback(why);
    });
    return own;
  }, [dispatch, person, show]);

  /** The saved draft, in place of what is on the page. */
  const load = useCallback(async () => {
    const id = ++loads.current;
    setLoading(true);
    setFailed(false);
    if (person) dropCopies(COPY + person);
    queue.current?.dispose();
    // One already on its way would move the draft on after it was read.
    await saving.current;
    try {
      const answer = await read();
      if (!mounted.current || id !== loads.current) return;
      const content = withoutMask(answer.content, answer.content);
      const next = { ...answer, content };
      refused.current = null;
      typed.current = false;
      told.current = false;
      opened.current = next;
      queue.current?.dispose();
      queue.current = queueFor(next, answer.saved && content === answer.content);
      show(next);
      setRound((now) => now + 1);
      setChangedElsewhere(false);
      setProblem("");
      setStatus("idle");
      setRecovery(person ? unsavedCopy(person, next) : null);
    } catch {
      if (!mounted.current || id !== loads.current) return;
      setFailed(true);
      // What is on the page still has to be saved.
      if (queue.current && typed.current) queue.current.update(queue.current.value);
    } finally {
      if (mounted.current && id === loads.current) setLoading(false);
    }
  }, [person, queueFor, read, show]);

  /** Changes these answers on the page now, and on the server once they stop typing. */
  const update = useCallback((patch: Partial<BuilderDraft>) => {
    if (!latest.current || !queue.current) return;
    const before = JSON.stringify(typedOf(latest.current));
    show({ ...latest.current, ...patch });
    const value = typedOf(latest.current);
    if (JSON.stringify(value) === before) return;
    typed.current = true;
    kept.current = keepCopy(person, value);
    queue.current.update(value);
    // Typed back to what is saved.
    if (!queue.current.dirty) keepCopy(person, null);
  }, [person, show]);

  /** Save now and wait. Rejects with the reason, for the page to say. */
  const flush = useCallback(async () => {
    awaited.current++;
    try { await queue.current?.flush(); } finally { awaited.current--; }
  }, []);

  useEffect(() => {
    let here = true;
    mounted.current = true;
    // Read once the page is drawn.
    void Promise.resolve().then(() => { if (here) return load(); });
    return () => {
      here = false;
      mounted.current = false;
      clearTimeout(flash.current);
      queue.current?.dispose();
      if (typed.current) queue.current?.flush().catch(() => {});
    };
  }, [load]);

  useEffect(() => {
    const unsaved = () => typed.current && Boolean(queue.current?.dirty);
    const save = () => { if (unsaved()) queue.current?.flush().catch(() => { /* The copy is kept. */ }); };
    const hidden = () => { if (document.visibilityState === "hidden") save(); };
    const leaving = (event: BeforeUnloadEvent) => { if (unsaved()) event.preventDefault(); };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", save);
    window.addEventListener("beforeunload", leaving);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("beforeunload", leaving);
    };
  }, []);

  /** After a profile save moved the draft on: where it stands now, and nothing they typed changes. Rejects when it cannot be read. */
  const reread = useCallback(async () => {
    const answer = await read();
    if (latest.current) show({ ...answer, ...typedOf(latest.current) });
  }, [read, show]);
  /** Another call was refused with `draft_changed`: the same as when a save is. */
  const markChangedElsewhere = useCallback((error: unknown) => {
    refused.current = error;
    setChangedElsewhere(true);
  }, []);
  /** What the other tab or phone saved, in place of what this page holds. */
  const openNewer = useCallback(async () => {
    keepCopy(person, null);
    await load();
  }, [person, load]);
  const restore = useCallback(() => {
    if (!recovery) return;
    update(typedOf(recovery));
    setRound((now) => now + 1);
    setRecovery(null);
  }, [recovery, update]);
  const dismissRecovery = useCallback(() => {
    // What they typed since is their newest copy.
    if (!typed.current) keepCopy(person, null);
    setRecovery(null);
  }, [person]);
  const getLatest = useCallback(() => latest.current, []);
  /** Would the printed resume differ from the one this page opened? */
  const hasChanges = useCallback(() => Boolean(latest.current && opened.current && printed(latest.current) !== printed(opened.current)), []);

  /** The same, with what is never printed: a salary is worth asking about before they leave. */
  const hasUnsaved = useCallback(() => Boolean(latest.current && opened.current && said(latest.current) !== said(opened.current)), []);
  /** The draft as this page opened it, saved in place of what they typed since. Rejects when it cannot be. */
  const discardChanges = useCallback(async () => {
    if (!opened.current) return;
    update(typedOf(opened.current));
    setRound((now) => now + 1);
    await flush();
  }, [update, flush]);

  return {
    draft, status, loading,
    /** Why the last save failed, until one works. */
    problem,
    /** It could not be read. What was on the page before stays. */
    failed, notLoaded: NOT_LOADED,
    /** What an earlier visit typed and could not save, to offer them. */
    recovery, changedElsewhere,
    /** When it was last saved, for the calls that must name it. After a `flush`, ask `getLatest()`. */
    revision: draft?.updated_at ?? null,
    /** Moves when another draft takes the place of the one on the page: the `key` of whatever holds its own typing. */
    round,
    getLatest, update, flush, hasChanges, hasUnsaved, discardChanges, load, reread, openNewer, markChangedElsewhere, restore, dismissRecovery,
  };
}
