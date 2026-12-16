import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Plus } from 'phosphor-react-native';
import { suggestResumeSkills } from '@/services/api/resumeBuilder';

/**
 * Skill names matching the part being typed, as chips to tap (2026-12-12).
 * Suggestions only: anything typed can still be added.
 */
export function SkillSuggestions({ typed, exclude, onPick }: {
  typed: string;
  exclude: string[];
  onPick: (name: string) => void;
}) {
  const query = typed.trim();
  const [found, setFound] = useState<string[]>([]);
  useEffect(() => {
    if (query.length < 2) {
      setFound([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      // Offline or refused: no suggestions, and the box still takes what is typed.
      suggestResumeSkills(query).then(names => { if (active) setFound(names); }, () => { if (active) setFound([]); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);
  const taken = new Set(exclude.map(name => name.trim().toLowerCase()));
  const names = query.length < 2 ? [] : found.filter(name => !taken.has(name.toLowerCase()));
  if (!names.length) return null;
  return <View style={styles.row}>
    {names.map(name => <Pressable key={name} accessibilityRole="button" accessibilityLabel={`Add suggested skill ${name}`} onPress={() => onPick(name)} style={styles.chip}>
      <Plus size={13} color="#4A3E8F" /><Text style={styles.text}>{name}</Text>
    </Pressable>)}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: '#D4C7F5', borderRadius: 999, backgroundColor: '#FFFFFF', paddingHorizontal: 11, paddingVertical: 7 },
  text: { fontFamily: 'GeneralSans-Medium', fontSize: 13, color: '#4A3E8F' },
});
