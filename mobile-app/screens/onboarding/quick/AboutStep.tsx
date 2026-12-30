import React, { useState } from 'react';
import { View } from 'react-native';
import { IndianCityDropdown } from '@/components/inputs/IndianCityDropdown';
import { Chip } from '@/components/ui/Chip';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import type { CareerRecords } from '@/utils/careerRecords';
import { nameProblem } from '@/utils/fullName';
import { Labelled, QuickPage, TextBox, styles } from './QuickParts';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

export interface StepProps {
  content: ResumeBuilderContent;
  /** What their jobs and courses hold beside the resume. */
  records?: CareerRecords;
  patch: (values: Partial<ResumeBuilderContent>, records?: CareerRecords) => void;
  onBack: () => void;
  onNext: () => void;
  notSaved: boolean;
}

export function AboutStep({ content, patch, onBack, onNext, notSaved }: StepProps) {
  const [tried, setTried] = useState(false);
  const name = content.full_name ?? '';
  const problem = name.trim() ? nameProblem(name) : 'Enter your full name.';
  return (
    <QuickPage step={1} title="Let’s start with you" subtitle="This goes at the top of your resume." onBack={onBack} notSaved={notSaved}
      onContinue={() => (problem ? setTried(true) : onNext())}>
      <TextBox label="Full name" value={name} onChangeText={(full_name) => patch({ full_name })} error={tried && problem ? problem : undefined}
        placeholder="e.g. Priya Sharma" autoCapitalize="words" autoCorrect={false} autoComplete="name" textContentType="name" maxLength={200} />
      <Labelled label="Where are you based? (optional)">
        <IndianCityDropdown value={content.location ?? ''} onChange={(location) => patch({ location })} placeholder="Search a city" modalTitle="Your city" allowCustom />
        <View style={styles.chips}>
          {CITIES.map((city) => <Chip key={city} label={city} selected={content.location === city} onPress={() => patch({ location: city })} />)}
        </View>
      </Labelled>
    </QuickPage>
  );
}
