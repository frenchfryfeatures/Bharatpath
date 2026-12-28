import { ResumeNameNotice } from '@/components/resume-details/ResumeNameNotice';
import { IndianCityDropdown } from '@/components/inputs/IndianCityDropdown';
import { profileValueText } from "@/services/profile/profileDisplay";
import { nameProblem } from '@/utils/fullName';
import { formatSalaryInput } from '@/utils/salaryInput';
import { EducationField, useEducationAutoNA } from "@/components/inputs/EducationField";
import { isEducationKey, educationErrors } from "@/services/api/educationState";
import { TaxonomyField } from "@/components/inputs/TaxonomyField";
import { isTaxonomyKey, taxonomyErrors } from "@/services/api/taxonomyState";
import React, { useEffect, useRef, useState } from 'react';
import {
    View,
    Text,
    TextInput,
    ScrollView,
    Pressable,
    ActivityIndicator,
    StyleSheet,
    KeyboardAvoidingView,
    Keyboard,
    Platform, type LayoutChangeEvent
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, EnvelopeSimple, PencilSimple } from 'phosphor-react-native';
import { PhoneNumberInput } from '@/components/inputs/PhoneNumberInput';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { MonthYearPicker, YearDropdownPicker } from '@/components/inputs/MonthYearPicker';
import {
    formatSalaryDisplay, parseConversationAnswer
} from '@/screens/onboarding/conversationValidation';
import { router } from 'expo-router';
import { useAuthContext } from '@/context/AuthContext';
import { updateCandidateName } from '@/services/api/auth';
import { ApiError } from '@/services/api/client';
import {
    getCareerFields,
    describeFact,
    getCareerProfile, prefillCareerProfile, saveCareerProfile,
    careerDetailsForSave,
    missingRequiredCareerFields,
    fieldRequired as baseFieldRequired,
    askedInProfileOnly,
    fieldVisible,
    type CareerField,
    type CareerDetails,
    type CareerProfile
} from '@/services/api/career';
import { logger } from '@/utils/logger';

const groups = [
  { key: 'basic', title: 'Basic details' },
  { key: 'employment', title: 'Employment details' },
  { key: 'education', title: 'Education details' },
  { key: 'preferences', title: 'Headline and preferences' },
];
const NOT_LOADED = 'Your profile details could not be loaded. Check your connection and try again.';
const isSalary = (key: string) => key === 'annual_salary' || key === 'preferred_salary';

