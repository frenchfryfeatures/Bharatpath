/**
 * Profile details as it is read (2026-12-29): how much is done, what must
 * still be filled, and each section with its required answers marked. An empty
 * answer says whether it is needed; it used to say "N/A" either way.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckCircle, PencilSimple, Plus } from 'phosphor-react-native';
import { MissingChips } from '@/components/ui/MissingChips';
import { describeFact } from '@/services/api/career';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { Colors, Radii } from '@/theme/tokens';

export interface DetailRow { key: string; label: string; value: string | null; required: boolean; needed: boolean }

const leftOf = (count: number) => `${count} required ${count === 1 ? 'detail' : 'details'} left`;

/** "Complete", or how many it still needs. */
export const SectionStatus = ({ needed }: { needed: number }) => needed ? (
  <View style={[styles.status, styles.amber]}><Text style={styles.amberText}>{`${needed} needed`}</Text></View>
) : (
  <View style={styles.status}><CheckCircle size={15} color={Colors.green.fg} /><Text style={styles.greenText}>Complete</Text></View>
);

export function ProfileSummary({ percent, missing, onAdd }: {
  percent: number;
  missing: readonly { key: string; label: string }[];
  onAdd: (key: string) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={styles.title}>
          {missing.length ? `Your profile is ${percent}% complete` : 'Your profile is complete'}
        </Text>
        {!missing.length && <CheckCircle size={22} color={Colors.green.fg} />}
      </View>
      <View accessibilityRole="progressbar" accessibilityLabel="Profile completed" accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.track}>
        <View style={[styles.fill, !missing.length && styles.done, { width: `${percent}%` }]} />
      </View>
      {missing.length ? <>
        <Text style={styles.muted}>{`${leftOf(missing.length)}. Add them to complete your profile.`}</Text>
        <MissingChips fields={missing} onPress={onAdd} />
      </> : <Text style={styles.muted}>All the required details are filled in.</Text>}
    </View>
  );
}

const Edit = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress} style={({ pressed }) => [styles.edit, pressed && styles.pressed]}>
    <PencilSimple size={14} color={Colors.brandAccent} weight="bold" />
    <Text style={styles.editText}>Edit</Text>
  </Pressable>
);

/** Beside its name where it fits, and under it where it does not. */
const LONG = 24;

/** `needed`: left out where nothing in it is ever needed. */
export const SectionCard = ({ title, needed, onEdit, children }: { title: string; needed?: number; onEdit: () => void; children: React.ReactNode }) => (
  <View style={styles.card}>
    <View style={styles.head}>
      <View style={styles.push}>
        <Text accessibilityRole="header" style={styles.section}>{title}</Text>
        {needed ? <Text style={styles.left}>{leftOf(needed)}</Text> : needed === 0 && <SectionStatus needed={0} />}
      </View>
      <Edit label={`Edit ${title}`} onPress={onEdit} />
    </View>
    {children}
  </View>
);

export const DetailSection = ({ title, rows, onEdit, onAdd }: { title: string; rows: DetailRow[]; onEdit: () => void; onAdd: (key: string) => void }) => (
  <SectionCard title={title} needed={rows.some((row) => row.required) ? rows.filter((row) => row.needed).length : undefined} onEdit={onEdit}>
    <DetailRows rows={rows} onAdd={onAdd} />
  </SectionCard>
);

export function DetailRows({ rows, onAdd }: { rows: DetailRow[]; onAdd: (key: string) => void }) {
  return (
      <View style={styles.rows}>
        {rows.map((row, index) => {
          const under = (row.value?.length ?? 0) > LONG;
          const name = <Text style={styles.name}>{row.label}{row.required && <Text style={styles.star}>{' *'}</Text>}</Text>;
          const line = [styles.row, index > 0 && styles.ruled, under && styles.stacked];
          if (row.value) return <View key={row.key} style={line}>{name}<Text style={[styles.value, under ? styles.whole : styles.right]}>{row.value}</Text></View>;
          return (
            <Pressable key={row.key} accessibilityRole="button" accessibilityLabel={`Add ${row.label.toLowerCase()}${row.required ? ', required' : ', optional'}`}
              onPress={() => onAdd(row.key)} style={({ pressed }) => [line, pressed && styles.pressed]}>
              {name}
              {row.required ? (
                <View style={[styles.status, styles.amber]}><Plus size={11} color={Colors.amber.fg} weight="bold" /><Text style={styles.amberText}>Add</Text></View>
              ) : <Text style={styles.optional}>Optional</Text>}
            </Pressable>
          );
        })}
      </View>
  );
}

