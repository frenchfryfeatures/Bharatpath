import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AppToast } from '@/components/feedback/AppToast';
import { hasPhoneMask } from '@/utils/indianMobile';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuthContext } from '@/context/AuthContext';
import { getBaseUrl } from '@/services/api/client';
import * as service from '@/services/api/resumeBuilder';
import { DEFAULT_RESUME_STYLE, type ResumeAccentInfo, type ResumeBuilderContent, type ResumeDraftResponse, type ResumeFontInfo, type ResumeTemplateInfo } from '@/services/api/resumeBuilder';
import { ResumeDraftQueue, type SaveState } from '@/services/storage/resumeDraftQueue';
import { withoutEmpty } from '@/utils/quickResume';
import type { BuilderDraft } from './model';

export type ResumeBuilderApi = Pick<typeof service, 'getResumeDraft' | 'getResumeTemplates' | 'saveResumeDraft' | 'previewResumeDraft' | 'downloadAndShareResumePdf' | 'pushResumeDraft' | 'resetResumeDraft' | 'keepResumeDraft'> & {
  storageScope?: string;
};

/** A server that answered says what is wrong; `notReached` is for one that did not. */
export const builderProblem = (error: unknown, notReached: string) =>
  (error as { status?: number } | undefined)?.status ? (error as Error).message : notReached;

function replaceMaskedPhone(content: ResumeBuilderContent, fallback: ResumeBuilderContent): ResumeBuilderContent {
  if (!hasPhoneMask(content.contacts?.phone ?? '')) return content;
  const phone = fallback.contacts?.phone ?? '';
  return { ...content, contacts: { ...content.contacts, phone: hasPhoneMask(phone) ? '' : phone } };
}

/** Everything the resume is made of: a salary changes the profile, an empty entry changes nothing, and the file stays as it is. */
const printed = ({ records: _, ...draft }: BuilderDraft) => JSON.stringify({ ...draft, content: withoutEmpty(draft.content) });

