/**
 * "Check your details" (2026-12-28): everything a resume says, open to edit,
 * for an upload and a quick build alike. Pressing the button is the student
 * approving it; nothing is scored before that. What is missing is marked and
 * never stops them: only a resume with no name does.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ArrowsClockwise } from 'phosphor-react-native';
import { BuilderField, BuilderRepeater, BuilderScroll } from '@/components/resume-builder/BuilderFields';
import { ResumeNameNotice } from '@/components/resume-details/ResumeNameNotice';
import { PrimaryButton } from '@/components/buttons/PrimaryButton';
import { AppToast } from '@/components/feedback/AppToast';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { IndianCityDropdown } from '@/components/inputs/IndianCityDropdown';
import { PhoneNumberInput } from '@/components/inputs/PhoneNumberInput';
import { getCareerFields, type CareerDetails, type CareerField } from '@/services/api/career';
import { approveResume, getOnboardingState, type MissingField, type OnboardingState } from '@/services/api/onboardingState';
import { requestResumePoints, type ResumeBuilderContent, type ResumePoint } from '@/services/api/resumeBuilder';
import { contacts, type Row } from '@/screens/onboarding/resume-builder/model';
import { builderProblem, type useResumeBuilderDraft } from '@/screens/onboarding/resume-builder/useResumeBuilderDraft';
import { nameProblem } from '@/utils/fullName';
import { kindOf, otherWords, regroup, type EntryKind, type OwnWords, type WorkSection } from '@/utils/quickResume';
import { Colors, Radii } from '@/theme/tokens';
import { FieldError, Labelled, TextBox } from './quick/QuickParts';

/** Where the draft came from, for the line that says what employers will get. */
export type ResumeSource = 'file' | 'typed' | 'unknown';

type Part = 'about' | 'jobs' | 'internships' | 'projects' | 'education' | 'skills' | 'certifications' | 'languages' | 'more';
/** The section that holds each answer the profile still lacks. */
const HOLDS: Record<string, Part> = {
  company_name: 'jobs', job_title: 'jobs', employment_start: 'jobs', employment_end: 'jobs', currently_employed: 'jobs', experience_years: 'jobs',
  institution: 'education', starting_year: 'education', passing_year: 'education',
};
const LINKS = contacts.filter((field) => field.kind === 'url');
const USUAL_LINKS = 3;

