import { ZoomableResumePages } from '@/components/resume-builder/ZoomableResumePages';
import React, { useEffect, useRef, useState } from 'react';
import { AppModal as Modal } from '@/components/layout/AppModal';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, KeyboardAvoidingView, BackHandler, Keyboard } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ArrowRight, Eye, DownloadSimple, Cloud, CloudWarning, Check, Plus, X, UploadSimple, ArrowsClockwise, Info } from 'phosphor-react-native';
import { BuilderField, BuilderRepeater, BuilderScroll } from '@/components/resume-builder/BuilderFields';
import { SkillSuggestions } from '@/components/resume-builder/SkillSuggestions';
import { TemplateSelector } from '@/components/resume-builder/TemplateSelector';
import { ResumeStylePanel } from '@/components/resume-builder/ResumeStylePanel';
import { DraftChanges } from '@/components/resume-builder/DraftChanges';
import { draftChanges, type ComparedResume } from '@/services/profile/draftChanges';
import { builderProblem, useResumeBuilderDraft, type ResumeBuilderApi } from './resume-builder/useResumeBuilderDraft';
import * as defaultApi from '@/services/api/resumeBuilder';
import { BuilderEntries, type OpenWrong } from './resume-builder/BuilderEntries';
import { withoutEmpty } from '@/utils/quickResume';
import type { CareerRecords } from '@/utils/careerRecords';
import { contacts, listedSteps, steps, stepErrors, finalErrors, validationMessage, type Row } from './resume-builder/model';
import type { ResumeBuilderContent, ResumePushResponse, ResumeStyle } from '@/services/api/resumeBuilder';
import { AppAlert } from '@/components/feedback/AppAlert';
import { AppToast } from '@/components/feedback/AppToast';
import { savedMessage } from '@/services/files/saveToDevice';
import { PhoneNumberInput } from '@/components/inputs/PhoneNumberInput';
import { indianMobileError } from '@/utils/indianMobile';
/** The builder opened from the resume page, where finishing saves the primary resume. */
export interface ResumeBuilderProfile {
  /** The resume on the profile was uploaded, so its own design is about to be replaced. */
  fromUpload: boolean;
  /** The current resume, to list what the draft changes on it: null when it
   *  cannot be compared, absent when there is none or it is still loading. */
  compareWith?: ComparedResume | null;
}

const WRONG = 'Fix what is marked in red first.';
const SHOWN: Record<string, string> = { experience: 'Jobs and internships' };
/** A project is hidden by its name, so one renamed while it is hidden is hidden by the new one. */
function stillHidden(style: ResumeStyle, before: ResumeBuilderContent['projects'], after: ResumeBuilderContent['projects']): ResumeStyle {
  const hidden = style.hidden_projects;
  if (!hidden?.length || !after || before?.length !== after.length) return style;
  const renamed = after.filter((project, i) => project.name !== before[i].name && hidden.includes(before[i].name ?? ''));
  if (!renamed.length) return style;
  const left = hidden.filter(key => after.some(project => project.name === key) || !before.some(project => project.name === key));
  return { ...style, hidden_projects: Array.from(new Set([...left, ...renamed.map(project => project.name ?? '')])) };
}