const FIRST = ['summary', 'experience', 'projects', 'education', 'certifications', 'languages'];
/** Said elsewhere on this page, or not a detail of theirs. */
const HIDDEN = ['full_name', 'location', 'headline', 'skills', 'contacts'];
const LISTED = ['experience', 'projects', 'education'];
const MORE = ['certifications', 'languages', 'achievements', 'interests', 'other_sections'];
/** What an entry says about itself. Its name and dates are enough here. */
const PROSE = ['highlights', 'description', 'summary', 'url', 'technologies'];

function entries(key: string, value: unknown): string[] {
  if (key === 'languages' || !Array.isArray(value) || !value.some((item) => item && typeof item === 'object')) return [describeFact(value)];
  return value.map((item) => {
    const short = describeFact(Object.fromEntries(Object.entries(item ?? {}).filter(([name]) => !PROSE.includes(name))));
    return short === 'None' ? describeFact(item) : short;
  });
}

/** What the resume holds. It is changed there, not here. */
/** `listed`: each job, project and qualification has a card of its own above. */
/** `more`: so have those, and a tab where they are changed. */
export function ResumeFacts({ facts, note, listed = false, more = false, onOpen }: { facts: ResumeBuilderContent | null; note?: string; listed?: boolean; more?: boolean; onOpen: () => void }) {
  const place = (key: string) => (FIRST.includes(key) ? FIRST.indexOf(key) : FIRST.length);
  const parts = Object.entries(facts ?? {})
    .filter(([key, value]) => !HIDDEN.includes(key) && !(listed && LISTED.includes(key)) && !(more && MORE.includes(key)) && (Array.isArray(value) ? value.length : value))
    .sort(([one], [other]) => place(one) - place(other));
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.section, styles.push]}>From your resume</Text>
        {facts && <Edit label="Edit your resume" onPress={onOpen} />}
      </View>
      {!!note && <Text style={styles.muted}>{note}</Text>}
      {parts.map(([key, value]) => (
        <View key={key} style={styles.part}>
          <Text style={[styles.name, styles.capital]}>{key.replaceAll('_', ' ')}</Text>
          {entries(key, value).map((said, index) => <Text key={index} numberOfLines={3} style={styles.fact}>{said}</Text>)}
        </View>
      ))}
      {!more && !facts?.languages?.length && (
        <View style={styles.part}>
          <Text style={styles.muted}>Your languages are kept on your resume.</Text>
          <Pressable accessibilityRole="button" hitSlop={10} onPress={onOpen}><Text style={styles.editText}>See or add languages</Text></Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 23, color: Colors.navy },
  section: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Colors.navy },
  push: { flex: 1, gap: 2 },
  left: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Colors.amber.fg },
  // The last line already has room under it.
  rows: { marginBottom: -8 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: Colors.surface.hairline },
  fill: { height: 6, borderRadius: 3, backgroundColor: Colors.brandAccent },
  done: { backgroundColor: Colors.green.fg },
  muted: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: Colors.text.muted },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  amber: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: Radii.pill, backgroundColor: Colors.amber.bg },
  amberText: { fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 16, color: Colors.amber.fg },
  greenText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Colors.green.fg },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 28 },
  editText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.brandAccent },
  pressed: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, paddingVertical: 10 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: 2 },
  ruled: { borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  name: { flexShrink: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Colors.text.muted },
  star: { color: Colors.red.fg },
  value: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.navy },
  // A short name leaves its room to the answer: an email must not break in the middle.
  right: { flexShrink: 1, textAlign: 'right' },
  whole: { maxWidth: '100%' },
  optional: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 20, color: Colors.text.muted },
  part: { gap: 3 },
  capital: { textTransform: 'capitalize' },
  fact: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.navy },
});
