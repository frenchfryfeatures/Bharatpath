import React, { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import type { ResumeChange } from '@/services/profile/draftChanges';

function DiffValue({
  value,
  draft = false,
}: {
  value: string;
  draft?: boolean;
}) {
  return (
    <View
      style={[
        s.cell,
        !!value && { backgroundColor: draft ? '#E8F8F0' : '#FFF0EF' },
      ]}
    >
      <Text
        style={[
          s.value,
          { color: !value ? '#53627A' : draft ? '#106042' : '#9E3036' },
        ]}
      >
        {value ? (draft ? '+ ' : '− ') + value : draft ? 'Removed' : 'Not listed'}
      </Text>
    </View>
  );
}
export function DraftChanges({ changes }: { changes: ResumeChange[] | null }) {
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  if (!changes?.length)
    return (
      <Text style={s.note}>
        {changes
          ? 'Your draft matches your saved resume.'
          : 'Saved resume details are unavailable for comparison.'}
      </Text>
    );
  return (
    <View style={s.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={s.top}
      >
        <Text style={s.title}>Draft changes ({changes.length})</Text>
        <Text style={s.action}>{open ? 'Hide' : 'Show'}</Text>
      </Pressable>
      {open && (
        <>
          <Text style={s.note}>
            Includes details filled from your profile and the selected template.
          </Text>
          <View style={s.row}>
            <Text style={[s.cell, s.label]}>Saved resume</Text>
            <Text style={[s.cell, s.label]}>Current draft</Text>
          </View>
          {(all ? changes : changes.slice(0, 4)).map(
            ({ label, context, before, after }, i) => (
              <View
                key={i}
                accessible
                accessibilityLabel={[
                  label,
                  context,
                  'Saved resume',
                  before || 'Not listed',
                  'Current draft',
                  after || 'Removed',
                ]
                  .filter(Boolean)
                  .join('. ')}
              >
                <View style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={s.label}>{label}</Text>
                  {!!context && <Text style={s.value}>{context}</Text>}
                </View>
                <View style={s.row}>
                  <DiffValue value={before} />
                  <DiffValue value={after} draft />
                </View>
              </View>
            ),
          )}
          {changes.length > 4 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: all }}
              onPress={() => setAll(!all)}
              style={{ padding: 14, alignItems: 'center' }}
            >
              <Text style={s.action}>
                {all
                  ? 'Show fewer changes'
                  : 'Show all ' + changes.length + ' changes'}
              </Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    overflow: 'hidden',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DDD6EF',
    backgroundColor: '#fff',
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 14,
  },
  title: {
    flexShrink: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    color: '#0A1931',
  },
  action: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#5944AC',
  },
  note: {
    fontSize: 12,
    lineHeight: 18,
    color: '#53627A',
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  row: {
    flexDirection: 'row',
    gap: 1,
    backgroundColor: '#E5E1EC',
    borderColor: '#E5E1EC',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cell: { flex: 1, backgroundColor: '#fff', padding: 10 },
  label: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    lineHeight: 18,
    color: '#364560',
  },
  value: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 19,
    color: '#364560',
  },
});
