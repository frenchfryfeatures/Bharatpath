/**
 * BharatPath - JobFiltersSheet
 *
 * Implements S17a (Filters) from `docs/screen-flows.md`, wired to the backend
 * `JobFilters` type. The header and the CTA say how many jobs the feed lists with
 * the choices made so far (`GET /candidate/job-feed/count`, 2026-12-15), asked with
 * the screen's own search text, so "Show N jobs" is what the list will hold. The
 * number is never the score, a threshold or a gap (R11): only how many jobs match.
 *
 * Sections (per S17a):
 *  - Show me: All jobs / BharatPath verified jobs  (eligible_only)
 *  - Location: free text                          (location)
 *  - Work mode: Onsite / Hybrid / Remote           (work_mode)
 *  - Minimum monthly salary: ₹10k / ₹15k / ₹20k / ₹25k+  (min_salary_minor, paise a month)
 *  - Skill: free text                             (skill)
 *
 * No distance slider - the API has no geo search.
 */
import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, Keyboard, ActivityIndicator, ScrollView } from 'react-native';
import { Check, X } from 'phosphor-react-native';
import { Colors } from '@/theme/tokens';
import { JobFilters, DEFAULT_JOB_FILTERS, WorkMode } from '@/types/job';
import { getBoardSkills } from '@/services/api/jobs';
import { useJobCount } from '@/hooks/useJobCount';
import { BottomSheet } from '@/components/layout/BottomSheet';
import { FilterChip, FilterChips, FilterPanel, FilterSection, FilterBox } from '@/components/filters/FilterPanel';
import { IndianCityDropdown } from '@/components/inputs/IndianCityDropdown';

export interface JobFiltersSheetProps {
  visible: boolean;
  onClose: () => void;
  onApply: (filters: JobFilters) => void;
  /** Current filters from the parent, which the sheet opens with. */
  currentFilters: JobFilters;
  /** The search box's text, which the list is also filtered by. */
  search?: string;
}

// Salary options in paise (integer minor units) PER MONTH, as the API stores and
// compares them: ₹10,000 a month is 1,000,000 paise. These were 10000..25000 -
// a hundred times too small, so every job passed the "₹25k+" filter (2026-12-15).
// The backend treats min_salary_minor as a floor on a job's top pay.
const SALARY_OPTIONS: { label: string; value: number }[] = [
  { label: '₹10k', value: 1_000_000 },
  { label: '₹15k', value: 1_500_000 },
  { label: '₹20k', value: 2_000_000 },
  { label: '₹25k+', value: 2_500_000 },
];

const COUNT_FORMAT = new Intl.NumberFormat('en-IN');
/** The longest list of skills the server reads in one search. */
const MAX_SKILLS_LENGTH = 300;

const WORK_MODE_OPTIONS: { label: string; value: WorkMode }[] = [
  { label: 'Onsite', value: 'ONSITE' },
  { label: 'Field job', value: 'FIELD' },
  { label: 'Hybrid', value: 'HYBRID' },
  { label: 'Remote', value: 'REMOTE' },
];

export function JobFiltersSheet(props: JobFiltersSheetProps) {
  return (
    <BottomSheet visible={props.visible} typing onClose={props.onClose}>
      <Choosing {...props} />
    </BottomSheet>
  );
}