export function CheckDetailsScreen({ builder, ownWords, state, source, nameNotice, onBack, onApproved }: {
  builder: ReturnType<typeof useResumeBuilderDraft>;
  ownWords: OwnWords[];
  state: OnboardingState | null;
  source: ResumeSource;
  nameNotice: string | null;
  onBack: () => void;
  onApproved: (state: OnboardingState) => void;
}) {
  const { draft, getLatest, update, flush, reread, server } = builder;
  const content = draft?.content ?? {};
  const [missing, setMissing] = useState<MissingField[]>(state?.missing_fields ?? []);
  const [fields, setFields] = useState<CareerField[]>([]);
  const [details, setDetails] = useState<CareerDetails>({});
  const [allLinks, setAllLinks] = useState(false);
  const [asking, setAsking] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [jump, setJump] = useState<{ y: number } | null>(null);
  const [opened, setOpened] = useState<{ part: Part; index: number } | null>(null);
  const places = useRef<Partial<Record<Part, number>>>({});
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const patch = (values: Partial<ResumeBuilderContent>) => {
    const latest = getLatest();
    if (latest) update({ ...latest, content: { ...latest.content, ...values } });
  };

  // Sorted once, on opening: sorting as they type would move the row at the word "Intern".
  const work = (content.experience ?? []) as unknown as Row[];
  const [sorted, setSorted] = useState<EntryKind[]>(() => work.map(kindOf));
  const kinds = sorted.length === work.length ? sorted : work.map(kindOf);
  const group = (kind: EntryKind) => work.filter((_, i) => kinds[i] === kind);
  const saveGroup = (kind: EntryKind, items: Row[]) => {
    const next = regroup(work, kinds, kind, kind === 'internship' ? items.map((row) => (kindOf(row) === 'internship' ? row : { ...row, employment_type: 'Internship' })) : items);
    // Comparing rows finds the one taken away, so an unlabelled one keeps its place.
    setSorted(next.kinds);
    patch({ experience: next.rows } as unknown as Partial<ResumeBuilderContent>);
  };

  useEffect(() => { void getCareerFields().then((all) => { if (here.current) setFields(all); }, () => undefined); }, []);
  // What is still missing changes with every save.
  const savedAt = server?.updated_at;
  useEffect(() => {
    void getOnboardingState().then((next) => { if (here.current) setMissing(next.missing_fields); }, () => undefined);
  }, [savedAt]);

  const points = server?.points ?? [];
  const askPoints = async (byHand: boolean) => {
    setAsking(true);
    try {
      await flush();
      const { status } = await requestResumePoints();
      if (status === 'READY') await reread();
      else if (byHand) AppToast.info('New points are not available right now. Your resume is saved.');
    } catch (error) {
      if (byHand) AppToast.error(builderProblem(error, 'New points could not be loaded. Check your connection and try again.'));
    } finally {
      if (here.current) setAsking(false);
    }
  };
  // An upload brought its points with it. What was typed gets them here.
  const askedOnce = useRef(points.length > 0);
  const askNow = useRef(askPoints);
  askNow.current = askPoints;
  useEffect(() => {
    if (askedOnce.current) return;
    askedOnce.current = true;
    void askNow.current(false);
  }, []);

  const show = (part: Part) => setJump({ y: places.current[part] ?? 0 });
  const openPoint = (point: ResumePoint) => {
    const { section, entry } = point;
    if (section === 'summary') { show('about'); return; }
    if (section === 'skills') { show('skills'); return; }
    if (section === 'achievements') { show('more'); return; }
    if (section === 'experience') {
      const kind = entry === null ? undefined : kinds[entry];
      const part: Part = (kind ?? kinds[0]) === 'internship' ? 'internships' : 'jobs';
      show(part);
      if (kind && entry !== null) setOpened({ part, index: kinds.slice(0, entry).filter((each) => each === kind).length });
      return;
    }
    show(section);
    if (entry !== null && content[section]?.[entry]) setOpened({ part: section, index: entry });
  };

  const name = content.full_name ?? '';
  const problem = name.trim() ? nameProblem(name) : 'Enter your full name.';
  const answered = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== '' && value !== null)) as CareerDetails;
  const approve = async () => {
    if (problem) { setTried(true); show('about'); return; }
    setBusy(true);
    try {
      await flush();
      onApproved(await approveResume({ expected_updated_at: builder.revision.current, ...(Object.keys(answered).length ? { details: answered } : {}) }));
    } catch (error) {
      if ((error as { code?: string }).code === 'draft_changed') builder.setChangedElsewhere(true);
      else AppToast.error(builderProblem(error, 'Your resume could not be sent. Check your connection and try again. Nothing you typed is lost.'));
    } finally {
      if (here.current) setBusy(false);
    }
  };

  const contactValue = (key: string) => String((content.contacts as Row | null | undefined)?.[key] ?? '');
  const setContact = (key: string, value: unknown) => patch({ contacts: { ...content.contacts, [key]: value } as ResumeBuilderContent['contacts'] });
  const inResume = missing.filter((field) => field.held_by === 'RESUME' && field.key !== 'full_name');
  // Once asked for, a detail stays on the page while they answer it.
  const asked = fields.filter((field) => field.key in details || missing.some((each) => each.held_by === 'DETAILS' && each.key === field.key));
  const needed = (part: Part) => inResume.filter((field) => (HOLDS[field.key] ?? 'about') === part).map((field) => field.label).join(', ');

  const part = (key: Part, title: string | null, children: React.ReactNode) => (
    <View key={key} onLayout={(event) => { places.current[key] = event.nativeEvent.layout.y; }} style={styles.part}>
      {title && <Text accessibilityRole="header" style={styles.heading}>{title}</Text>}
      {!!needed(key) && <Text style={styles.needed}>Still needed: {needed(key)}</Text>}
      {children}
    </View>
  );
  const switchWords = (section: WorkSection, save: (values: Row, index: number) => void) => function Words(row: Row, index: number) {
    const other = otherWords(section, row, ownWords);
    return other && (
      <Pressable accessibilityRole="button" onPress={() => save(other.values, index)} hitSlop={6} style={styles.switch}>
        <ArrowsClockwise size={16} color={Colors.brandAccent} />
        <Text style={styles.link}>{other.to === 'own' ? 'Use my own words' : 'Use the improved lines'}</Text>
      </Pressable>
    );
  };
  const workGroup = (kind: 'job' | 'internship', key: Part, title: string, singular: string) => {
    const items = group(kind);
    return part(key, null, <BuilderRepeater relaxed section="experience" title={title} singular={singular} items={items} start={kind === 'internship' ? { employment_type: 'Internship' } : undefined}
      openAt={opened?.part === key ? opened : null} onChange={(next) => saveGroup(kind, next)}
      note={switchWords('experience', (values, index) => saveGroup(kind, items.map((row, i) => (i === index ? { ...row, ...values } : row))))} />);
  };
  const list = (key: Part, section: 'projects' | 'education' | 'certifications' | 'languages') => {
    const items = (content[section] ?? []) as unknown as Row[];
    const save = (next: Row[]) => patch({ [section]: next } as unknown as Partial<ResumeBuilderContent>);
    return part(key, null, <BuilderRepeater relaxed section={section} items={items} openAt={opened?.part === key ? opened : null} onChange={save}
      note={section === 'projects' ? switchWords('projects', (values, index) => save(items.map((row, i) => (i === index ? { ...row, ...values } : row)))) : undefined} />);
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.top}>
        <Pressable onPress={() => { void flush().catch(() => undefined); onBack(); }} disabled={busy} accessibilityRole="button" accessibilityLabel="Go back" style={styles.back}>
          <ArrowLeft size={20} color={Colors.navy} />
        </Pressable>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.title}>Check your details</Text>
      </View>
      <BuilderScroll jump={jump}>
        <Text style={styles.body}>This is what your resume says. Change anything that is not right.</Text>
        <ResumeNameNotice message={nameNotice} />

        {points.length > 0 ? (
          <View style={styles.points}>
            <Text accessibilityRole="header" style={styles.heading}>{points.length} {points.length === 1 ? 'way' : 'ways'} to improve your resume</Text>
            {points.map((point, index) => (
              <View key={point.advice} style={styles.point}>
                <Text style={styles.number}>{index + 1}</Text>
                <Text style={styles.advice}>{point.advice}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Edit: ${point.advice}`} onPress={() => openPoint(point)} hitSlop={8} style={styles.edit}><Text style={styles.link}>Edit</Text></Pressable>
              </View>
            ))}
            {server?.points_current === false && (
              <View style={styles.older}>
                <Text style={styles.hint}>You have edited your resume since these were written.</Text>
                {asking ? <ActivityIndicator accessibilityLabel="Getting new points" color={Colors.brandAccent} />
                  : <Pressable accessibilityRole="button" onPress={() => void askPoints(true)} hitSlop={8} style={styles.edit}><Text style={styles.link}>Get new points</Text></Pressable>}
              </View>
            )}
          </View>
        ) : asking && (
          <View style={[styles.points, styles.waiting]}>
            <ActivityIndicator color={Colors.brandAccent} />
            <Text style={styles.advice}>Looking for ways to make it better. You can go on meanwhile.</Text>
          </View>
        )}

        {part('about', 'About you', <>
          <TextBox label="Full name" value={name} onChangeText={(full_name) => patch({ full_name })} error={tried && problem ? problem : undefined} autoCapitalize="words" autoCorrect={false} maxLength={200} />
          <TextBox label="Headline" optional value={content.headline ?? ''} onChangeText={(headline) => patch({ headline })} placeholder="e.g. Sales executive with 2 years in retail" />
          <Labelled label="City">
            <IndianCityDropdown allowCustom value={content.location ?? ''} placeholder="Search a city" modalTitle="Your city" onChange={(location) => patch({ location })} />
          </Labelled>
          <TextBox label="About you in a few lines" optional multiline value={content.summary ?? ''} onChangeText={(summary) => patch({ summary })} />
          <TextBox label="Email" value={contactValue('email')} onChangeText={(email) => setContact('email', email)} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <PhoneNumberInput label="Phone number" value={contactValue('phone')} onChange={(phone) => setContact('phone', phone)} />
          {LINKS.filter((field, index) => allLinks || index < USUAL_LINKS || contactValue(field.key)).map((field) => (
            <BuilderField key={field.key} field={field} value={contactValue(field.key)} onChange={(value) => setContact(field.key, value)} />
          ))}
          {!allLinks && <Pressable accessibilityRole="button" onPress={() => setAllLinks(true)} hitSlop={8} style={styles.edit}><Text style={styles.link}>More links</Text></Pressable>}
          {(allLinks || Boolean(content.contacts?.others?.length)) && <BuilderRepeater relaxed section="contact_links" items={(content.contacts?.others ?? []) as unknown as Row[]} onChange={(others) => setContact('others', others)} />}
        </>)}
        {workGroup('job', 'jobs', 'Jobs', 'Job')}
        {workGroup('internship', 'internships', 'Internships', 'Internship')}
        {list('projects', 'projects')}
        {list('education', 'education')}
        {part('skills', 'Skills', <BuilderField field={{ key: 'skills', label: 'Your skills, separated by commas', kind: 'list', suggestSkills: true }} value={content.skills ?? []} onChange={(skills) => patch({ skills: skills as string[] })} />)}
        {list('certifications', 'certifications')}
        {list('languages', 'languages')}
        {part('more', 'More about you', <>
          <BuilderField field={{ key: 'achievements', label: 'Achievements', kind: 'lines' }} value={content.achievements ?? []} onChange={(achievements) => patch({ achievements: achievements as string[] })} />
          <BuilderField field={{ key: 'interests', label: 'Interests', kind: 'list' }} value={content.interests ?? []} onChange={(interests) => patch({ interests: interests as string[] })} />
          <BuilderRepeater relaxed section="other_sections" items={(content.other_sections ?? []) as unknown as Row[]} onChange={(rows) => patch({ other_sections: rows } as unknown as Partial<ResumeBuilderContent>)} />
        </>)}

        {asked.length > 0 && (
          <View style={styles.part}>
            <Text accessibilityRole="header" style={styles.heading}>A few more details</Text>
            <Text style={styles.hint}>These are for your profile, not your resume. You can finish these later.</Text>
            {asked.map((field) => {
              const value = String(details[field.key] ?? '');
              const set = (next: string) => setDetails((before) => ({ ...before, [field.key]: field.type === 'number' ? (next ? Number(next) : '') : next, ...(field.key === 'annual_salary' ? { annual_salary_currency: next ? 'INR' : '' } : {}) }));
              if (field.options.length) return (
                <Labelled key={field.key} label={field.label}>
                  <DropdownSelect value={value} options={field.options} placeholder="Choose one" modalTitle={field.label} onChange={set} />
                </Labelled>
              );
              return <TextBox key={field.key} label={field.key === 'annual_salary' ? 'Yearly salary in rupees' : field.label} value={value} keyboardType={field.type === 'number' ? 'number-pad' : 'default'}
                maxLength={field.type === 'number' ? 9 : 200} onChangeText={(text) => set(field.type === 'number' ? text.replace(/\D/g, '') : text)} />;
            })}
          </View>
        )}
      </BuilderScroll>
      <View style={styles.footer}>
        {tried && problem && <FieldError>{problem}</FieldError>}
        {builder.status === 'error' && <Text accessibilityLiveRegion="polite" style={styles.hint}>Not saved yet. Your changes are kept on this phone.</Text>}
        <Text style={styles.hint}>
          {source === 'typed' ? 'Employers get a resume made from these details, in our layout.'
            : builder.hasChanges() ? 'You changed something, so employers get a new resume made from these details, in our layout, and not your file.'
              : source === 'file' ? 'Your file stays your resume, exactly as it is.'
                : 'What you change here goes into a new resume in our layout. A file you leave unchanged stays as it is.'}
        </Text>
        <PrimaryButton label="This is right, continue" loading={busy} onPress={() => void approve()} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.offWhite },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.surface.hairline },
  back: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: Colors.navy },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.text.primary },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 25, color: Colors.navy },
  part: { gap: 14, padding: 16, borderRadius: Radii.card, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card },
  needed: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.amber.fg, backgroundColor: Colors.amber.bg, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, overflow: 'hidden' },
  points: { gap: 12, padding: 16, borderRadius: Radii.card, backgroundColor: Colors.indigoSemantic.bg },
  waiting: { flexDirection: 'row', alignItems: 'center' },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  number: { width: 24, height: 24, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontFamily: 'GeneralSans-Bold', fontSize: 13, lineHeight: 24, color: '#FFFFFF', backgroundColor: Colors.brandAccent },
  advice: { flex: 1, minWidth: 0, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 21, color: Colors.navy },
  edit: { minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' },
  older: { gap: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#DCCFF3', alignItems: 'flex-start' },
  switch: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 6 },
  link: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.brandAccent },
  hint: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: Colors.text.muted },
  footer: { gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderTopWidth: 1, borderTopColor: Colors.surface.hairline, backgroundColor: Colors.offWhite },
});
