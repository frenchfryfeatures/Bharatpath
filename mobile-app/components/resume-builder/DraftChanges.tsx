/**
 * What the draft changes on the saved resume, under the box it is about: the
 * saved words in red beside the new ones in green, as the website shows them
 * (resume-draft-changes.tsx). Outside the builder nothing is given, so
 * nothing is drawn.
 */
import React, { createContext, useContext } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ResumeChange } from '@/services/profile/draftChanges';

export const DraftDiff = createContext<ResumeChange[]>([]);
/** The entry whose boxes these are: its list, and its place in the whole of it. */
export const EntryDiff = createContext<{ section: string; index: number } | null>(null);

/** `draftChanges` names a box of an entry this way. */
const named = (key: string) => (key === 'is_current' ? 'Current role' : key[0].toUpperCase() + key.slice(1).replace(/_/g, ' '));
/** Jobs and internships are one list in the draft, and two in what changed. */
const listOf = (label: string) => label.split(' · ')[0].replace(/^Internships$/, 'Experience');

/** Every change to the entry around it. */
export function useEntryChanges(): ResumeChange[] {
  const entry = useContext(EntryDiff);
  const changes = useContext(DraftDiff);
  return entry ? changes.filter((change) => change.entryIndex === entry.index && listOf(change.label) === entry.section) : [];
}
/** One of these boxes of the entry around it was changed. */
export const useChanged = (keys: string[]) => useEntryChanges().some(({ label }) => keys.some((key) => label.endsWith(` · ${named(key)}`)));
export const changesWord = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;

/**
 * `of`: the box's key inside an entry ('' for the entry itself), or its label
 * outside one. Without it, all there is to say of the entry.
 */
export function FieldDiff({ of, titled = false }: { of?: string | string[]; titled?: boolean }) {
  const inside = useContext(EntryDiff) !== null;
  const entry = useEntryChanges();
  const all = useContext(DraftDiff);
  const names = of === undefined ? null : [of].flat();
  const changes = inside
    ? entry.filter(({ label }) => !names || names.some((name) => (name ? label.endsWith(` · ${named(name)}`) : !label.includes(' · '))))
    : all.filter((change) => change.entryIndex === undefined && names?.includes(change.label));
  if (!changes.length) return null;
  return (
    <View style={styles.list}>
      {changes.map(({ label, before, after }, at) => {
        const name = label.split(' · ').pop();
        return (
          <View key={at} accessible accessibilityLabel={`${name}. Saved resume: ${before || 'Not listed'}. Current draft: ${after || 'Removed'}`} style={styles.change}>
            {(titled || !names) && <Text style={styles.name}>{name}</Text>}
            <View style={styles.sides}>
              <Side title="Saved resume" sign="−" value={before} none="Not listed" back="#FFF0EF" fore="#923039" />
              <Side title="Current draft" sign="+" value={after} none="Removed" back="#E8F8F0" fore="#106042" />
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Side({ title, sign, value, none, back, fore }: { title: string; sign: string; value: string; none: string; back: string; fore: string }) {
  const color = { color: value ? fore : '#53627A' };
  return (
    <View style={[styles.side, { backgroundColor: value ? back : '#F8FAFC' }]}>
      <Text style={[styles.title, color]}>{value ? `${sign} ${title}` : title}</Text>
      <Text style={[styles.value, color]}>{value || none}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 6 },
  change: { gap: 4 },
  name: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, lineHeight: 18, color: '#0A1931' },
  sides: { flexDirection: 'row', overflow: 'hidden', borderRadius: 10, borderWidth: 1, borderColor: '#E6E3E9' },
  side: { flex: 1, minWidth: 0, paddingHorizontal: 10, paddingVertical: 7 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 11, lineHeight: 16 },
  value: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18 },
});