export function ResumeBuilderScreen({ onDone, onBack, onUploadCv, api = defaultApi, initialContent, initialStep = 0, startWithTemplates, profile }: {
  /** Open on the template picker even when content is handed in (2026-11-23). */
  startWithTemplates?: boolean;
  profile?: ResumeBuilderProfile;
  api?: ResumeBuilderApi;
  initialContent?: ResumeBuilderContent;
  initialStep?: number;
  onDone: (resumeVersionId: string, pushed: ResumePushResponse) => void | Promise<void>;
  onBack: () => void;
  onUploadCv?: () => void;
}) {
  const builder = useResumeBuilderDraft(api, initialContent);
  const [selecting, setSelecting] = useState(startWithTemplates ?? !initialContent);
  const [step, setStep] = useState(initialStep);
  const [completed, setCompleted] = useState<number[]>(initialContent ? steps.map((_,index)=>index) : []);
  const [templateModal, setTemplateModal] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [skill, setSkill] = useState('');
  const [operation, setOperation] = useState<'preview' | 'download' | 'submit' | 'leave' | 'next' | 'reset' | 'save' | null>(null);
  const [preview, setPreview] = useState<{
    pages: string[];
    mime: string;
  } | null>(null);
  const tabs = useRef<ScrollView>(null);
  const tabPositions = useRef<Record<number, number>>({});
  const leaving = useRef(false);
  const active = Boolean(operation);
  const [resolution,setResolution]=useState<'draft'|'profile'>();
  const [visibilityOpen,setVisibilityOpen]=useState(false);
  const draft = builder.draft;
  const content = draft?.content || {};
  // Work and studies in onboarding's own boxes, where the server keeps what stands beside them.
  const listed = Boolean(draft?.records);
  const names = listed ? listedSteps : steps;
  const name = names[step];
  const last = names.length - 1;
  const entryStep = !selecting && listed && (name === 'Work' || name === 'Education') ? name : null;
  const openWrong = useRef<OpenWrong | null>(null);
  const patch = (values: Partial<ResumeBuilderContent>, records?: CareerRecords) => {
    const latest = builder.getLatest();
    if (latest)
      builder.update({ ...latest, content: { ...latest.content, ...values }, style: stillHidden(latest.style, latest.content.projects, values.projects), ...(records ? { records } : {}) });
    // Edits may invalidate a completed step, so its checkmark is removed until revalidated.
    setCompleted(previous => previous.filter(index => index !== step));
  };
  const flushAndLeave = async (action: () => void) => {
    if (leaving.current)
      return;
    leaving.current = true;
    setOperation('leave');
    if (skill.trim())
      addSkills();
    try {
      await builder.flush();
      action();
    }
    catch (error) {
      AppAlert.alert('Leave Resume Builder?', 'Your changes are kept on this device. Retry before leaving, or come back later to restore them.', [
        { text: 'Leave and keep on device', style: 'secondary', onPress: action },
        { text: 'Retry', onPress: () => void flushAndLeave(action) },
      ], { showCloseButton: true, closeButtonLabel: 'Keep editing', stackActions: true, onShow: () => AppToast.error(builderProblem(error, 'Your changes could not be saved.')) });
    }
    finally {
      leaving.current = false;
      setOperation(null);
    }
  };
  const back = () => {
    if (active)
      return;
    Keyboard.dismiss();
    if (templateModal) {
      setTemplateModal(false);
      return;
    }
    if (preview) {
      setPreview(null);
      return;
    }
    if (!selecting) {
      if (step > 0)
        setStep(index => index - 1);
      else
        setSelecting(true);
      return;
    }
    void flushAndLeave(onBack);
  };
  // Cancel (2026-11-23): leave without walking back through every section.
  // Nothing changed -> leave. Changed -> ask; Discard restores the draft as
  // this session opened it and never touches a resume already pushed.
  const cancel = () => {
    if (!builder.hasUnsaved()) { void flushAndLeave(onBack); return; }
    AppAlert.alert('Leave Resume Builder?', 'You have unsaved changes from this session. If you discard them, your updated information will be lost.', [
      {
        text: 'Discard changes', style: 'secondary', onPress: async () => {
          setOperation('reset');
          try {
            await builder.discardChanges();
            onBack();
          } catch {
            AppToast.error('Your changes could not be discarded. Please try again.');
          } finally {
            setOperation(null);
          }
        },
      },
      { text: 'Save and exit', onPress: () => { void flushAndLeave(onBack); } },
    ], { showCloseButton: true, closeButtonLabel: 'Keep editing', stackActions: true });
  };
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { backRef.current(); return true; }); return () => listener.remove(); }, []);
  useEffect(() => { tabs.current?.scrollTo({ x: Math.max(0, (tabPositions.current[step] || 0) - 20), animated: true }); }, [step]);
  const addSkills = (text = skill) => {
    const values = text.split(',').map(item => item.trim()).filter(Boolean);
    const latest = builder.getLatest();
    if (!latest)
      return;
    if (values.length) {
      const next = [...(latest.content.skills || [])];
      for (const value of values)
        if (!next.some(item => item.toLowerCase() === value.toLowerCase()))
          next.push(value);
      patch({ skills: next });
    }
    setSkill('');
  };
  const next = async () => {
    if (active || !draft)
      return;
    if (name === 'Skills' && skill.trim())
      addSkills();
    const latest = builder.getLatest()!;
    if (entryStep && openWrong.current?.(entryStep)) {
      Keyboard.dismiss();
      AppToast.error(WRONG);
      return;
    }
    const validation = selecting ? [] : stepErrors(step, latest.content, names);
    if (validation.length) {
      Keyboard.dismiss();
      AppToast.error(validationMessage(validation));
      return;
    }
    setOperation('next');
    try {
      await builder.flush();
      Keyboard.dismiss();
      if (selecting)
        setSelecting(false);
      else {
        setCompleted(previous => Array.from(new Set([...previous, step])));
        setStep(index => Math.min(last, index + 1));
      }
    }
    catch (error) {
      AppToast.error(builderProblem(error, 'Your changes could not be saved. Check your connection and retry.'));
    }
    finally {
      setOperation(null);
    }
  };
  const output = async (kind: 'preview' | 'download' | 'submit') => {
    if (active)
      return;
    if (skill.trim())
      addSkills();
    const latest = builder.getLatest();
    if (!latest) return;
    if (kind === 'submit') {
      if (builder.conflicts.length && !resolution) return AppToast.error('Choose the profile or draft for the conflicting sections first.');
      const wrongStep = listed ? (['Work', 'Education'] as const).find(each => openWrong.current?.(each)) : undefined;
      if (wrongStep) {
        Keyboard.dismiss();
        AppToast.error(WRONG);
        setStep(names.indexOf(wrongStep));
        return;
      }
      const document = listed ? withoutEmpty(latest.content) : latest.content;
      const invalid = finalErrors(document, names);
      if (invalid.length) {
        Keyboard.dismiss();
        AppToast.error(validationMessage(invalid));
        const first = names.findIndex((_, index) => stepErrors(index, document, names).length > 0);
        if (first >= 0)
          setStep(first);
        return;
      }
    }
    const phoneError = indianMobileError(latest.content.contacts?.phone);
    if (phoneError) {
      Keyboard.dismiss();
      AppToast.error(phoneError);
      if (!selecting) setStep(0);
      return;
    }
    setOperation(kind);
    Keyboard.dismiss();
    try {
      if (kind !== 'preview') await builder.flush();
      const value = builder.getLatest();
      if (!value)
        return;
      if (kind === 'preview') {
        const result = await api.previewResumeDraft(
          value.template_key,
          value.content,
          builder.styleSupported ? value.style : undefined,
        );
        builder.markPreviewed(value);
        setPreview({ pages: result.pages, mime: result.mime });
      }
      else if (kind === 'download') {
        const saved = savedMessage((await api.downloadAndShareResumePdf(value.content.full_name)).outcome);
        if (saved) AppToast.success(saved);
      }
      else {
        const result = await api.pushResumeDraft(resolution,builder.revision.current);
        await onDone(result.resume_version_id, result);
      }
    }
    catch (error) {
      if ((error as { code?: string } | undefined)?.code === 'draft_changed') { builder.setChangedElsewhere(true); return; }
      AppToast.error(builderProblem(error, kind === 'preview' ? 'Your resume preview could not be opened. Check your details and connection, then try again.' : kind === 'download' ? 'Your PDF could not be downloaded. Your edits are still here; please try again.' : 'Your resume could not be finalized. Check your details and retry.'));
    }
    finally {
      setOperation(null);
    }
  };
  const saveDraft = async () => {
    if (active)
      return;
    if (skill.trim())
      addSkills();
    setOperation('save');
    Keyboard.dismiss();
    try {
      await builder.flush();
      AppToast.success(profile ? 'Draft saved. Press Save resume to use it on your profile.' : 'Draft saved.');
    }
    catch (error) {
      AppToast.error(builderProblem(error, 'Your changes could not be saved. Check your connection and retry.'));
    }
    finally {
      setOperation(null);
    }
  };
  const explainRefill = () => AppAlert.alert('What Refill does', 'Replaces draft edits with your saved professional details. Your template and style stay the same.', [{ text: 'Got it' }]);
  const refill = async () => {
    setOperation('reset');
    try {
      await builder.refill();
      setCompleted([]);
    }
    catch {
      AppToast.error('Your resume could not be refilled. Please try again.');
    }
    finally {
      setOperation(null);
    }
  };
  const reset = () => AppAlert.alert('Refill your resume?', 'Your edits will be replaced with the details from your uploaded resume and your profile.', [
    { text: 'Keep edits', style: 'cancel' },
    { text: 'Refill resume', style: 'destructive', onPress: () => void refill() },
  ]);
  const keepDraft = () => api.keepResumeDraft()
    .then(() => builder.setOutOfDate(false))
    .catch(() => AppToast.error('We couldn’t keep your draft. Please try again.'));
  const rows = (key: keyof ResumeBuilderContent) => (content[key] || []) as Row[];
  const repeater = (key: keyof ResumeBuilderContent) => <BuilderRepeater section={key} primary={name !== 'More'} items={rows(key)} onChange={items => patch({ [key]: items })} />;
  if (builder.loading)
    return <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}><View style={styles.loading}><ActivityIndicator color="#5F4DB2" /><Text style={styles.body}>Preparing your resume…</Text></View></SafeAreaView>;
  if (!draft)
    return <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}><View style={styles.loading}><Pressable style={styles.primary} onPress={() => void builder.load()}><Text style={styles.primaryText}>Try again</Text></Pressable><Pressable style={styles.link} onPress={onBack}><Text style={styles.linkText}>Back</Text></Pressable></View></SafeAreaView>;
  if (builder.changedElsewhere)
    return <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}><View style={[styles.loading, { padding: 20 }]}>
      <Text accessibilityRole="header" style={styles.heading}>Your answers changed on another device</Text>
      <Text style={styles.body}>Open the newer ones to go on. What you typed here since then is not kept.</Text>
      <Pressable accessibilityRole="button" style={styles.primary} onPress={() => void builder.openNewer()}><Text style={styles.primaryText}>Open the newer one</Text></Pressable>
    </View></SafeAreaView>;
  const currentTemplate = builder.templates.find(item => item.key === draft.template_key);
  const templateName = currentTemplate?.name || 'Classic';
  const isLastStep = !selecting && step === last;
  const finishLabel = profile ? 'Save resume' : 'Use this resume and continue';
  const notices = <>
    {builder.conflicts.length>0 && <View style={styles.notice}>
      <Text style={styles.body}>Both versions changed in {builder.conflicts.join(', ')}. Which should be saved for these sections?</Text>
      {(['profile','draft'] as const).map(source=><Pressable key={source} style={styles.link} onPress={()=>setResolution(source)}><Text style={styles.linkText}>{resolution===source?'✓ ':''}Use {source}</Text></Pressable>)}
    </View>}
    {!selecting && <View style={styles.notice}>
      <Pressable onPress={()=>setVisibilityOpen(!visibilityOpen)}><Text style={styles.linkText}>What appears on your resume {visibilityOpen?'−':'+'}</Text></Pressable>
      {visibilityOpen && <>
        <Text style={styles.body}>Hide items from the PDF and scoring while keeping them on your profile. Saving updates shared details, including deletions.</Text>
        {(['hidden_sections','hidden_projects'] as const).map(field=>
          (field==='hidden_sections'?['summary','experience','education','skills','projects','certifications','languages','achievements','interests','other_sections']:Array.from(new Set((content.projects ?? []).map(p=>p.name).filter((name):name is string=>Boolean(name))))).map(key=>{
            const hidden=draft.style[field] ?? [];
            return <Pressable key={field+key} disabled={active} accessibilityRole="checkbox" accessibilityState={{checked:!hidden.includes(key)}} style={styles.link} onPress={()=>builder.update({...draft,style:{...draft.style,[field]:hidden.includes(key)?hidden.filter(k=>k!==key):[...hidden,key]}})}>
              <Text style={styles.linkText}>{hidden.includes(key)?'☐':'☑'} {field==='hidden_projects'?'Project · '+key:SHOWN[key] ?? key.replace('_',' ')}</Text>
            </Pressable>;
          }))}
      </>}
    </View>}
    {builder.outOfDate && <View style={styles.notice}>
      <Text style={styles.noticeTitle}>A newer resume was uploaded</Text>
      <Text style={styles.body}>This draft was not filled from it. Refill replaces your draft with the new resume; keep my draft leaves your edits as they are.</Text>
      <View style={styles.inline}>
        <Pressable accessibilityRole="button" disabled={active} onPress={() => void refill()} style={styles.link}><Text style={styles.linkText}>Refill</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={active} onPress={() => void keepDraft()} style={styles.link}><Text style={styles.linkText}>Keep my draft</Text></Pressable>
      </View>
    </View>}
  </>;
  const refillRow = <View style={[styles.inline, { gap: 4 }]}>
    <Pressable accessibilityRole="button" disabled={active} onPress={reset} style={styles.reset}><ArrowsClockwise size={18} color="#5F6B80" /><Text style={styles.muted}>Refill</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="What does Refill do?" onPress={explainRefill} style={styles.icon}><Info size={18} color="#5F6B80" /></Pressable>
  </View>;
  // Follows the editor: what pressing Save resume would apply.
  const compareWith = profile?.compareWith;
  const changesCard = compareWith === undefined ? null : <DraftChanges changes={compareWith && draftChanges(compareWith, { content, templateKey: draft.template_key, style: draft.style, photoAvailable: builder.photoAvailable }, builder.templates)} />;
  const stylePanel = builder.styleSupported ? <ResumeStylePanel template={currentTemplate} fonts={builder.fonts} accents={builder.accents} style={draft.style} photoAvailable={builder.photoAvailable} candidateName={content.full_name || undefined} onPhotoChanged={available => {
    builder.setPhotoAvailable(available);
    const latest = builder.getLatest();
    // Employers open this resume, so only the candidate switches a photo on.
    // A photo removed cannot be printed.
    if (latest?.style.show_photo && !available)
      builder.update({ ...latest, style: { ...latest.style, show_photo: false } });
  }} disabled={active} onChange={style => {
    if (!active)
      builder.update({ ...builder.getLatest()!, style });
  }} /> : null;
  return <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={active} onPress={back} style={styles.icon}><ArrowLeft size={22} color="#0A1931" /></Pressable>
        <View style={styles.headerTitleRow}><Text style={styles.headerTitle} numberOfLines={1}>Resume Builder</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={builder.status === 'saving' ? 'Saving resume' : builder.status === 'saved' ? 'Resume saved' : builder.status === 'error' ? 'Save failed. Tap to retry' : 'Resume save status'} disabled={builder.status !== 'error' || active} onPress={() => void builder.flush().catch((error) => AppToast.error(builderProblem(error, 'Your changes could not be saved. Check your connection and retry.')))} style={styles.saveStatus}>
            {builder.status === 'saving' ? <ActivityIndicator size="small" color="#5F4DB2" /> : builder.status === 'saved' ? <Check size={18} color="#1F6B45" weight="bold" /> : builder.status === 'error' ? <CloudWarning size={20} color="#993A22" /> : <Cloud size={19} color="#A8AFBC" />}
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Download resume PDF" accessibilityState={{ busy: operation === 'download' }} disabled={active} onPress={() => void output('download')} style={styles.icon}>{operation === 'download' ? <ActivityIndicator color="#5F4DB2" /> : <DownloadSimple size={21} color="#5F4DB2" />}</Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel and leave the resume builder" disabled={active} onPress={cancel} style={styles.icon}><X size={22} color="#0A1931" /></Pressable>
      </View>
      {preview && (
        <View style={{ flex: 1 }}>
          <ZoomableResumePages pages={preview.pages} mime={preview.mime} />
        </View>
      )}
      <View style={{ flex: 1, display: preview ? 'none' : 'flex' }}>
      {!!builder.recovery && <View style={styles.notice}><Text style={styles.body}>Unsaved edits from this device are available.</Text><View style={styles.inline}><Pressable onPress={builder.restore} style={styles.link}><Text style={styles.linkText}>Restore edits</Text></Pressable><Pressable onPress={builder.dismissRecovery} style={styles.link}><Text style={styles.muted}>Keep saved version</Text></Pressable></View></View>}
      {selecting ? <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.selectionContent} showsVerticalScrollIndicator={false}>
        <View style={styles.selectionIntro}>
          {notices}
          {changesCard}
          <Text accessibilityRole="header" style={styles.heading}>Choose your template</Text>
          {profile && compareWith !== undefined && (
            <Text style={styles.body}>
              {profile.fromUpload && 'Your resume will use the template you pick. '}
              Your new resume will be used for future applications. Previously submitted applications will remain unchanged.
            </Text>
          )}
          <Text style={styles.body}>A clear, professional layout for your story. You can change it later.</Text>
          {refillRow}
        </View>
        <View><TemplateSelector templates={builder.templates} value={draft.template_key} version={builder.templateVersion} renderPreview={api.previewResumeDraft} onChange={template_key => {
          if (!active)
            builder.update({ ...builder.getLatest()!, template_key });
        }} /></View>
        <View style={styles.selectionIntro}><Text style={styles.subheading}>{templateName}</Text><Text style={styles.body}>{currentTemplate?.description ?? ''}</Text><Text style={styles.muted}>You can change every detail in the next steps.</Text></View>
        {stylePanel}
      </ScrollView> : <>
        <View style={styles.progressHeader}><Text style={styles.progressText}>Step {step + 1} of {names.length}</Text><Pressable disabled={active} accessibilityRole="button" accessibilityLabel="Change resume template" onPress={() => setTemplateModal(true)} style={styles.templateButton}><Text style={styles.linkText}>{templateName} · Change template</Text></Pressable></View>
        <View><ScrollView ref={tabs} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>{names.map((label, index) => {
          const selected = step === index, done = completed.includes(index);
          return <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected, disabled: active || (!done && index > step) }} onLayout={event => { tabPositions.current[index] = event.nativeEvent.layout.x; }} disabled={active || (!done && index > step)} onPress={() => { setStep(index); Keyboard.dismiss(); }} style={[styles.tab, selected && styles.tabActive]}><View style={[styles.stepNumber, (selected || done) && styles.stepNumberActive]}>{done && !selected ? <Check size={12} color="#5F4DB2" weight="bold" /> : <Text style={[styles.stepNumberText, selected && styles.activeText]}>{index + 1}</Text>}</View><Text style={[styles.tabText, selected && styles.activeText]}>{label}</Text></Pressable>;
        })}</ScrollView></View>
        <View style={[{ flex: 1 }, active && { opacity: 0.7 }]} pointerEvents={active ? 'none' : 'auto'}>
          {draft.records && <BuilderEntries key={builder.round} content={content} records={draft.records} patch={patch} step={entryStep} wrong={openWrong} disabled={active}>
            <Text accessibilityRole="header" style={styles.heading}>{name}</Text>
            {notices}
          </BuilderEntries>}
          {!entryStep && <BuilderScroll key={step}>
            {!['Experience', 'Education', 'Projects'].includes(name) && <Text accessibilityRole="header" style={styles.heading}>{name}</Text>}
            {notices}
            {name === 'More' && changesCard}
            {name === 'Personal Information' && <>
              <BuilderField field={{
                key: 'full_name', label: 'Full name', required: true
              }} value={content.full_name} onChange={value => patch({ full_name: String(value) })} />
              <BuilderField field={{ key: 'headline', label: 'Professional headline' }} value={content.headline} onChange={value => patch({ headline: String(value) })} />
              <BuilderField field={{ key: 'location', label: 'City', kind: 'city' }} value={content.location} onChange={value => patch({ location: String(value) })} />
              <BuilderField field={{
                key: 'summary', label: 'Summary / Bio', kind: 'long'
              }} value={content.summary} onChange={value => patch({ summary: String(value) })} />
              <BuilderField field={contacts[0]} value={content.contacts?.email} onChange={email => patch({ contacts: { ...content.contacts, email: String(email) } })} />
              <PhoneNumberInput
                indianMobile
                label="Phone number"
                accessibilityLabel="Phone number"
                hint=""
                value={content.contacts?.phone ?? ''}
                onChange={phone => patch({ contacts: { ...content.contacts, phone } })}
              />
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: linksOpen }} style={styles.secondary} onPress={() => setLinksOpen(value => !value)}><Text style={styles.linkText}>{linksOpen ? 'Hide' : 'Show'} professional & social links</Text></Pressable>
              {linksOpen && <>{contacts.slice(2).map(field => <BuilderField key={field.key} field={field} value={content.contacts?.[field.key as keyof NonNullable<ResumeBuilderContent['contacts']>]} onChange={value => patch({ contacts: { ...content.contacts, [field.key]: value } })} />)}<BuilderRepeater section="contact_links" items={(content.contacts?.others || []) as unknown as Row[]} onChange={items => patch({
                contacts: {
                  ...content.contacts, others: items as unknown as {
                    label: string;
                    url: string;
                  }[]
                }
              })} /></>}
              {onUploadCv && <Pressable accessibilityRole="button" disabled={active} onPress={() => void flushAndLeave(onUploadCv)} style={styles.upload}><UploadSimple size={18} color="#5F4DB2" /><View style={{ flex: 1, gap: 3 }}><Text style={styles.linkText}>Import from your CV instead</Text><Text style={styles.muted}>Upload a PDF or DOCX using the existing CV flow.</Text></View><ArrowRight size={18} color="#5F4DB2" /></Pressable>}
            </>}
            {name === 'Experience' && repeater('experience')}
            {name === 'Education' && repeater('education')}
            {name === 'Skills' && <><Text style={styles.body}>Add skills that reflect your experience. Separate several skills with commas.</Text>
              <BuilderField field={{ key: 'new_skill', label: 'Add skills', several: true }} value={skill} onChange={value => setSkill(String(value))} />
              <SkillSuggestions typed={skill.split(',').pop() ?? ''} exclude={[...(content.skills || []), ...skill.split(',').slice(0, -1)]} onPick={name => addSkills([...skill.split(',').slice(0, -1), name].join(','))} />
              <Pressable accessibilityRole="button" onPress={() => addSkills()} style={styles.secondary}><Plus size={17} color="#5F4DB2" /><Text style={styles.linkText}>Add skills</Text></Pressable>
              <View style={styles.skillList}>{(content.skills || []).map((value, index) => <View key={`${value}-${index}`} style={styles.skill}><Text style={styles.skillText}>{value}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Remove skill ${value}`} hitSlop={8} onPress={() => patch({ skills: (content.skills || []).filter((_, i) => i !== index) })}><X size={15} color="#5F4DB2" /></Pressable></View>)}</View>
            </>}
            {name === 'Projects' && repeater('projects')}
            {name === 'More' && <>{repeater('certifications')}{repeater('languages')}
              <BuilderField field={{
                key: 'achievements', label: 'Achievements (one per line)', kind: 'lines'
              }} value={content.achievements} onChange={value => patch({ achievements: value as string[] })} />
              <BuilderField field={{
                key: 'interests', label: 'Interests (comma separated)', kind: 'list'
              }} value={content.interests} onChange={value => patch({ interests: value as string[] })} />
              {repeater('other_sections')}
              {refillRow}
            </>}
          </BuilderScroll>}</View></>}
      </View>
      <View style={styles.footer}>{!selecting && step > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous step" disabled={active} style={styles.previous} onPress={back}><ArrowLeft size={20} color="#5F4DB2" /></Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel="Preview resume" accessibilityState={{ busy: operation === 'preview', disabled: active || !builder.previewChanged }}
          disabled={active || !builder.previewChanged} onPress={() => void output('preview')}
          style={[styles.icon, !builder.previewChanged && styles.disabled]}>{operation === 'preview' ? <ActivityIndicator color="#5F4DB2" /> : <Eye size={22} color="#5F4DB2" />}</Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Save draft" accessibilityState={{ busy: operation === 'save' }} disabled={active} style={styles.saveDraft} onPress={() => void saveDraft()}>{operation === 'save' ? <ActivityIndicator color="#5F4DB2" /> : <Text style={styles.linkText}>Save</Text>}</Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: active }} disabled={active} onPress={() => preview ? setPreview(null) : isLastStep ? void output('submit') : void next()} style={[styles.primary, (active) && styles.disabled]}>
          {operation === 'next' || operation === 'submit' || operation === 'leave' ? <ActivityIndicator color="#fff" /> : <><Text style={styles.primaryText}>{preview ? 'Edit resume' : selecting ? 'Continue with ' + templateName : isLastStep ? finishLabel : 'Next Step'}</Text>{!preview && !isLastStep && <ArrowRight size={20} color="#fff" />}</>}</Pressable></View>
    </KeyboardAvoidingView>
    <Modal visible={templateModal} animationType="slide" onRequestClose={() => setTemplateModal(false)}><SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}><View style={styles.modalHeader}><Text style={styles.headerTitle}>Change template</Text><Pressable accessibilityRole="button" accessibilityLabel="Close template selector" onPress={() => setTemplateModal(false)} style={styles.icon}><X size={23} color="#0A1931" /></Pressable></View><ScrollView contentContainerStyle={styles.selectionContent}><View style={styles.selectionIntro}><Text style={styles.body}>Your details stay the same when you switch layouts.</Text></View><View><TemplateSelector templates={builder.templates} value={draft.template_key} version={builder.templateVersion} renderPreview={api.previewResumeDraft} onChange={template_key => {
      if (!active)
        builder.update({ ...builder.getLatest()!, template_key });
    }} /></View>{stylePanel}</ScrollView><View style={styles.footer}><Pressable accessibilityRole="button" style={styles.primary} onPress={() => setTemplateModal(false)}><Text style={styles.primaryText}>Keep {templateName}</Text></Pressable></View></SafeAreaView></Modal>

  </SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFCF7' }, loading: {
    flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16
  }, header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#F0EBDF', backgroundColor: '#fff'
  }, icon: {
    width: 42, height: 44, alignItems: 'center', justifyContent: 'center'
  }, headerTitleRow: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6
  }, headerTitle: {
    fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 25, color: '#0A1931', flexShrink: 1
  }, saveStatus: {
    width: 24, height: 32, alignItems: 'center', justifyContent: 'center'
  }, heading: {
    fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: '#0A1931'
  }, subheading: {
    fontFamily: 'GeneralSans-Semibold', fontSize: 18, color: '#0A1931'
  }, body: {
    fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: '#3A4761'
  }, muted: {
    fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#5F6B80'
  }, selectionContent: {
    gap: 22, paddingTop: 24, paddingBottom: 24
  }, selectionIntro: { paddingHorizontal: 20, gap: 9 }, progressHeader: {
    paddingHorizontal: 20, paddingTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10
  }, progressText: {
    fontFamily: 'GeneralSans-Medium', fontSize: 12, color: '#5F6B80'
  }, templateButton: { minHeight: 36, justifyContent: 'center' }, tabs: {
    paddingHorizontal: 20, paddingVertical: 12, gap: 8
  }, tab: {
    flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, minHeight: 40, borderRadius: 22, borderWidth: 1, borderColor: '#E7E0D4', backgroundColor: '#fff'
  }, tabActive: { backgroundColor: '#F1EAF7', borderColor: '#C9BEEB' }, tabText: {
    fontFamily: 'GeneralSans-Medium', fontSize: 13, color: '#788194'
  }, activeText: { color: '#5F4DB2' }, stepNumber: {
    width: 21, height: 21, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F2F3F5'
  }, stepNumberActive: { backgroundColor: '#E9E1F5' }, stepNumberText: {
    fontFamily: 'GeneralSans-Medium', fontSize: 11, color: '#788194'
  }, notice: {
    padding: 14, gap: 8, backgroundColor: '#F8F5FF'
  }, noticeTitle: {
    fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: '#0A1931'
  }, saveDraft: {
    minWidth: 64, height: 50, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#CFC4EE', borderRadius: 25, backgroundColor: '#fff'
  }, link: { paddingVertical: 8 }, linkText: {
    fontFamily: 'GeneralSans-Medium', fontSize: 14, color: '#5F4DB2'
  }, inline: {
    flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap'
  }, secondary: {
    minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: '#DDD6C7', backgroundColor: '#fff'
  }, upload: {
    flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#E7E0D4', borderRadius: 14, padding: 16, marginTop: 4
  }, footer: {
    flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, gap: 8, borderTopWidth: 1, borderTopColor: '#F0EBDF', backgroundColor: '#fff'
  }, primary: {
    flex: 1, minHeight: 50, paddingHorizontal: 10, paddingVertical: 12, borderRadius: 25, backgroundColor: '#5F4DB2', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10
  }, primaryText: {
    fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: '#fff', textAlign: 'center', flexShrink: 1
  }, previous: {
    width: 50, height: 50, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#DDD6C7', borderRadius: 25
  }, disabled: { opacity: 0.65 }, skillList: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8
  }, skill: {
    maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: '#F1EAF7'
  }, skillText: {
    fontFamily: 'GeneralSans-Medium', fontSize: 14, color: '#5F4DB2', flexShrink: 1
  }, reset: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44
  }, modalHeader: {
    paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#F0EBDF'
  }, previewContent: {
    padding: 16, gap: 24, backgroundColor: '#F1EFF4'
  }
});