export function CareerDetailsScreen({
  versionId,
  onBack,
  onDone,
  field: openAt,
}: {
  versionId?: string;
  onBack: () => void;
  onDone: (profile: CareerProfile) => void | Promise<void>;
  /** Opens in editing at this answer: "Finish profile" on Home. */
  field?: string;
}) {
  const { candidateFullName, session, rememberCandidate } = useAuthContext();
  const [fullName, setFullName] = useState(candidateFullName ?? '');
  useEffect(() => {
    if (candidateFullName) setFullName((current) => current || candidateFullName);
  }, [candidateFullName]);
  const [fields, setFields] = useState<CareerField[]>([]);
  const educationYearSpan = fields.find((field) => field.key === "passing_year")?.rules?.education_max_years ?? 7;
  const [profile, setProfile] = useState<CareerProfile | null>(null);
  const [activeVersionId, setActiveVersionId] = useState<string | null>(
    versionId ?? null,
  );
  const [draft, setDraft] = useState<CareerDetails>({});
  const hideEducationSpecialization = useEducationAutoNA(draft, setDraft);
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lists, setLists] = useState<Record<string, string>>({});
  // A salary can be typed in words, "7.5 LPA" (2026-12-24), and the amount is shown
  // once its box is left: half of an amount is a different amount.
  const [typingSalary, setTypingSalary] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const fieldOffsets = useRef<Record<string, number>>({});
  const fieldViews = useRef<Record<string, View | null>>({});
  const scrollOffset = useRef(0);
  const inputRefs = useRef<Record<string, TextInput | null>>({});
  const phoneRef = useRef<TextInput>(null);
  const openedAt = useRef(false);
  const [invalidTarget, setInvalidTarget] = useState<{ key: string } | null>(null);
  useEffect(() => {
    if (!invalidTarget) return;
    const frame = requestAnimationFrame(() => {
      if (invalidTarget.key === 'phone') phoneRef.current?.focus();
      else inputRefs.current[invalidTarget.key]?.focus();
      scrollToField(invalidTarget.key);
    });
    return () => cancelAnimationFrame(frame);
  }, [invalidTarget, step, editing]);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const [serverRequiresSkills, setServerRequiresSkills] = useState(false);

  const activeFieldKey = useRef<string | null>(null);

  useEffect(() => {
    fieldOffsets.current = {};
  }, [step, editing]);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        const height = e.endCoordinates?.height || 280;
        setKeyboardHeight(height);
        if (activeFieldKey.current) {
          scrollToField(activeFieldKey.current);
        }
      },
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardHeight(0);
        activeFieldKey.current = null;
      },
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const onFieldLayout = (key: string, event: LayoutChangeEvent) => {
    fieldOffsets.current[key] = event.nativeEvent.layout.y;
  };

  const scrollToField = (key: string) => {
    activeFieldKey.current = key;
    const performScroll = () => {
      const target = fieldViews.current[key];
      if (target && scrollRef.current) {
        target.measureInWindow((_x, fieldY, _width, height) => {
          if (!height) return;
          scrollRef.current?.getNativeScrollRef()?.measureInWindow((_scrollX, viewportY) => {
            scrollRef.current?.scrollTo({
              y: Math.max(0, scrollOffset.current + fieldY - viewportY - 70), animated: true,
            });
          });
        });
        return;
      }
      const y = fieldOffsets.current[key];
      if (y !== undefined && scrollRef.current) {
        scrollRef.current.scrollTo({ y: Math.max(0, y - 70), animated: true });
      }
    };
    performScroll();
    setTimeout(performScroll, 80);
    setTimeout(performScroll, 200);
    setTimeout(performScroll, 350);
  };

  const prefillRequest = useRef<{
    id: string;
    promise: Promise<CareerProfile>;
  } | null>(null);

  const goBack = () => {
    
    if (editing && step > 0) {
      setStep(step - 1);
    } else if (!editing) {
      onBack();
    } else {
      setEditing(false);
    }
  };

  const fieldRequired = (field: CareerField, details: CareerDetails) =>
    baseFieldRequired(field, details) ||
    (serverRequiresSkills && field.key === 'key_skills');

  const manualFieldsForStep = (
    stepIndex: number,
    details: CareerDetails,
  ): CareerField[] =>
    fields.filter(
      (field) =>
        (field.section === groups[stepIndex]?.key) &&
        (fieldVisible(field, details) || field.key === "key_skills" || askedInProfileOnly(field)) && !(field.key === "specialization" && hideEducationSpecialization),
    );

  const careerLabel = (key: string, label: string) => {
    const previous = draft.work_status === 'EXPERIENCED' && draft.currently_employed === 'NO';
    if (previous && key === 'industry') return 'Previous Industry';
    if (previous && key === 'department') return 'Previous Department';
    if (previous && key === 'role_category') return 'Previous Role Category';
    if (previous && key === 'job_role') return 'Previous Job Role';
    if (key === 'notice_period') return 'Notice Period';
    if (key === 'company_name') return previous ? 'Previous Company' : 'Current Company';
    if (key === 'job_title') return previous ? 'Previous Job Title' : 'Current Job Title';
    if (key === 'annual_salary') return previous ? 'Previous Annual Salary' : 'Annual Salary';
    if (previous && key === 'employment_start') return 'Previous employment starting month';
    if (previous && key === 'employment_end') return 'Previous employment ending month';
    return label;
  };


  const focusMissingFields = (missing: string[]): boolean => {
    if (!missing.length) return false;
    if (missing.includes('key_skills')) setServerRequiresSkills(true);

    const first = missing.find(
      (key) =>
        key === 'full_name' ||
        fields.some((field) => field.key === key &&
          (fieldVisible(field, draft) || key === 'key_skills')),
    );
    if (!first) return false;

    const sectionKey =
      first === 'full_name'
        ? 'basic'
        : fields.find((f) => f.key === first)?.section;
    const sectionStep = groups.findIndex((g) => g.key === sectionKey);

    setErrors(
      Object.fromEntries(
        missing.map((key) => [key, 'This field is required.']),
      ),
    );
    const fieldObj = fields.find((f) => f.key === first);
    const fieldName =
      fieldObj?.label ||
      (first === 'full_name' ? 'Full name' : first.replace(/_/g, ' '));
    setError(`Please complete the required field: ${fieldName}.`);

    if (sectionStep >= 0 && sectionStep !== step) {
      setStep(sectionStep);
    }
    setInvalidTarget({ key: first === 'full_name' ? 'fullName' : first });

    return true;
  };

  const handleIncompleteError = (err: unknown): boolean => {
    if (!(err instanceof ApiError)) return false;
    const params = err.problem?.params || (err as any).params;
    return focusMissingFields(Array.isArray(params?.fields) ? params.fields : []);
  };

  useEffect(() => {
    let alive = true;
    setBusy(true);
    setError('');
    logger.step('CareerDetailsScreen', 'Loading career fields & profile', { versionId });
    Promise.all([getCareerFields(), getCareerProfile()])
      .then(async ([specs, saved]) => {
        const shouldPrefill =
          !!versionId &&
          !saved.resume_version_id;
        if (shouldPrefill) {
          logger.step('CareerDetailsScreen', `Prefilling career profile from resume version: ${versionId}`);
          try {
            // React development remounts effects. Reuse the mutation so a
            // single resume is never prefetched twice concurrently.
            if (prefillRequest.current?.id !== versionId)
              prefillRequest.current = {
                id: versionId,
                promise: prefillCareerProfile(versionId),
              };
            saved = await prefillRequest.current.promise;
          } catch (prefillErr) {
            logger.error('CareerDetailsScreen', `Resume prefill failed for version ${versionId}`, prefillErr);
            if (alive)
              setError(
                'Resume prefill could not finish. Please enter or correct your details below.',
              );
          }
        }
        if (alive) {
          setFields(specs);
          setProfile(saved);
          setDraft(saved.details);
          setActiveVersionId(versionId ?? saved.resume_version_id);
          const section = openAt === 'full_name' ? 'basic' : specs.find((spec) => spec.key === openAt)?.section;
          const place = groups.findIndex((group) => group.key === section);
          if (openAt && place >= 0 && !openedAt.current) {
            openedAt.current = true;
            setStep(place);
            setEditing(true);
            setInvalidTarget({ key: openAt === 'full_name' ? 'fullName' : openAt });
          }
        }
      })
      .catch((loadErr) => {
        logger.error('CareerDetailsScreen', 'Failed to load career fields or profile', loadErr);
        if (alive) setError(NOT_LOADED);
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [versionId, loadAttempt, openAt]);

  const update = (key: string, value: CareerDetails[string]) => {
    setDraft((current) => {
      const next = { ...current, [key]: value };
      if (key === "employment_start" && (!value || (next.employment_end && String(next.employment_end) <= String(value)))) next.employment_end = "";
      if (key === 'work_status' && value === 'FRESHER')
        Object.assign(next, {
          experience_years: 0,
          experience_months: 0,
          currently_employed: 'NO',
          company_name: '',
          job_title: '',
          employment_start: '',
          employment_end: '',
          annual_salary: null,
          notice_period: 'IMMEDIATE',
          job_role: '',
        });
      if (key === 'currently_employed' && value === 'YES') {
        next.employment_end = '';
        if (next.work_status !== 'EXPERIENCED') next.work_status = 'EXPERIENCED';
      }
      if (key === 'currently_employed' && value === 'NO') next.notice_period = 'IMMEDIATE';
      return next;
    });
    setErrors((current) => ({ ...current, [key]: '' }));
  };

  const save = async (finishNow: boolean = false) => {
    if (!profile) return;
    const nextErrors: Record<string, string> = {...taxonomyErrors(draft), ...educationErrors(draft)};
    const stepFields = manualFieldsForStep(step, draft);
    const details = { ...draft };
    for (const field of stepFields) {
      const typed = isSalary(field.key) ? lists[field.key] : undefined;
      const salary = typed === undefined ? undefined : parseConversationAnswer(field, typed, false, draft);
      if (salary) details[field.key] = salary.value ?? null;
      const value = details[field.key];
      if (
        fieldRequired(field, draft) &&
        ((field.key === 'annual_salary' ? value == null || value === '' : !value) ||
          (Array.isArray(value) && !value.length))
      )
        nextErrors[field.key] = 'This field is required.';
      // Words are checked for length only: an old answer the server still
      // takes must not stop an edit beside it.
      const long = Array.isArray(value)
        ? value.length > 100 || value.some((item) => item.length > 80)
        : field.type === 'text' && String(value ?? '').length > 300;
      const counted = field.key === 'team_size_managed' && value != null && value !== '';
      const problem = long || counted
        ? parseConversationAnswer(field, Array.isArray(value) ? value.join(', ') : String(value), false, draft).error
        : salary?.error;
      if (problem) nextErrors[field.key] = problem;
    }
    let phoneVal =
      typeof draft.phone === 'string'
        ? draft.phone.trim().replace(/[\s-]/g, '')
        : '';
    if (!phoneVal.startsWith('+') && /^\d{10}$/.test(phoneVal)) {
      phoneVal = `+91${phoneVal}`;
      setDraft((prev) => ({ ...prev, phone: phoneVal }));
    }
    if (
      (groups[step].key === 'basic') &&
      phoneVal &&
      !/^\+[1-9]\d{7,14}$/.test(phoneVal)
    )
      nextErrors.phone = 'Use international format, for example +919876543210.';
    const wrongName = groups[step].key === 'basic' ? nameProblem(fullName) : null;
    if (wrongName) nextErrors.full_name = wrongName;
    if (
      groups[step].key === 'employment' &&
      draft.work_status === 'EXPERIENCED' &&
      !Number(draft.experience_years) &&
      !Number(draft.experience_months)
    )
      nextErrors.experience_years =
        'Enter at least one month of experience, or choose fresher.';
    if (
      groups[step].key === 'education' &&
      draft.starting_year &&
      draft.passing_year &&
      Number(draft.passing_year) < Number(draft.starting_year)
    ) {
      nextErrors.passing_year =
        'Passing year cannot be earlier than starting year.';
    }
    if (
      groups[step].key === 'employment' &&
      draft.currently_employed === 'NO' &&
      draft.employment_start &&
      draft.employment_end &&
      String(draft.employment_end) <= String(draft.employment_start)
    ) {
      nextErrors.employment_end =
        'The ending month must be after the starting month.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      const first = (nextErrors.full_name ? 'full_name' : manualFieldsForStep(step, draft).find((field) => nextErrors[field.key])?.key) ?? Object.keys(nextErrors)[0];
      setInvalidTarget({ key: first === 'full_name' ? 'fullName' : first });
      logger.warn('CareerDetailsScreen', `Validation failed on section "${groups[step].key}"`, nextErrors);
      return;
    }
    const isLastStep = step === groups.length - 1;
    if (isLastStep) {
      const missing = missingRequiredCareerFields(
        careerDetailsForSave({ ...details, ...(phoneVal ? { phone: phoneVal } : {}) }),
      );
      if (!fullName.trim()) missing.push('full_name');
      if (focusMissingFields(missing)) {
        logger.warn('CareerDetailsScreen', 'Missing required fields across earlier steps before final save', missing);
        return;
      }
    }
    logger.step('CareerDetailsScreen', `Saving section "${groups[step].key}" (step ${step + 1}/${groups.length})`, {
      finishNow,
      activeVersionId,
      undefined,
    });
    // The next section saves these again.
    setDraft((current) => ({ ...current, annual_salary: details.annual_salary, preferred_salary: details.preferred_salary }));
    setBusy(true);
    setError('');
    try {
      if (fullName.trim()) {
        try {
          const identity = await updateCandidateName(fullName.trim());
          if (session) rememberCandidate(session, identity, fullName.trim());
        } catch (nameErr) {
          console.warn('[Profile Save] Could not update candidate name:', nameErr);
        }
      }
      const isLastStep = step === groups.length - 1;
      const shouldFinish = finishNow || isLastStep;
      const saved = await saveCareerProfile(
        careerDetailsForSave(details),
        activeVersionId,
        isLastStep,
        undefined,
        profile.details_revision,
      );
      setProfile(saved);
      setActiveVersionId(saved.resume_version_id);
      if (shouldFinish) {
        
          setEditing(false);
          setStep(0);
        await onDone(saved);
      } else {
        setStep(step + 1);
        
        scrollRef.current?.scrollTo({ y: 0, animated: true });
      }
    } catch (failure) {
      logger.error('CareerDetailsScreen', `Save failed on section "${groups[step].key}"`, failure);
      if (handleIncompleteError(failure)) return;
      setError(
        failure instanceof Error
          ? failure.message
          : 'Check your details and try again.',
      );
    } finally {
      setBusy(false);
    }
  };


  const loading = (fields.length === 0 && busy);
  // Never an empty form: saving it would replace the details that did not load.
  if (loading || !profile || !fields.length) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            disabled={loading}
            onPress={goBack}
            style={[styles.headerBackBtn, loading && styles.backDisabled]}
          >
            <ArrowLeft size={18} color={loading ? '#9AA1AE' : '#0A1931'} weight="bold" />
          </Pressable>
          <Text style={[styles.title, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityRole="header">
            Profile details
          </Text>
          <View style={styles.headerRightPlaceholder} />
        </View>
        <View style={styles.centerLoading}>
          {loading ? <>
            <ActivityIndicator size="large" color="#5F4DB2" />
            <Text style={styles.centerLoadingText}>Loading profile details…</Text>
          </> : <>
            <Text accessibilityRole="alert" style={[styles.error, { textAlign: 'center' }]}>{NOT_LOADED}</Text>
            <Pressable accessibilityRole="button" onPress={() => setLoadAttempt((value) => value + 1)} style={styles.primary}>
              <Text style={styles.primaryText}>Try again</Text>
            </Pressable>
          </>}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            disabled={busy}
            onPress={goBack}
            style={[styles.headerBackBtn, busy && styles.backDisabled]}
          >
            <ArrowLeft size={18} color={busy ? '#9AA1AE' : '#0A1931'} weight="bold" />
          </Pressable>
        <Text style={[styles.title, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityRole="header" accessibilityLabel="Profile details">
          Profile details
        </Text>
        {editing ? (
          <Pressable
            disabled={busy}
            onPress={() => void save(true)}
            style={[styles.headerSaveButton, busy && styles.primaryDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Save profile"
          >
            {busy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.headerSaveText}>Save</Text>
            )}
          </Pressable>
        ) : (
          <View style={styles.headerRightPlaceholder} />
        )}
      </View>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
      >
        <ScrollView
          ref={scrollRef}
          onScroll={(event) => { scrollOffset.current = event.nativeEvent.contentOffset.y; }}
          scrollEventThrottle={16}
          key={`${editing}-${step}`}
          pointerEvents={busy ? 'none' : 'auto'}
          contentContainerStyle={[
            styles.content,
            // SafeAreaView and KeyboardAvoidingView already provide system clearance.
            { paddingBottom: keyboardHeight > 0 ? 20 : 12 },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
        <ResumeNameNotice message={profile?.resume_name_notice} />
        {!!error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        {!editing && profile && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{fullName}</Text>
            <Text style={styles.help}>{session?.email}</Text>
            {profile.external_resume_unchanged && <Text style={styles.help}>Your uploaded file stays as it was. You can keep it, replace it or use the builder to generate a new PDF.</Text>}
            {Object.entries(profile.professional ?? {}).filter(([key,value])=>!["full_name","location","headline","skills","contacts"].includes(key) && (Array.isArray(value)?value.length:value)).map(([key,value])=>
              <View key={key}><Text style={[styles.label,{textTransform:'capitalize'}]}>{key.replace('_',' ')}</Text>
                <Text style={styles.help}>{describeFact(value)}</Text></View>)}
            {!profile.professional?.languages?.length && <>
              <Text style={styles.help}>Your languages are kept on your resume.</Text>
              <Pressable accessibilityRole="button" onPress={()=>router.push('/resume-details')}><Text style={styles.label}>See or add languages</Text></Pressable>
            </>}
            {profile.professional && <Pressable accessibilityRole="button" onPress={()=>router.push('/resume-details')}><Text style={styles.label}>Open resume to edit shared details</Text></Pressable>}
          </View>
        )}
        {editing ? (
          <>
            
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.sectionTabs}
              >
                {groups.map((g, idx) => (
                  <Pressable
                    key={g.key}
                    disabled={busy}
                    onPress={() => {
                      setStep(idx);
                      
                      scrollRef.current?.scrollTo({ y: 0, animated: true });
                    }}
                    style={[
                      styles.sectionTab,
                      step === idx && styles.sectionTabActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.sectionTabText,
                        step === idx && styles.sectionTabActiveText,
                      ]}
                    >
                      {g.title}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

            <>
                <View style={{gap: 8}}>
                <Text
                  style={
                    styles.sectionTitle
                  }
                >
                  {groups[step].title}
                </Text>
                <Text style={styles.help}>
                  Required fields are marked *.
                </Text>
                </View>
                {step === 0 && (
                  <>
                    
                    <View
                      style={styles.field}
                      ref={(view) => { fieldViews.current.fullName = view; }}
                      collapsable={false}
                      onLayout={(e) => onFieldLayout('fullName', e)}
                    >
                      <Text style={styles.label}>Full name *</Text>
                      <TextInput
                        style={styles.input}
                        ref={(input) => { inputRefs.current.fullName = input; }}
                        accessibilityLabel="Full name"
                        value={fullName}
                        onChangeText={setFullName}
                        onFocus={() => scrollToField('fullName')}
                        autoComplete="name"
                      />
                      {!!errors.full_name && (
                        <Text style={styles.error}>{errors.full_name}</Text>
                      )}
                    </View>
                    <View style={styles.field}>
                      <Text style={styles.label}>Email ID</Text>
                      <View style={styles.disabledInputWrapper} accessibilityLabel="Verified email address" accessibilityState={{disabled: true}}>
                        <EnvelopeSimple size={18} color="#9AA1AE" />
                        <Text style={styles.disabledInputText} numberOfLines={1}>
                          {session?.email || ''}
                        </Text>
                      </View>
                      <Text style={styles.help}>Your verified account email.</Text>
                    </View>
                  </>
                )}
                {manualFieldsForStep(step, draft)
                  .map((field) => {
                    if (field.key === 'experience_months') return null;
                    if (field.key === 'experience_years') return <View key={field.key} style={{flexDirection: 'row', gap: 12}}>
                      {(['experience_years', 'experience_months'] as const).map((key) => <View key={key} style={[styles.field, {flex: 1}]} ref={(view) => {fieldViews.current[key] = view;}} collapsable={false} onLayout={(event) => onFieldLayout(key, event)}>
                        <Text style={styles.label}>{key === 'experience_years' ? 'Experience — years' : 'Months'}</Text>
                        <DropdownSelect value={String(draft[key] ?? 0)} modalTitle={key === 'experience_years' ? 'Years of experience' : 'Additional months'} invalid={!!errors[key]} onChange={(value) => update(key, Number(value))}
                          options={Array.from({length: key === 'experience_years' ? 51 : 12}, (_, value) => ({value: String(value), label: key === 'experience_years' && value === 50 ? '50+ years' : `${value} ${key === 'experience_years' ? (value === 1 ? 'year' : 'years') : (value === 1 ? 'month' : 'months')}`}))} />
                        {!!errors[key] && <Text style={styles.error}>{errors[key]}</Text>}
                      </View>)}
                    </View>;
                    const value = draft[field.key];
                    const currency = draft[`${field.key}_currency`];
                    const salary = isSalary(field.key) && typingSalary !== field.key
                      ? parseConversationAnswer(field, lists[field.key] ?? String(value ?? ''), false, draft)
                      : undefined;
                    const problem = errors[field.key] || salary?.error;
                    return (
                      <View
                        key={field.key}
                        style={styles.field}
                        ref={(view) => { fieldViews.current[field.key] = view; }}
                        collapsable={false}
                        onLayout={(e) => onFieldLayout(field.key, e)}
                      >
                        <Text style={styles.label}>
                          {careerLabel(field.key, field.label)}
                          {fieldRequired(field, draft) ? ' *' : ''}
                        </Text>
                        {field.key === 'notice_period' && draft.currently_employed === 'NO' ? (
                          <DropdownSelect disabled value="IMMEDIATE" modalTitle="Notice Period" options={[{value: 'IMMEDIATE', label: 'Immediate'}]} onChange={() => {}} />
                        ) : isEducationKey(field.key) ? (
                          <EducationField fieldKey={field.key} label={field.label} details={draft} invalid={!!errors[field.key]} onChange={(next) => {setDraft(next); setErrors((current) => ({...current, [field.key]: ''}));}} />
                        ) : isTaxonomyKey(field.key) ? (
                          <TaxonomyField fieldKey={field.key} label={careerLabel(field.key, field.label)} details={draft} invalid={!!errors[field.key]}
                            onChange={(next) => {setDraft(next); setErrors((current) => ({...current, [field.key]: ''}));}} />
                        ) : field.type === 'select' ? (
                          <View style={styles.options}>
                            {field.options.map((option) => (
                              <Pressable
                                key={option.value}
                                accessibilityRole="radio"
                                accessibilityState={{
                                  checked: value === option.value,
                                }}
                                onPress={() =>
                                  update(
                                    field.key,
                                    value === option.value ? '' : option.value,
                                  )
                                }
                                style={[
                                  styles.option,
                                  value === option.value && styles.selected,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.optionText,
                                    value === option.value &&
                                      styles.selectedText,
                                  ]}
                                >
                                  {option.label}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        ) : field.key === 'phone' ? (
                          <PhoneNumberInput
                            inputRef={phoneRef}
                            value={String(value ?? '')}
                            onChange={(next) => update(field.key, next)}
                            onFocus={() => scrollToField(field.key)}
                            error={errors[field.key]}
                            hint="Select your country code, then enter your mobile number."
                          />
                        ) : field.type === 'month' ? (
                          <MonthYearPicker
                            dateKind={field.key === 'employment_end' ? 'ending' : 'starting'}
                            after={field.key === 'employment_end' ? String(draft.employment_start || '') : undefined}
                            value={String(value ?? '')}
                            invalid={!!errors[field.key]}
                            disabled={busy || (field.key === 'employment_end' && !draft.employment_start)}
                            onOpen={() => scrollToField(field.key)}
                            onChange={(next) => update(field.key, next)}
                          />
                        ) : field.key === 'starting_year' ? (
                          <YearDropdownPicker
                            value={value as number | null}
                            minYear={1950}
                            invalid={!!errors[field.key]}
                            disabled={busy}
                            onOpen={() => scrollToField(field.key)}
                            onChange={(yr) => update(field.key, yr)}
                          />
                        ) : field.key === 'passing_year' ? (
                          <YearDropdownPicker
                            value={value as number | null}
                            minYear={
                              draft.starting_year
                                ? Number(draft.starting_year)
                                : 1950
                            }
                            maxYear={
                              draft.starting_year
                                ? Math.min(
                                    new Date().getFullYear() + 7,
                                    Number(draft.starting_year) + educationYearSpan,
                                  )
                                : new Date().getFullYear() + 7
                            }
                            modalTitle="Select passing year"
                            invalid={!!errors[field.key]}
                            disabled={busy}
                            onOpen={() => scrollToField(field.key)}
                            onChange={(yr) => update(field.key, yr)}
                          />
                        ) : field.key === 'current_city' ? (
                          <IndianCityDropdown
                            multiple={false}
                            value={String(value ?? '')}
                            onChange={(city) => update(field.key, city)}
                            placeholder="Select your city"
                            modalTitle="Current city"
                            invalid={!!errors[field.key]}
                            disabled={busy}
                          />
                        ) : field.key === 'preferred_locations' ? (
                          <IndianCityDropdown
                            multiple
                            values={Array.isArray(value) ? value : []}
                            onChangeValues={(cities) => {
                              setLists((current) => ({ ...current, [field.key]: cities.join(', ') }));
                              update(field.key, cities);
                            }}
                            placeholder="Select preferred Indian cities"
                            modalTitle="Preferred work locations"
                            maxSelections={5}
                            invalid={!!errors[field.key]}
                            disabled={busy}
                          />
                        ) : (
                          <TextInput
                            ref={(input) => { inputRefs.current[field.key] = input; }}
                            accessibilityLabel={careerLabel(field.key, field.label)}
                            onFocus={() => scrollToField(field.key)}
                            onBlur={() => setTypingSalary('')}
                            value={
                              isSalary(field.key)
                                ? formatSalaryInput(lists[field.key] ?? value, currency)
                                : field.type === 'list'
                                ? lists[field.key] ??
                                  (Array.isArray(value) ? value.join(', ') : '')
                                : String(value ?? '')
                            }
                            placeholder={
                              isSalary(field.key)
                                ? currency === 'USD' ? 'For example, 75,000' : 'For example, 12 LPA or 12,00,000'
                                : field.type === 'list'
                                ? 'Separate with commas'
                                : careerLabel(field.key, field.label)
                            }
                            placeholderTextColor="#9AA1AE"
                            keyboardType={
                              field.type === 'number' && !isSalary(field.key)
                                ? 'numeric'
                                : 'default'
                            }
                            style={[
                              styles.input,
                              !!problem && styles.invalid,
                            ]}
                            onChangeText={(raw) => {
                              if (isSalary(field.key)) {
                                setLists((current) => ({ ...current, [field.key]: raw }));
                                setTypingSalary(field.key);
                                update(field.key, parseConversationAnswer(field, raw, false, draft).value ?? null);
                              } else if (field.type === 'list') {
                                setLists((current) => ({
                                  ...current,
                                  [field.key]: raw,
                                }));
                                update(
                                  field.key,
                                  raw
                                    .split(',')
                                    .map((part) => part.trim())
                                    .filter(Boolean),
                                );
                              } else
                                update(
                                  field.key,
                                  field.type === 'number'
                                    ? raw === ''
                                      ? field.key.startsWith('experience_')
                                        ? 0
                                        : null
                                      : Number(raw)
                                    : raw,
                                );
                            }}
                          />
                        )}
                        {salary?.value != null && <Text style={styles.help}>{formatSalaryDisplay(Number(salary.value), currency)}</Text>}
                        {field.key !== 'phone' && !!problem && (
                          <Text style={styles.error}>{problem}</Text>
                        )}
                      </View>
                    );
                  })}
                <View style={styles.row}>
                  <Pressable
                    disabled={busy}
                    onPress={goBack}
                    style={[styles.back, busy && styles.backDisabled]}
                  >
                    <ArrowLeft size={18} color={busy ? '#9AA1AE' : '#0A1931'} />
                    <Text style={[styles.label, busy && styles.labelDisabled]}>
                      Back
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={busy}
                    onPress={() => void save()}
                    style={[
                      styles.primary,
                      { flex: 1 },
                      busy && styles.primaryDisabled,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: busy, busy }}
                  >
                    {busy ? (
                      <View style={styles.buttonLoadingRow}>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.primaryText}>
                          {step === groups.length - 1
                            ? 'Saving…'
                            : 'Saving…'}
                        </Text>
                      </View>
                    ) : (
                      <Text style={styles.primaryText}>
                        {step === groups.length - 1
                          ? 'Save'
                          : 'Save and continue'}
                      </Text>
                    )}
                  </Pressable>
                </View>
              </>
          </>
        ) : groups.map((group, groupIdx) => (
            <View key={group.key} style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionTitle}>{group.title}</Text>
                <Pressable
                  hitSlop={8}
                  onPress={() => {
                    setStep(groupIdx);
                    setEditing(true);
                  }}
                  style={styles.cardEditButton}
                  accessibilityLabel={`Edit ${group.title}`}
                >
                  <PencilSimple size={14} color="#5F4DB2" weight="bold" />
                  <Text style={styles.cardEditText}>Edit</Text>
                </Pressable>
              </View>
              {fields
                .filter(
                  (field) =>
                    field.section === group.key && field.key !== "specialization_name",
                )
                .map((field) => {
                  const value = draft[field.key];
                  const text = profileValueText(value, field.options);
                  const display = ['annual_salary', 'preferred_salary'].includes(field.key) && text !== 'N/A'
                    ? formatSalaryDisplay(typeof value === 'number' ? value : null, draft[field.key === 'annual_salary' ? 'annual_salary_currency' : 'preferred_salary_currency'])
                    : text;
                  return (
                    <View key={field.key} style={styles.field}>
                      <Text style={styles.help}>{careerLabel(field.key, field.label)}</Text>
                      <Text style={styles.label}>{display}</Text>
                    </View>
                  );
                })}
            </View>
          ))}
      </ScrollView>
      </KeyboardAvoidingView>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFCF7' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0D4',
  },
  headerBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRightPlaceholder: {
    width: 40,
  },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: '#0A1931',
    textAlign: 'left',
  },
  content: { paddingHorizontal: 20, paddingTop: 20, gap: 20 },
  card: {
    padding: 16,
    gap: 16,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E7E0D4',
  },
  sectionTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: '#0A1931',
  },
  field: { gap: 7 },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 14, color: '#0A1931' },
  help: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    color: '#5F6B80',
    lineHeight: 20,
  },
  input: {
    minHeight: 52,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#fff',
    fontFamily: 'GeneralSans-Medium',
    fontSize: 16,
    color: '#0A1931',
  },
  disabledInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: '#F3F4F6',
  },
  disabledInputText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 16,
    color: '#6B7280',
  },
  invalid: { borderColor: '#A33A2B' },
  error: {
    fontFamily: 'GeneralSans-Medium',
    color: '#A33A2B',
    fontSize: 13,
    lineHeight: 20,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#fff',
    paddingHorizontal: 18,
    paddingVertical: 15,
  },
  primary: {
    borderRadius: 28,
    padding: 16,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
  },
  primaryText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    color: '#fff',
  },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#fff',
  },
  selected: { backgroundColor: '#F1EAF7', borderColor: '#5F4DB2' },
  optionText: {
    fontFamily: 'GeneralSans-Medium',
    color: '#5F6B80',
    fontSize: 13,
  },
  selectedText: { color: '#5F4DB2' },
  buttonLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryDisabled: {
    opacity: 0.75,
  },
  backDisabled: {
    opacity: 0.5,
    borderColor: '#E7E0D4',
  },
  labelDisabled: {
    color: '#9AA1AE',
  },
  centerLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  centerLoadingText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 15,
    color: '#5F6B80',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardEditButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: '#F1EAF7',
  },
  cardEditText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#5F4DB2',
  },
  headerSaveButton: {
    marginLeft: 'auto',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#5F4DB2',
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSaveText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: '#FFFFFF',
  },
  sectionTabs: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
    marginBottom: 4,
  },
  sectionTab: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD6C7',
  },
  sectionTabActive: {
    backgroundColor: '#5F4DB2',
    borderColor: '#5F4DB2',
  },
  sectionTabText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    color: '#5F6B80',
  },
  sectionTabActiveText: {
    color: '#FFFFFF',
    fontFamily: 'GeneralSans-Semibold',
  },
});
