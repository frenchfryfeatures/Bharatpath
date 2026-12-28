/**
 * The five quick screens and "Check your details" (2026-12-28). One draft is
 * open for all of them: two would race on their last save. Every answer is
 * saved to it as it is typed, with the screen it was typed on, so any phone
 * opens where they stopped.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '@/components/buttons/PrimaryButton';
import { SecondaryButton } from '@/components/buttons/SecondaryButton';
import { AppToast } from '@/components/feedback/AppToast';
import { getCareerProfile, saveCareerProfile } from '@/services/api/career';
import { approveResume, getOnboardingState, type OnboardingState } from '@/services/api/onboardingState';
import { getResumeVersionDetails } from '@/services/api/resume';
import { fillDraftFromResume, keepResumeDraft, polishResumeDraft, type ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { CheckDetailsScreen, type ResumeSource } from '@/screens/onboarding/CheckDetailsScreen';
import { builderProblem, useResumeBuilderDraft } from '@/screens/onboarding/resume-builder/useResumeBuilderDraft';
import { withPolished, type OwnWords } from '@/utils/quickResume';
import { Colors } from '@/theme/tokens';
import { AboutStep } from './AboutStep';
import { CareerStep, type WorkStatus } from './CareerStep';
import { SkillsStep } from './SkillsStep';
import { StudyStep } from './StudyStep';
import { WorkStep } from './WorkStep';
import { Subtitle, Title, styles } from './QuickParts';

const Ask = ({ title, words, children }: { title: string; words: string; children: React.ReactNode }) => (
  <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
    <View style={[styles.fill, { justifyContent: 'center', padding: 20, gap: 16 }]}>
      <Title>{title}</Title>
      <Subtitle>{words}</Subtitle>
      {children}
    </View>
  </SafeAreaView>
);
const Opening = () => (
  <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
    <View style={[styles.fill, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator accessibilityLabel="Opening your answers" color={Colors.brandAccent} size="large" /></View>
  </SafeAreaView>
);

export interface ResumeFlowProps {
  start: 'quick' | 'check';
  /** The resume to open on "Check your details", when the draft has yet to use it. */
  versionId?: string;
  /** The server's last answer about this student. */
  state: OnboardingState | null;
  onBack: () => void;
  /** The draft holds that resume now. */
  onOpened: () => void;
  /** The five are finished: it takes the place of any file chosen before. */
  onBuilt: () => void;
  onApproved: (state: OnboardingState) => void;
}

/** Opens the draft on the right resume first, and asks when that is theirs to say. */
export function ResumeFlowScreen(props: ResumeFlowProps) {
  const { versionId, onBack, onOpened, onApproved } = props;
  const [at, setAt] = useState<'opening' | 'which' | 'unreadable' | 'lost' | 'draft'>(props.start === 'check' && versionId ? 'opening' : 'draft');
  const [start, setStart] = useState(props.start);
  const [source, setSource] = useState<ResumeSource>('unknown');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const openFile = useCallback(async (replace = false) => {
    if (!versionId) return;
    setAt('opening');
    try {
      const [{ readable }, details] = await Promise.all([
        fillDraftFromResume(versionId, replace),
        // The name on the file is not theirs: they are told here, and the third time staff look.
        getResumeVersionDetails(versionId).catch(() => null),
      ]);
      if (!here.current) return;
      setNotice(details?.resume_name_notice ?? null);
      // Pasted text has no file of its own, so it is always drawn in our layout.
      setSource(!details ? 'unknown' : details.source === 'UPLOAD' ? 'file' : 'typed');
      setAt(readable ? 'draft' : 'unreadable');
      if (readable) onOpened();
    } catch (error) {
      if (here.current) setAt((error as { code?: string }).code === 'draft_has_answers' ? 'which' : 'lost');
    }
  }, [versionId, onOpened]);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || at !== 'opening') return;
    opened.current = true;
    void openFile();
  }, [at, openFile]);

  /** Runs one press, and says what went wrong with it. */
  const run = async (action: () => Promise<void>, notReached: string) => {
    setBusy(true);
    try { await action(); } catch (error) { AppToast.error(builderProblem(error, notReached)); } finally { if (here.current) setBusy(false); }
  };

  if (at === 'opening') return <Opening />;
  if (at === 'lost') return (
    <Ask title="Your resume could not be opened" words="Check your connection and try again. Your file is saved.">
      <PrimaryButton label="Try again" onPress={() => void openFile()} />
      <SecondaryButton label="Back" onPress={onBack} />
    </Ask>
  );
  if (at === 'which') return (
    <Ask title="Which one should we use?" words="You started typing your resume, and you also uploaded a file. We keep one of them.">
      <PrimaryButton label="Use my file" disabled={busy} onPress={() => void openFile(true)} />
      <SecondaryButton label="Keep what I typed" loading={busy} onPress={() => void run(async () => {
        await keepResumeDraft();
        onOpened();
        setAt('draft');
      }, 'Your answer could not be saved. Check your connection and try again.')} />
    </Ask>
  );
  if (at === 'unreadable') return (
    <Ask title="Your file is saved" words="We could read it, but could not sort it into sections to show you here. You can use it exactly as it is, or build one with us instead.">
      <PrimaryButton label="Use my file as it is" loading={busy} onPress={() => void run(async () => {
        onApproved(await approveResume({ resume_version_id: versionId }));
      }, 'Your resume could not be sent. Check your connection and try again.')} />
      <SecondaryButton label="Build one instead" disabled={busy} onPress={() => { setSource('typed'); setStart('quick'); setAt('draft'); }} />
      <SecondaryButton label="Choose another file" disabled={busy} onPress={onBack} />
    </Ask>
  );
  return <ResumeDraftFlow {...props} start={start} source={source} notice={notice} />;
}