export function useResumeBuilderDraft(api: ResumeBuilderApi = service, initialContent?: ResumeBuilderContent) {
  const revision=useRef<string|null>(null);
  const [conflicts,setConflicts]=useState<string[]>([]);
  const initialDocument = useRef(initialContent);
  const { session } = useAuthContext();
  const account = session?.userId || session?.subject || session?.email || 'candidate';
  const key = `resume-builder:pending:v1:${api.storageScope || getBaseUrl()}:${account}`;
  const [previewSnapshot, setPreviewSnapshot] = useState("");
  // A new number each time another draft takes the place of the one on screen.
  const [round, setRound] = useState(0);
  const [draft, setDraft] = useState<BuilderDraft | null>(null);
  const [templates, setTemplates] = useState<ResumeTemplateInfo[]>([]);
  const [templateVersion, setTemplateVersion] = useState('');
  const [fonts, setFonts] = useState<ResumeFontInfo[]>([]);
  const [accents, setAccents] = useState<ResumeAccentInfo[]>([]);
  const [styleSupported, setStyleSupported] = useState(false);
  const [photoAvailable, setPhotoAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<SaveState>('idle');
  const [outOfDate, setOutOfDate] = useState(false);
  // Another device or tab saved since. Our saves are refused until it is opened.
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  // The server's last answer, for what stands beside the draft.
  const [server, setServer] = useState<ResumeDraftResponse | null>(null);
  const [recovery, setRecovery] = useState<BuilderDraft | null>(null);
  const queue = useRef<ResumeDraftQueue<BuilderDraft> | null>(null);
  const explicitSaves = useRef(0);
  const latest = useRef<BuilderDraft | null>(null);
  // The draft as this editing session found it: what Cancel goes back to.
  const opened = useRef<BuilderDraft | null>(null);
  const mounted = useRef(true);
  const generation = useRef(0);
  const flash = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storage = useRef<Promise<unknown>>(Promise.resolve());
  const backup = useCallback((value: BuilderDraft | null) => {
    storage.current = storage.current.catch(() => { }).then(() => value ? AsyncStorage.setItem(key, JSON.stringify(value)) : AsyncStorage.removeItem(key));
    return storage.current;
  }, [key]);
  const load = useCallback(async () => {
    const loadId = ++generation.current;
    setLoading(true);
    setRecovery(null);
    try {
      const [response, catalogue, saved] = await Promise.all([api.getResumeDraft(), api.getResumeTemplates(), AsyncStorage.getItem(key).catch(() => null)]);
      if (!mounted.current || loadId !== generation.current)
        return;
      const content = replaceMaskedPhone(initialDocument.current ?? response.content, response.content);
      revision.current=response.updated_at ?? null;
      setChangedElsewhere(false);
      setServer(response);
      setConflicts(response.draft_conflicts ?? []);
      const hasStyleSupport = response.style !== undefined || Boolean(catalogue.fonts?.length);
      const style = response.style ?? DEFAULT_RESUME_STYLE;
      const at = { ...(response.quick_step === undefined ? {} : { quick_step: response.quick_step }), ...(response.records ? { records: response.records } : {}) };
      const initial: BuilderDraft = { template_key: response.template_key, content, style, ...at };
      latest.current = initial;
      opened.current = { template_key: response.template_key, content: response.content, style, ...at };
      setPreviewSnapshot(printed(initial));
      setDraft(initial);
      setRound(now => now + 1);
      setTemplates(catalogue.templates);
      setTemplateVersion(catalogue.version);
      setFonts(catalogue.fonts ?? []);
      setAccents(catalogue.accents ?? []);
      setStyleSupported(hasStyleSupport);
      setPhotoAvailable(Boolean(response.photo_available));
      setOutOfDate(Boolean(response.out_of_date));
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          // A backup from before styles or records existed keeps the saved ones.
          const { template_key, content: typed, style: look, ...beside } = (parsed && typeof parsed === 'object' ? parsed : {}) as Partial<BuilderDraft>;
          const local = { template_key, content: typed, style: look ?? style, ...at, ...beside } as BuilderDraft;
          if (local?.content && catalogue.templates.some(t => t.key === local.template_key) && JSON.stringify(local) !== JSON.stringify(initial))
            setRecovery({ ...local, content: replaceMaskedPhone(local.content, response.content) });
        }
        catch { }
      }
      queue.current?.dispose();
      queue.current = new ResumeDraftQueue(initial, response.saved && !initialDocument.current && content === response.content, async (value) => {
        const result=await api.saveResumeDraft(value.template_key, value.content, hasStyleSupport ? value.style : undefined, revision.current, response.profile_revision, value.quick_step, response.records ? value.records : undefined);
        revision.current=result.updated_at ?? null;
        if (mounted.current) setServer(result);
        setConflicts(result.draft_conflicts ?? []);
        if (JSON.stringify(latest.current) === JSON.stringify(value))
          await backup(null).catch(() => { });
      }, (state, error) => {
        if (!mounted.current)
          return;
        if (flash.current)
          clearTimeout(flash.current);
        setStatus(state);
        if (state === 'saved') {
          flash.current = setTimeout(() => {
            if (mounted.current)
              setStatus('idle');
          }, 1600);
        }
        const elsewhere = state === 'error' && (error as { code?: string } | undefined)?.code === 'draft_changed';
        if (elsewhere) setChangedElsewhere(true);
        if (state === 'error' && !elsewhere && explicitSaves.current === 0)
          AppToast.error(builderProblem(error, 'Your changes could not be saved. They are kept on this device. Check your connection and retry.'));
      });
    }
    catch (error) {
      if (mounted.current && loadId === generation.current)
        AppToast.error(builderProblem(error, 'Your resume could not be loaded. Check your connection and try again.'));
    }
    finally {
      if (mounted.current && loadId === generation.current)
        setLoading(false);
    }
  }, [key, backup, api]);
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      generation.current++;
      if (flash.current)
        clearTimeout(flash.current);
      const current = queue.current;
      current?.dispose();
      void current?.flush().catch(() => { });
    };
  }, [load]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active')
        void queue.current?.flush().catch(() => { });
    }); return () => listener.remove();
  }, []);
  const update = useCallback((value: BuilderDraft) => {
    latest.current = value;
    setDraft(value);
    void backup(value).catch(() => { });
    queue.current?.enqueue(value);
  }, [backup]);
  const flush = useCallback(async () => {
    explicitSaves.current++;
    try {
      await queue.current?.flush();
    } finally {
      explicitSaves.current--;
    }
  }, []);
  /** Fill the draft again from the uploaded resume and the profile answers. */
  const refill = useCallback(async () => {
    // A save still waiting would land on top of the refilled draft.
    await flush().catch(() => { });
    await api.resetResumeDraft();
    // What the builder was opened with is now older than the draft itself.
    initialDocument.current = undefined;
    await backup(null).catch(() => { });
    await load();
  }, [flush, api, backup, load]);
  /** The draft's revision again, after a profile save moved it on. */
  const reread = useCallback(async () => {
    const response = await api.getResumeDraft();
    revision.current = response.updated_at ?? null;
    if (mounted.current) setServer(response);
  }, [api]);
  /** What another device saved, in place of what this one holds. */
  const openNewer = useCallback(async () => {
    initialDocument.current = undefined;
    queue.current?.dispose();
    queue.current = null;
    await backup(null).catch(() => { });
    await load();
  }, [backup, load]);
  /** Edited since this session opened the builder? */
  const hasChanges = useCallback(
    () => Boolean(latest.current && opened.current && printed(latest.current) !== printed(opened.current)),
    [],
  );
  /** The same, with what is never printed: a salary is worth asking about before they leave. */
  const hasUnsaved = useCallback(
    () => hasChanges() || JSON.stringify(latest.current?.records) !== JSON.stringify(opened.current?.records),
    [hasChanges],
  );
  /** Put the saved draft back as this session found it, and save that. The
   *  resume itself (any pushed version) is a separate record and untouched. */
  const discardChanges = useCallback(async () => {
    if (!opened.current) return;
    update(opened.current);
    setRound(now => now + 1);
    await flush();
    await backup(null).catch(() => { });
  }, [update, flush, backup]);
  return {
    hasChanges, hasUnsaved, round, discardChanges, refill, reread, openNewer, changedElsewhere, setChangedElsewhere, server,
    previewChanged: Boolean(draft && printed(draft) !== previewSnapshot),
    markPreviewed: (value: BuilderDraft) => setPreviewSnapshot(printed(value)),
    conflicts,revision,draft, templates, templateVersion, fonts, accents, styleSupported, photoAvailable, setPhotoAvailable, loading, status, recovery, load, update, flush, outOfDate, setOutOfDate,
    getLatest: () => latest.current,
    restore: () => {
      if (recovery) {
        update(recovery);
        setRound(now => now + 1);
        setRecovery(null);
      }
    },
    dismissRecovery: () => { setRecovery(null); void backup(null).catch(() => { }); }
  };
}
