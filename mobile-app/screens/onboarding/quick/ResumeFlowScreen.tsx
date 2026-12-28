/**
 * The five quick screens (2026-12-28). One draft is open for all of them: two
 * would race on their last save. Every answer is saved to it as it is typed,
 * with the screen it was typed on, so any phone opens where they stopped.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '@/components/buttons/PrimaryButton';
import { SecondaryButton } from '@/components/buttons/SecondaryButton';
import { AppToast } from '@/components/feedback/AppToast';
import { getCareerProfile, saveCareerProfile } from '@/services/api/career';
import { polishResumeDraft, type ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { builderProblem, useResumeBuilderDraft } from '@/screens/onboarding/resume-builder/useResumeBuilderDraft';
import { withPolished, type OwnWords } from '@/utils/quickResume';
import { Colors } from '@/theme/tokens';
import { AboutStep } from './AboutStep';
import { CareerStep, type WorkStatus } from './CareerStep';
import { SkillsStep } from './SkillsStep';
import { StudyStep } from './StudyStep';
import { WorkStep } from './WorkStep';
import { Subtitle, Title, styles } from './QuickParts';

export function ResumeFlowScreen({ onBack, onDone }: {
  onBack: () => void;
  /** The five are finished and saved. */
  onDone: () => void | Promise<void>;
}) {
  const builder = useResumeBuilderDraft();
  const { draft, getLatest, update, flush } = builder;
  const [status, setStatus] = useState<WorkStatus | null>();
  const [lost, setLost] = useState(false);
  const [made, setMade] = useState<OwnWords[]>([]);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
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
    if (!ready || entered.current) return;
    entered.current = true;
    const latest = getLatest();
    if (latest && !latest.quick_step) update({ ...latest, quick_step: 1 });
  }, [ready, getLatest, update]);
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
      await onDone();
    } catch (error) {
      AppToast.error(builderProblem(error, 'Your resume could not be saved. Check your connection and try again.'));
    } finally {
      if (here.current) setBusy(false);
    }
  };

  const ask = (title: string, words: string, buttons: React.ReactNode) => (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={[styles.fill, { justifyContent: 'center', padding: 20, gap: 16 }]}>
        <Title>{title}</Title>
        <Subtitle>{words}</Subtitle>
        {buttons}
      </View>
    </SafeAreaView>
  );
  if (builder.changedElsewhere) return ask('Your answers changed on another device', 'Open the newer ones to go on. What you typed here since then is not kept.',
    <PrimaryButton label="Open the newer one" onPress={() => void builder.openNewer()} />);
  if ((!builder.loading && !draft) || lost) return ask('Your answers could not be loaded', 'Check your connection and try again.', <>
    <PrimaryButton label="Try again" onPress={() => { if (!draft) void builder.load(); if (status === undefined) void loadStatus(); }} />
    <SecondaryButton label="Back" onPress={onBack} />
  </>);
  if (builder.loading || !draft || status === undefined) return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={[styles.fill, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator accessibilityLabel="Opening your answers" color={Colors.brandAccent} size="large" /></View>
    </SafeAreaView>
  );
  if (builder.recovery) return ask('Some answers were not saved', 'You typed them on this phone, and they never reached your account.', <>
    <PrimaryButton label="Use them" onPress={() => { builder.restore(); void flush().catch(() => undefined); }} />
    <SecondaryButton label="Leave them out" onPress={builder.dismissRecovery} />
  </>);

  const shared = { content: draft.content, patch: save, onBack: back, notSaved: builder.status === 'error' };
  if (step === 1) return <AboutStep {...shared} onNext={() => void go(2)} />;
  if (step === 2) return <CareerStep saved={status} onSave={saveStatus} onBack={back} notSaved={shared.notSaved} onNext={() => void go(3)} />;
  if (step === 3) return <WorkStep {...shared} status={status} onStatus={saveStatus} ownWords={[...made, ...(builder.server?.own_words ?? [])]} onNext={afterWork} />;
  if (step === 4) return <StudyStep {...shared} onNext={() => void go(5)} />;
  return <SkillsStep {...shared} suggested={suggested} busy={busy} onNext={() => void finish()} />;
}
