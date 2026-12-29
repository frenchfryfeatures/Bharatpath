import { ResumeNameNotice } from '@/components/resume-details/ResumeNameNotice';
import { IndianCityDropdown } from '@/components/inputs/IndianCityDropdown';
import { profileValueText } from "@/services/profile/profileDisplay";
import { DetailSection, ProfileSummary, ResumeFacts, SectionStatus, type DetailRow } from '@/screens/profile/ProfileOverview';
import { EntryCards } from '@/screens/profile/EntryCards';
import { EntryTabs, MAX_TEAM, neededOn, type EntryTabsHandle } from '@/screens/profile/EntryTabs';
import type { CareerLists } from '@/services/api/careerLists';
import { useCareerLists } from '@/screens/profile/useCareerLists';
import type { ResumeChoice } from '@/services/api/careerLists';
import { useUnderSystemNavigation } from '@/hooks/useUnderSystemNavigation';
import { SlidingTabs } from '@/components/ui/SlidingTabs';
import { lacks, profileProgress, requires } from '@/services/profile/profileProgress';
import { AppAlert } from '@/components/feedback/AppAlert';
import { nameProblem } from '@/utils/fullName';
import { formatSalaryDisplay, formatSalaryInput } from '@/utils/salaryInput';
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
import { ArrowLeft, EnvelopeSimple } from 'phosphor-react-native';
import { PhoneNumberInput } from '@/components/inputs/PhoneNumberInput';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { MonthYearPicker, YearDropdownPicker } from '@/components/inputs/MonthYearPicker';
import { parseConversationAnswer } from '@/screens/onboarding/conversationValidation';
import { router } from 'expo-router';
import { useAuthContext } from '@/context/AuthContext';
import { updateCandidateName } from '@/services/api/auth';
import { ApiError } from '@/services/api/client';
import {
    getCareerFields,
    getCareerProfile, prefillCareerProfile, saveCareerProfile,
    careerDetailsForSave,
    askedInProfileOnly,
    fieldVisible,
    type CareerField,
    type CareerDetails,
    type CareerProfile
} from '@/services/api/career';
import { logger } from '@/utils/logger';
import { monthBefore } from '@/utils/quickResume';
import { Colors, FormBox, FormText } from '@/theme/tokens';

