import React, { useState } from 'react';
import { View } from 'react-native';
import { SecondaryButton } from '@/components/buttons/SecondaryButton';
import { SkillSuggestions } from '@/components/resume-builder/SkillSuggestions';
import { Chip } from '@/components/ui/Chip';
import type { StepProps } from './AboutStep';
import { FieldError, Labelled, QuickPage, TextBox, styles } from './QuickParts';

const ENOUGH = 3;

export function SkillsStep({ content, patch, suggested, busy, onBack, onNext, notSaved }: StepProps & { suggested: string[]; busy: boolean }) {
  const skills = content.skills ?? [];
  const [typed, setTyped] = useState('');
  const [tried, setTried] = useState(false);
  const has = (name: string) => skills.some((skill) => skill.toLowerCase() === name.toLowerCase());
  const withTyped = (text: string) => text.split(',').map((name) => name.trim()).filter(Boolean)
    .reduce((all, name) => (all.some((skill) => skill.toLowerCase() === name.toLowerCase()) ? all : [...all, name]), skills);
  const add = (text: string) => { const next = withTyped(text); if (next.length !== skills.length) patch({ skills: next }); setTyped(''); };
  const offered = suggested.filter((name) => !has(name));
  const finish = () => {
    const next = withTyped(typed);
    add(typed);
    if (next.length < ENOUGH) { setTried(true); return; }
    onNext();
  };
  const left = ENOUGH - skills.length;
  return (
    <QuickPage step={5} title="Pick your skills" subtitle="Add at least 3 skills. Employers search by them." onBack={onBack} onContinue={finish}
      continueLabel="Create my resume" busy={busy} notSaved={notSaved}>
      {skills.length > 0 && <Labelled label="Your skills">
        <View style={styles.chips}>
          {skills.map((name) => <Chip key={name} label={name} selected sign="remove" accessibilityLabel={`Remove ${name}`} onPress={() => patch({ skills: skills.filter((skill) => skill !== name) })} />)}
        </View>
      </Labelled>}
      {offered.length > 0 && <Labelled label="Suggested from your work">
        <View style={styles.chips}>
          {offered.map((name) => <Chip key={name} label={name} sign="add" accessibilityLabel={`Choose ${name}`} onPress={() => add(name)} />)}
        </View>
      </Labelled>}
      <TextBox label="Add a skill" value={typed} onChangeText={setTyped} placeholder="e.g. MS Excel" returnKeyType="done" submitBehavior="submit" onSubmitEditing={() => add(typed)} />
      <SkillSuggestions typed={typed} exclude={skills} onPick={add} />
      <SecondaryButton label="Add" onPress={() => add(typed)} disabled={!typed.trim()} />
      <FieldError>{tried && left > 0 ? `Add ${left} more to go on.` : undefined}</FieldError>
    </QuickPage>
  );
}
