/** The small heading of one part of a resume: the same on "Your details" and inside the editor. */
import React, { createContext } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Briefcase, Certificate, ClipboardText, FileText, Folder, Globe, GraduationCap, Heart, Link, Trophy, User, Wrench } from 'phosphor-react-native';

const ICONS: Record<string, React.ElementType> = {
  basics: User, summary: FileText, jobs: Briefcase, job: Briefcase, experience: Briefcase, internships: Briefcase, projects: Folder, education: GraduationCap,
  skills: Wrench, certifications: Certificate, languages: Globe, achievements: Trophy, interests: Heart, links: Link, 'other links': Link,
};
/** On in the editor: its lists are headed as "Your details" heads them. */
export const DetailHeads = createContext(false);

export function DetailHead({ title, children }: { title: string; children?: React.ReactNode }) {
  const Icon = ICONS[title.toLowerCase()] ?? ClipboardText;
  return (
    <View style={styles.row}>
      <Icon size={16} color="#5F6B80" weight="bold" />
      <Text accessibilityRole="header" accessibilityLabel={title} style={styles.title}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: 'GeneralSans-Bold', fontSize: 12, lineHeight: 16, letterSpacing: 1.2, color: '#5F6B80' },
});