const groups = [
  { key: 'basic', title: 'Basic details', tab: 'Basic' },
  { key: 'employment', title: 'Employment details', tab: 'Work' },
  { key: 'education', title: 'Education details', tab: 'Education' },
  { key: 'preferences', title: 'About you', tab: 'About you' },
];
/** Kept with the jobs and studies: only where the server takes them there. */
const MORE = { key: 'more', title: 'More', tab: 'More' };
const NOT_LOADED = 'Your profile details could not be loaded. Check your connection and try again.';
/** The builder's "More", one line for each part. */
const moreRows = ({ certifications, languages, achievements, interests, other_sections }: CareerLists): DetailRow[] => {
  const row = (key: string, label: string, said: (string | null | undefined)[]) => ({ key, label, value: said.map((each) => each?.trim()).filter(Boolean).join(', ') || null, required: false, needed: false });
  return [
    row('certifications', 'Certifications', (certifications ?? []).map((each) => each.name)),
    row('languages', 'Languages', (languages ?? []).map((each) => each.name && (each.proficiency ? `${each.name} (${each.proficiency})` : each.name))),
    row('achievements', 'Achievements', achievements ?? []),
    row('interests', 'Interests', interests ?? []),
    ...(other_sections?.length ? other_sections.map((each, at) => row(`other-${at}`, each.heading?.trim() || 'Additional information', each.items ?? [])) : [row('other', 'Additional information', [])]),
  ];
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const plural = (count: number, word: string) => (count ? `${count} ${word}${count === 1 ? '' : 's'}` : '');
/** Where an answer is edited once every job and study has its own entry. Skills are about them, not about one job. */
const tabOf = (section: string | undefined, key: string, listed: boolean) => groups.findIndex((group) => group.key === (listed && key === 'key_skills' ? 'preferences' : key === 'full_name' ? 'basic' : section));
/** What Save asks of somebody whose resume is not one of ours. */
const THEIRS = {
  FILE: { title: 'Your resume is the file you uploaded', words: 'Employers read that file. Should we make a new resume with these changes?', keep: 'Keep my file' },
  TEXT: { title: 'Your resume is the text you pasted', words: 'Employers read that text. Should we make a new resume with these changes?', keep: 'Keep my text' },
};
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
  /** Something was changed since it was last saved, and which boxes. */
  const changed = useRef(false);
  const typedIn = useRef(new Set<string>());
  /** Every job, internship, project and study. Without them, on an older server, the page is the one it was. */
  const career = useCareerLists();
  const listed = Boolean(career.saved);
  const pages = career.saved?.certifications ? [...groups, MORE] : groups;
  const tabs = useRef<EntryTabsHandle | null>(null);
  const [cameFor, setCameFor] = useState<string | null>(null);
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
  const underBar = useUnderSystemNavigation();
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

  // What was changed and not saved goes with the form. Kept behind the page, it
  // was sent with the next save, whichever section that was in.
  const leaveForm = () => {
    if (changed.current) {
      setDraft(profile?.details ?? {});
      setFullName(candidateFullName ?? '');
      setLists({});
      changed.current = false;
      typedIn.current.clear();
    }
    career.discard();
    setErrors({});
    setError('');
    setEditing(false);
  };
  const goBack = () => {
    if (!editing) onBack();
    else if (!changed.current && !career.changed && !tabs.current?.unread()) leaveForm();
    else AppAlert.alert('Leave without saving?', 'The changes you made here are not saved yet.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard changes', style: 'destructive', onPress: leaveForm },
    ]);
  };
  const goTo = (to: number) => {
    setInvalidTarget(null);
    setStep(to);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const fieldRequired = (field: CareerField, details: CareerDetails) =>
    requires(field, details) ||
    (serverRequiresSkills && field.key === 'key_skills');

  const manualFieldsForStep = (
    stepIndex: number,
    details: CareerDetails,
  ): CareerField[] =>
    fields.filter(
      (field) =>
        (tabOf(field.section, field.key, listed) === stepIndex) &&
        (fieldVisible(field, details) || field.key === "key_skills" || askedInProfileOnly(field)) && !(field.key === "specialization" && hideEducationSpecialization),
      // Gender must be filled, and came after four answers that need not be.
    ).sort((one, other) => (groups[stepIndex]?.key === 'preferences' ? Number(fieldRequired(other, details)) - Number(fieldRequired(one, details)) : 0));

  const lacking = (at: number, details: CareerDetails, name: string) => [
    ...(at === 0 && !name.trim() ? [{ key: 'full_name', label: 'Full name' }] : []),
    ...manualFieldsForStep(at, details).filter((field) => lacks(field, details)).map(({ key, label }) => ({ key, label: careerLabel(key, label, details) })),
  ];

  const careerLabel = (key: string, label: string, details: CareerDetails = draft) => {
    const previous = details.work_status === 'EXPERIENCED' && details.currently_employed === 'NO';
    if (key === 'experience_years') return 'Total work experience';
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


  // The page shows what is saved, and counts what is missing from the same answers.
  const kept = profile?.details ?? {};
  const keptName = candidateFullName || fullName;
  const progress = profileProgress(fields, kept, keptName);
  const missing = progress.missing.map((key) => ({ key, label: key === 'full_name' ? 'Full name' : careerLabel(key, fields.find((field) => field.key === key)?.label ?? key, kept) }));
  const openForm = (key: string) => {
    const at = tabOf(fields.find((field) => field.key === key)?.section, key, listed);
    if (at < 0) return;
    setStep(at);
    setCameFor(key);
    setEditing(true);
    setInvalidTarget({ key: key === 'full_name' ? 'fullName' : key });
  };
  const shown = (field: CareerField): string | null => {
    const value = kept[field.key];
    if (field.key === 'experience_years') return [plural(Number(value), 'year'), plural(Number(kept.experience_months), 'month')].filter(Boolean).join(' ') || null;
    if (isSalary(field.key)) return typeof value === 'number' ? formatSalaryDisplay(value, kept[`${field.key}_currency`]) : null;
    const text = profileValueText(value, field.options);
    if (text === 'N/A') return null;
    const [year, month] = field.type === 'month' ? text.split('-') : [];
    return month ? `${MONTHS[Number(month) - 1]} ${year}` : text;
  };
  const rowsOf = (at: number): DetailRow[] => {
    const needed = (key: string) => progress.missing.includes(key);
    const rows = manualFieldsForStep(at, kept)
      // Said together with the years, and with the amount.
      .filter((field) => field.key !== 'experience_months' && !field.key.endsWith('_salary_currency'))
      .map((field) => ({
        key: field.key,
        label: careerLabel(field.key, field.label, kept),
        value: shown(field), needed: needed(field.key),
        required: fieldRequired(field, kept),
      }));
    if (at) return rows;
    return [
      { key: 'full_name', label: 'Full name', value: keptName.trim() || null, required: true, needed: needed('full_name') },
      ...(session?.email ? [{ key: 'email', label: 'Email', value: session.email, required: false, needed: false }] : []),
      ...rows,
    ];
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

    const sectionStep = tabOf(fields.find((f) => f.key === first)?.section, first, listed);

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
        const lists = alive ? await career.load() : null;
        if (alive) {
          changed.current = false;
          typedIn.current.clear();
          setLists({});
          setFields(specs);
          setProfile(saved);
          setDraft(saved.details);
          setActiveVersionId(versionId ?? saved.resume_version_id);
          const place = openAt ? tabOf(specs.find((spec) => spec.key === openAt)?.section, openAt, Boolean(lists)) : -1;
          if (openAt && place >= 0 && !openedAt.current) {
            openedAt.current = true;
            setStep(place);
            setCameFor(openAt);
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

  /** The education and job lists change several answers at once. */
  const replace = (key: string) => (next: CareerDetails) => {
    changed.current = true;
    setDraft(next);
    setErrors((current) => ({ ...current, [key]: '' }));
  };
  const update = (key: string, value: CareerDetails[string]) => {
    changed.current = true;
    typedIn.current.add(key);
    setDraft((current) => {
      const next = { ...current, [key]: value };
      if (key === "employment_start" && (!value || (next.employment_end && String(next.employment_end) < String(value)))) next.employment_end = "";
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

  const save = async (finishNow: boolean = false, choice?: ResumeChoice) => {
    if (!profile) return;
    // With every job and study in a list, one Save is for all four tabs, and a
    // missing answer stops none of them.
    const stepFields = listed ? [0, 3].flatMap((at) => manualFieldsForStep(at, draft)).filter((field) => typedIn.current.has(field.key)) : manualFieldsForStep(step, draft);
    const on = (key: string) => (listed ? key === 'basic' : groups[step].key === key);
    // Only what is on the screen can stop this section. Anything else is said by its own.
    const chosen = Object.entries({...taxonomyErrors(draft), ...educationErrors(draft)});
    const nextErrors: Record<string, string> = Object.fromEntries(chosen.filter(([key]) => stepFields.some((field) => field.key === key)));
    const details = { ...draft };
    for (const field of stepFields) {
      const typed = isSalary(field.key) ? lists[field.key] : undefined;
      const salary = typed === undefined ? undefined : parseConversationAnswer(field, typed, false, draft);
      if (salary) details[field.key] = salary.value ?? null;
      const value = details[field.key];
      if (
        !listed && fieldRequired(field, draft) &&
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
      on('basic') &&
      phoneVal &&
      !/^\+[1-9]\d{7,14}$/.test(phoneVal)
    )
      nextErrors.phone = 'Use international format, for example +919876543210.';
    const wrongName = on('basic') && (!listed || changed.current) ? nameProblem(fullName) : null;
    if (wrongName) nextErrors.full_name = wrongName;
    if (
      on('employment') &&
      draft.work_status === 'EXPERIENCED' &&
      !Number(draft.experience_years) &&
      !Number(draft.experience_months)
    )
      nextErrors.experience_years =
        'Enter at least one month of experience, or choose fresher.';
    if (
      on('education') &&
      draft.starting_year &&
      draft.passing_year &&
      Number(draft.passing_year) < Number(draft.starting_year)
    ) {
      nextErrors.passing_year =
        'Passing year cannot be earlier than starting year.';
    }
    if (
      on('employment') &&
      draft.currently_employed === 'NO' &&
      draft.employment_start &&
      draft.employment_end &&
      String(draft.employment_end) < String(draft.employment_start)
    ) {
      nextErrors.employment_end =
        'The ending month cannot be before the starting month.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      const first = (nextErrors.full_name ? 'full_name' : stepFields.find((field) => nextErrors[field.key])?.key) ?? Object.keys(nextErrors)[0];
      if (listed) setStep(tabOf(fields.find((field) => field.key === first)?.section, first, true));
      setInvalidTarget({ key: first === 'full_name' ? 'fullName' : first });
      logger.warn('CareerDetailsScreen', `Validation failed on section "${groups[step].key}"`, nextErrors);
      return;
    }
    if (listed) {
      await saveAll(details, phoneVal, choice);
      return;
    }
    const isLastStep = step === groups.length - 1;
    // This section is kept even while another still needs something, and the page
    // then says what. It used to be refused until every section was filled.
    const complete = isLastStep && !chosen.length &&
      !profileProgress(fields, careerDetailsForSave({ ...details, ...(phoneVal ? { phone: phoneVal } : {}) }), fullName).missing.length;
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
      const shouldFinish = finishNow || isLastStep;
      const saved = await saveCareerProfile(
        careerDetailsForSave(details),
        activeVersionId,
        complete,
        undefined,
        profile.details_revision,
      );
      setProfile(saved);
      changed.current = false;
      setActiveVersionId(saved.resume_version_id);
      if (shouldFinish) {
        
        setEditing(false);
        setStep(0);
        await onDone(saved);
      } else goTo(step + 1);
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

  /** Their jobs and studies first, then the boxes they changed. Each part is unsaved until its own save went through. */
  const saveAll = async (details: CareerDetails, phone: string, choice?: ResumeChoice) => {
    if (!profile) return;
    const wrong = career.changed || tabs.current?.unread() ? (career.teamSize ?? 0) > MAX_TEAM ? 'employment' : tabs.current?.wrong() : null;
    if (wrong) { setStep(pages.findIndex((group) => group.key === wrong)); return; }
    setBusy(true);
    setError('');
    const typed = () => Object.fromEntries([...typedIn.current].map((key) => [key, key === 'phone' ? phone : details[key]]));
    try {
      let now = profile;
      if (career.changed) {
        const saved = await career.save(choice);
        if (saved) {
          now = saved;
          setProfile(now);
          setDraft({ ...now.details, ...typed() });
          setActiveVersionId(now.resume_version_id);
        }
      }
      if (changed.current) {
        const next = careerDetailsForSave({ ...now.details, ...typed() });
        if (fullName.trim()) {
          const identity = await updateCandidateName(fullName.trim());
          if (session) rememberCandidate(session, identity, fullName.trim());
        }
        now = await saveCareerProfile(next, now.resume_version_id ?? activeVersionId, !profileProgress(fields, next, fullName).missing.length, undefined, now.details_revision);
        changed.current = false;
        typedIn.current.clear();
        setLists({});
        setProfile(now);
        setDraft(now.details);
        setActiveVersionId(now.resume_version_id);
        // Only a list's own save changes a list; this keeps the two in step.
        await career.load().catch(() => undefined);
      }
      setEditing(false);
      setStep(0);
      await onDone(now);
    } catch (failure) {
      logger.error('CareerDetailsScreen', 'Save failed', failure);
      const { code, params } = failure instanceof ApiError ? { code: failure.code, params: failure.problem?.params as Record<string, unknown> | undefined } : { code: '', params: undefined };
      if (code === 'resume_choice_needed') {
        const { title, words, keep } = THEIRS[career.saved?.resume === 'TEXT' ? 'TEXT' : 'FILE'];
        AppAlert.alert(title, words, [
          { text: 'Make a new resume', onPress: () => void save(true, 'NEW') },
          { text: keep, style: 'secondary', onPress: () => void save(true, 'KEEP') },
        ], { stackActions: true, showCloseButton: true });
        return;
      }
      if (code === 'profile_changed') {
        AppAlert.alert('Your profile was changed somewhere else', 'Nothing was saved. Load the newer one to go on, and what you typed here goes. Or keep it, to copy it first.', [
          { text: 'Keep what I typed', style: 'cancel' }, { text: 'Load the newer one', onPress: () => { setEditing(false); setLoadAttempt((value) => value + 1); } },
        ]);
        return;
      }
      if (handleIncompleteError(failure)) return;
      if (code === 'career_entry_invalid') {
        const refused = tabs.current?.show(String(params?.section), Number(params?.entry));
        if (refused) {
          setStep(pages.findIndex((group) => group.key === refused.tab));
          setError([refused.name, (failure as Error).message].filter(Boolean).join(': '));
          return;
        }
      }
      setError(failure instanceof Error ? failure.message : 'Check your details and try again.');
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

  const never = listed && !kept.work_status;
  const missingIn = (section: string) => progress.missing.filter((key) => fields.find((field) => field.key === key)?.section === section).length;
  const typedNeeds = listed && editing ? neededOn(career, never, { employment: missingIn('employment'), education: missingIn('education') }) : null;
  const neededAt = (at: number) => (typedNeeds && at === 1 ? typedNeeds.employment : typedNeeds && at === 2 ? typedNeeds.education : lacking(at, draft, fullName).length);
  const onLists = listed && editing && (step === 1 || step === 2 || step === 4);
  const show = (at: number) => { setInvalidTarget(null); setCameFor(null); setStep(at); setEditing(true); };
  /** What is said of their work as a whole, and what the latest job or the highest study still needs. */
  const aboutAll = (at: number) => rowsOf(at).filter((row) => row.needed || (row.value && (row.key === 'experience_years' || row.key === 'team_size_managed')));
  const skills = listed ? rowsOf(3).filter((row) => row.key === 'key_skills') : [];
  const bottom = keyboardHeight > 0 ? 20 : 12 + underBar;
  const saveButton = (
    <Pressable disabled={busy} onPress={() => void save()} style={[styles.primary, busy && styles.primaryDisabled]} accessibilityRole="button" accessibilityState={{ disabled: busy, busy }}>
      <Text style={styles.primaryText}>{busy ? 'Saving…' : 'Save'}</Text>
    </Pressable>
  );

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
      {editing && (
        <View style={styles.tabs}>
          <SlidingTabs scrolls label="Profile sections" disabled={busy} selected={pages[step].key} onChange={(key) => goTo(pages.findIndex((group) => group.key === key))}
            options={pages.map((group, at) => ({ key: group.key, label: group.tab, needed: neededAt(at) }))} />
        </View>
      )}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
      >
        {listed && editing && (
          <EntryTabs key={career.saved?.revision} career={career} tab={step === 1 ? 'employment' : step === 2 ? 'education' : step === 4 ? 'more' : null} at={cameFor} never={never} handle={tabs} bottom={bottom}>
            {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            {saveButton}
          </EntryTabs>
        )}
        {!onLists && <ScrollView
          ref={scrollRef}
          onScroll={(event) => { scrollOffset.current = event.nativeEvent.contentOffset.y; }}
          scrollEventThrottle={16}
          key={`${editing}-${step}`}
          pointerEvents={busy ? 'none' : 'auto'}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: bottom },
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
        {!editing && <ProfileSummary percent={progress.percent} missing={missing} onAdd={openForm} />}
        {editing ? (
          <>
            <>
                <View style={{gap: 4}}>
                  <View style={styles.sectionHead}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>{groups[step].title}</Text>
                    <SectionStatus needed={lacking(step, draft, fullName).length} />
                  </View>
                </View>
                {step === 0 && (
                  <>
                    
                    <View
                      style={styles.field}
                      ref={(view) => { fieldViews.current.fullName = view; }}
                      collapsable={false}
                      onLayout={(e) => onFieldLayout('fullName', e)}
                    >
                      <Name label="Full name" required needed={!fullName.trim()} />
                      <TextInput
                        style={styles.input}
                        ref={(input) => { inputRefs.current.fullName = input; }}
                        accessibilityLabel="Full name"
                        value={fullName}
                        onChangeText={(name) => { changed.current = true; setFullName(name); }}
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
                        <Name label={key === 'experience_years' ? 'Experience — years' : 'Months'} required={key === 'experience_years'} needed={key === 'experience_years' && lacks(field, draft)} plain={key === 'experience_months'} />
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
                        <Name label={careerLabel(field.key, field.label)} required={fieldRequired(field, draft)} needed={lacks(field, draft)} plain={field.key.endsWith('_salary_currency')} />
                        {field.key === 'notice_period' && draft.currently_employed === 'NO' ? (
                          <DropdownSelect disabled value="IMMEDIATE" modalTitle="Notice Period" options={[{value: 'IMMEDIATE', label: 'Immediate'}]} onChange={() => {}} />
                        ) : isEducationKey(field.key) ? (
                          <EducationField fieldKey={field.key} label={field.label} details={draft} invalid={!!errors[field.key]} onChange={replace(field.key)} />
                        ) : isTaxonomyKey(field.key) ? (
                          <TaxonomyField fieldKey={field.key} label={careerLabel(field.key, field.label)} details={draft} invalid={!!errors[field.key]}
                            onChange={replace(field.key)} />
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
                            after={field.key === 'employment_end' ? monthBefore(draft.employment_start) : undefined}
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
                {listed ? saveButton : <View style={styles.row}>
                  <Pressable
                    disabled={busy}
                    accessibilityRole="button"
                    onPress={() => (step ? goTo(step - 1) : goBack())}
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
                </View>}
              </>
          </>
        ) : <>
            {career.saved ? <>
              <DetailSection title={groups[0].title} rows={rowsOf(0)} onEdit={() => show(0)} onAdd={openForm} />
              <EntryCards lists={career.saved} jobRows={aboutAll(1)} studyRows={aboutAll(2)} onEdit={(tab) => show(tab === 'employment' ? 1 : 2)} onAdd={openForm} />
              {skills.length > 0 && <DetailSection title="Skills" rows={skills} onEdit={() => openForm('key_skills')} onAdd={openForm} />}
              <DetailSection title={groups[3].title} rows={rowsOf(3).filter((row) => row.key !== 'key_skills')} onEdit={() => show(3)} onAdd={openForm} />
              {career.saved.certifications && <DetailSection title={MORE.title} rows={moreRows(career.saved)} onEdit={() => show(4)} onAdd={() => show(4)} />}
            </> : groups.map((group, at) => (
              <DetailSection key={group.key} title={group.title} rows={rowsOf(at)} onEdit={() => show(at)} onAdd={openForm} />
            ))}
            <ResumeFacts listed={listed} more={Boolean(career.saved?.certifications)} facts={profile.professional ?? null} onOpen={() => router.push('/resume-details')}
              note={profile.external_resume_unchanged ? 'Your uploaded file stays as it was. You can keep it, replace it or use the builder to generate a new PDF.' : undefined} />
          </>}
      </ScrollView>}
      </KeyboardAvoidingView>

    </SafeAreaView>
  );
}

/** A box's name: with a star when it must be filled, and "Required" until it is. */
const Name = ({ label, required, needed = false, plain = false }: { label: string; required: boolean; needed?: boolean; plain?: boolean }) => (
  <View style={styles.nameRow}>
    <Text style={[styles.label, { flexShrink: 1 }]}>
      {label}
      {required ? <Text style={styles.star}>{' *'}</Text> : plain ? null : <Text style={styles.optional}>{' (optional)'}</Text>}
    </Text>
    {needed && <Text style={styles.needed}>Required</Text>}
  </View>
);

const styles = StyleSheet.create({
  tabs: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  star: { color: Colors.red.fg },
  optional: { fontFamily: 'GeneralSans-Regular', color: Colors.text.muted },
  needed: { fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 16, color: Colors.amber.fg },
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
  content: { paddingHorizontal: 20, paddingTop: 12, gap: 16 },
  sectionTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    lineHeight: 25,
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
    ...FormBox,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#fff',
    fontFamily: 'GeneralSans-Medium',
    fontSize: FormText,
    color: '#0A1931',
  },
  disabledInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...FormBox,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: '#F3F4F6',
  },
  disabledInputText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: FormText,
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
    minHeight: 48,
  },
  primary: {
    borderRadius: 28,
    minHeight: 48,
    paddingHorizontal: 20,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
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
});