const isEmpty = (content: ResumeBuilderContent) =>
  !content.experience?.length && !content.projects?.length && !content.education?.length && !content.skills?.length;

function ResumeDraftFlow({ start, source, notice, state, onBack, onBuilt, onApproved }: ResumeFlowProps & { source: ResumeSource; notice: string | null }) {
  const builder = useResumeBuilderDraft();
  const { draft, getLatest, update, flush, outOfDate } = builder;
  const [status, setStatus] = useState<WorkStatus | null>();
  const [lost, setLost] = useState(false);
  const [made, setMade] = useState<OwnWords[]>([]);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'quick' | 'check' | 'as-it-is' | null>(start === 'quick' ? 'quick' : null);
  const [from, setFrom] = useState(source);
  const here = useRef(true);
  const lastStep = useRef(1);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const loadStatus = useCallback(async () => {
    setLost(false);
    try {
      const { details } = await getCareerProfile();
      const said = details.work_status;
      if (here.current) setStatus(said === 'FRESHER' || said === 'EXPERIENCED' ? said : null);
    } catch {
      if (here.current) setLost(true);
    }
  }, []);
  useEffect(() => { void loadStatus(); }, [loadStatus]);

  const step = draft?.quick_step ?? lastStep.current;
  lastStep.current = step;
  const save = (values: Partial<ResumeBuilderContent>, quick_step: number | null = step) => {
    const latest = getLatest();
    if (latest) update({ ...latest, content: { ...latest.content, ...values }, quick_step });
  };
  // Started, from the first save on: a draft with no screen counts as finished.
  const entered = useRef(false);
  const ready = Boolean(draft) && !builder.recovery && !builder.loading;
  useEffect(() => {
    const latest = getLatest();
    if (!ready || !latest) return;
    if (view === null) {
      // Still in the five; or a file used as it is, which has no sections to check.
      setView(latest.quick_step ? 'quick' : !isEmpty(latest.content) ? 'check' : state?.resume_state === 'SAVED' ? 'as-it-is' : 'quick');
      return;
    }
    if (view !== 'quick' || entered.current) return;
    entered.current = true;
    // They chose to type it, so a file uploaded since the last save is not what opens next time.
    if (outOfDate) void keepResumeDraft().catch(() => undefined);
    if (!latest.quick_step) update({ ...latest, quick_step: 1 });
  }, [ready, view, state?.resume_state, outOfDate, getLatest, update]);
  const go = (next: number) => {
    save({}, next);
    return flush().catch(() => undefined);
  };
  const back = () => {
    if (step > 1) { void go(step - 1); return; }
    void flush().catch(() => undefined);
    onBack();
  };
  const saveStatus = async (next: WorkStatus) => {
    try {
      // The answers travel as one block, so the newest are read first.
      await flush();
      const { details } = await getCareerProfile();
      await saveCareerProfile({ ...details, work_status: next }, null, false);
      // The profile's change moved the draft on with it.
      await builder.reread();
      setStatus(next);
      return true;
    } catch (error) {
      AppToast.error(builderProblem(error, 'Your answer could not be saved. Check your connection and try again.'));
      return false;
    }
  };
  /** While they do the next screen. Slow, down or refused: their own words stay. */
  const polish = async () => {
    try {
      const { entries, skills } = await polishResumeDraft();
      const latest = getLatest();
      if (!here.current || !latest) return;
      setSuggested(skills);
      setMade((before) => [...entries, ...before]);
      const { content, changed } = withPolished(latest.content, entries);
      if (changed) update({ ...latest, content });
    } catch { /* their own words stay */ }
  };
  const afterWork = () => {
    const content = getLatest()?.content;
    const told = [...(content?.experience ?? []), ...(content?.projects ?? [])].some((row) => row.description);
    void go(4).then(() => { if (told) void polish(); });
  };
  const finish = async () => {
    setBusy(true);
    save({}, null);
    try {
      await flush();
      onBuilt();
      setFrom('typed');
      setView('check');
    } catch (error) {
      AppToast.error(builderProblem(error, 'Your resume could not be saved. Check your connection and try again.'));
    } finally {
      if (here.current) setBusy(false);
    }
  };

  if (builder.changedElsewhere) return (
    <Ask title="Your answers changed on another device" words="Open the newer ones to go on. What you typed here since then is not kept.">
      <PrimaryButton label="Open the newer one" onPress={() => void builder.openNewer()} />
    </Ask>
  );
  if ((!builder.loading && !draft) || lost) return (
    <Ask title="Your answers could not be loaded" words="Check your connection and try again.">
      <PrimaryButton label="Try again" onPress={() => { if (!draft) void builder.load(); if (status === undefined) void loadStatus(); }} />
      <SecondaryButton label="Back" onPress={onBack} />
    </Ask>
  );
  if (builder.loading || !draft || status === undefined) return <Opening />;
  if (builder.recovery) return (
    <Ask title="Some answers were not saved" words="You typed them on this phone, and they never reached your account.">
      <PrimaryButton label="Use them" onPress={() => { builder.restore(); void flush().catch(() => undefined); }} />
      <SecondaryButton label="Leave them out" onPress={builder.dismissRecovery} />
    </Ask>
  );
  if (view === null) return <Opening />;
  const ownWords = [...made, ...(builder.server?.own_words ?? [])];
  if (view === 'as-it-is') return (
    <Ask title="Your file is your resume, as it is" words="We could not sort it into sections, so there is nothing to check here.">
      <PrimaryButton label="Go on" loading={busy} onPress={() => {
        setBusy(true);
        void getOnboardingState().then(onApproved, (error) => {
          AppToast.error(builderProblem(error, 'We could not go on. Check your connection and try again.'));
          setBusy(false);
        });
      }} />
      <SecondaryButton label="Build one instead" onPress={() => { setFrom('typed'); setView('quick'); }} />
      <SecondaryButton label="Choose another file" onPress={onBack} />
    </Ask>
  );
  if (view === 'check') return (
    <CheckDetailsScreen builder={builder} ownWords={ownWords} state={state} source={from} nameNotice={notice} onBack={onBack} onApproved={onApproved} />
  );

  const shared = { content: draft.content, patch: save, onBack: back, notSaved: builder.status === 'error' };
  if (step === 1) return <AboutStep {...shared} onNext={() => void go(2)} />;
  if (step === 2) return <CareerStep saved={status} onSave={saveStatus} onBack={back} notSaved={shared.notSaved} onNext={() => void go(3)} />;
  if (step === 3) return <WorkStep {...shared} status={status} onStatus={saveStatus} ownWords={ownWords} onNext={afterWork} />;
  if (step === 4) return <StudyStep {...shared} onNext={() => void go(5)} />;
  return <SkillsStep {...shared} suggested={suggested} busy={busy} onNext={() => void finish()} />;
}