/** Begins afresh each time the sheet opens, with the filters the list has then. */
function Choosing({ visible, onClose, onApply, currentFilters, search = '' }: JobFiltersSheetProps) {
  const [draft, setDraft] = useState<JobFilters>(currentFilters);
  // How many jobs the choices so far would list; see the header and the button.
  // The last answer stays, in its words and its colour, until the next one: taken
  // back while it is asked for, both blinked at every press (2026-12-29).
  const jobCount = useJobCount(visible, search, draft);
  const known = jobCount.error ? null : jobCount.count;
  const noMatches = known === 0;
  const jobs = known === null ? '' : `${COUNT_FORMAT.format(known)} ${known === 1 ? 'job' : 'jobs'}`;
  const countLabel = noMatches ? 'No jobs match these filters'
    : known !== null ? `${jobs} ${known === 1 ? 'matches' : 'match'}`
      : jobCount.error ? '' : 'Counting jobs…';
  const [skillQuery, setSkillQuery] = useState('');
  const [skillsFull, setSkillsFull] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  const selectedSkills = React.useMemo(
    () =>
      draft.skill
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [draft.skill],
  );

  // The sheet stays above the keyboard by itself; lifting it here as well pushed
  // it off the top of the screen (2026-11-30). This only scrolls the SKILLS input and its chips into
  // view once the keyboard is up.
  useEffect(() => {
    if (!visible) return;
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    });
    return () => showSub.remove();
  }, [visible]);

  // Skill options come from the skills live jobs ask for, so a pick always
  // finds something. Fetched as the candidate types, newest answer wins.
  // What was last found stays until the next answer, so the row does not turn into
  // a spinner and back at every letter (2026-12-29).
  const [skills, setSkills] = useState<string[] | 'failed' | null>(null);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    const timer = setTimeout(() => {
      getBoardSkills(skillQuery, 24)
        .then((items) => { if (active) setSkills(items); })
        .catch(() => { if (active) setSkills('failed'); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [visible, skillQuery]);

  const update = (patch: Partial<JobFilters>) =>
    setDraft((prev) => ({ ...prev, ...patch }));

  /** The skills as one filter, or null when they are more than a search can carry. */
  const asFilter = (skills: string[]) => {
    const skill = skills.join(', ');
    setSkillsFull(skill.length > MAX_SKILLS_LENGTH);
    return skill.length > MAX_SKILLS_LENGTH ? null : skill;
  };

  const toggleSkill = (skillName: string) => {
    const clean = skillName.trim();
    if (!clean) return;
    const exists = selectedSkills.some((s) => s.toLowerCase() === clean.toLowerCase());
    const skill = asFilter(exists
      ? selectedSkills.filter((s) => s.toLowerCase() !== clean.toLowerCase())
      : [...selectedSkills, clean]);
    if (skill !== null) update({ skill });
  };

  /** The filter with the typed skill in it, or null when there is no room for one more. */
  const withTypedSkill = () => {
    const clean = skillQuery.trim();
    if (!clean || selectedSkills.some((s) => s.toLowerCase() === clean.toLowerCase())) return draft.skill;
    return asFilter([...selectedSkills, clean]);
  };

  const commitTypedSkill = () => {
    const skill = withTypedSkill();
    if (skill === null) return;
    update({ skill });
    setSkillQuery('');
  };

  const handleReset = () => {
    setDraft(DEFAULT_JOB_FILTERS);
    setSkillQuery('');
    setSkillsFull(false);
  };

  const handleApply = () => {
    const skill = withTypedSkill();
    if (skill === null) return;
    const next = { ...draft, skill };
    // The same filters again would only load the same list again.
    if (JSON.stringify(next) !== JSON.stringify(currentFilters)) onApply(next);
    onClose();
  };

  return (
    <FilterPanel
      scroll={scrollRef}
      subtitle={countLabel}
      warn={noMatches}
      apply={noMatches ? 'No jobs to show' : jobs ? `Show ${jobs}` : 'Show jobs'}
      disabled={noMatches}
      busy={jobCount.loading}
      onClose={onClose}
      onReset={handleReset}
      onApply={handleApply}
    >
      <FilterSection title="Show me">
        <View>
          <CheckRow label="BharatPath verified jobs" checked={Boolean(draft.verified_only)} onPress={() => update({ verified_only: !draft.verified_only })} />
          <CheckRow label="Only jobs I qualify for on BharatPath" checked={draft.eligible_only} onPress={() => update({ eligible_only: !draft.eligible_only })} />
        </View>
      </FilterSection>

      <FilterSection title="Location">
        <IndianCityDropdown
          multiple
          compact
          values={draft.location.split(',').map((c) => c.trim()).filter(Boolean)}
          onChangeValues={(cities) => update({ location: cities.join(', ') })}
          placeholder="Select Indian cities"
          modalTitle="Filter by location"
          maxSelections={5}
        />
      </FilterSection>

      <FilterSection title="Work mode">
        <FilterChips options={WORK_MODE_OPTIONS} value={draft.work_mode} onSelect={(mode) => update({ work_mode: draft.work_mode === mode ? undefined : mode })} />
      </FilterSection>

      <FilterSection title="Minimum monthly salary">
        <FilterChips options={SALARY_OPTIONS} value={draft.min_salary_minor} onSelect={(minor) => update({ min_salary_minor: draft.min_salary_minor === minor ? undefined : minor })} />
      </FilterSection>

      <FilterSection title="Skills">
        <FilterBox
          placeholder="Search or add skills (e.g. React, Python)"
          value={skillQuery}
          maxLength={80}
          onChangeText={setSkillQuery}
          onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120)}
          onSubmitEditing={commitTypedSkill}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="done"
        >
          {skillQuery.length > 0 && (
            <Pressable hitSlop={8} onPress={() => setSkillQuery('')} accessibilityRole="button" accessibilityLabel="Clear skill search">
              <X size={15} color="#5F6B80" weight="bold" />
            </Pressable>
          )}
        </FilterBox>
        {selectedSkills.length > 0 && (
          <View style={styles.selectedChipsWrap} accessibilityLabel="Selected skills">
            {selectedSkills.map((sk) => (
              <View key={sk} style={styles.selectedSkillChip}>
                <Text style={styles.selectedSkillChipText} numberOfLines={1}>{sk}</Text>
                <Pressable hitSlop={8} onPress={() => toggleSkill(sk)} accessibilityRole="button" accessibilityLabel={`Remove ${sk}`}>
                  <X size={13} color="#4A3E8F" weight="bold" />
                </Pressable>
              </View>
            ))}
          </View>
        )}
        {skillsFull && (
          <Text style={styles.skillsFull} accessibilityLiveRegion="polite">
            That is as many skills as one search can carry. Remove one to add another.
          </Text>
        )}
        {/* One horizontal row, as tall with words in it as with skills. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.skillRow}>
          {skills === null ? (
            <ActivityIndicator size="small" color="#5F4DB2" />
          ) : skills === 'failed' ? (
            <Text style={styles.note}>Could not load skills. You can still type one.</Text>
          ) : skills.length === 0 ? (
            <Text style={styles.note}>No live job asks for that skill yet.</Text>
          ) : (
            skills.map((option) => (
              <FilterChip
                key={option}
                label={option}
                spoken={`Skill ${option}`}
                selected={selectedSkills.some((s) => s.toLowerCase() === option.toLowerCase())}
                onPress={() => { toggleSkill(option); setSkillQuery(''); }}
              />
            ))
          )}
        </ScrollView>
      </FilterSection>
    </FilterPanel>
  );
}

const CheckRow = ({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) => (
  <Pressable style={styles.checkRow} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label}>
    <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
      {checked ? <Check size={13} color="#FFFFFF" weight="bold" /> : null}
    </View>
    <Text style={styles.checkLabel}>{label}</Text>
  </Pressable>
);

const styles = StyleSheet.create({
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 },
  checkbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: '#9AA2AF', backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxChecked: { borderColor: Colors.brandAccent, backgroundColor: Colors.brandAccent },
  checkLabel: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.navy },
  skillsFull: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: '#8D3926' },
  selectedChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectedSkillChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', paddingHorizontal: 11, paddingVertical: 6,
    backgroundColor: '#F1EAF7', borderWidth: 1, borderColor: '#D4C7F5', borderRadius: 999,
  },
  selectedSkillChipText: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, color: '#4A3E8F', maxWidth: 180 },
  skillRow: { minHeight: 38, gap: 8, alignItems: 'center' },
  note: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: Colors.text.muted },
});
