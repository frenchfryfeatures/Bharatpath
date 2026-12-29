import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, Switch, StyleSheet } from 'react-native';
import { Check, ImageSquare } from 'phosphor-react-native';
import { ProfilePhotoModal } from '@/components/profile/ProfilePhotoModal';
import { FieldDiff } from '@/components/resume-builder/DraftChanges';
import type { ResumeAccentInfo, ResumeFontInfo, ResumeStyle, ResumeTemplateInfo } from '@/services/api/resumeBuilder';

/**
 * The resume's look: font, accent colour and the photo switch. `null` font or
 * accent means the template's own. The photo is off unless the candidate
 * turns it on, and it is printed only in the resume itself -- never on a card
 * or a list.
 */
export function ResumeStylePanel({ template, fonts, accents, style, photoAvailable, candidateName, disabled, onChange, onPhotoChanged }: {
  template?: ResumeTemplateInfo;
  fonts: ResumeFontInfo[];
  accents: ResumeAccentInfo[];
  style: ResumeStyle;
  photoAvailable: boolean;
  candidateName?: string;
  disabled?: boolean;
  onChange: (style: ResumeStyle) => void;
  onPhotoChanged: (available: boolean) => void;
}) {
  const [photoModal, setPhotoModal] = useState(false);
  const photoSupported = template?.supports_photo ?? true;
  const initials = (candidateName || 'C').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || 'C';
  const fontGroups = [
    { title: 'Sans serif', fonts: fonts.filter(font => font.category !== 'serif') },
    { title: 'Serif', fonts: fonts.filter(font => font.category === 'serif') },
  ].filter(group => group.fonts.length);
  return <View style={styles.wrap}>
    <Text accessibilityRole="header" style={styles.title}>Font</Text>
    <View style={styles.row}>
      <Chip label={template?.font ? `Template default (${template.font})` : 'Template default'} selected={style.font === null} disabled={disabled} onPress={() => onChange({ ...style, font: null })} />
    </View>
    {fontGroups.map(group => <React.Fragment key={group.title}>
      <Text style={styles.muted}>{group.title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {group.fonts.map(font => <Chip key={font.family} label={font.family} selected={style.font === font.family} disabled={disabled} onPress={() => onChange({ ...style, font: font.family })} />)}
      </ScrollView>
    </React.Fragment>)}
    <FieldDiff of="Font" />

    <Text accessibilityRole="header" style={styles.title}>Accent colour</Text>
    <View style={[styles.row, styles.wrapRow]}>
      <Chip label="Template default" selected={style.accent === null} disabled={disabled} onPress={() => onChange({ ...style, accent: null })} />
      {accents.map(accent => {
        const selected = style.accent === accent.key;
        return <Pressable key={accent.key} accessibilityRole="radio" accessibilityLabel={accent.name} accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={() => onChange({ ...style, accent: accent.key })} style={[styles.swatchRing, selected && styles.swatchRingSelected]}>
          <View style={[styles.swatch, { backgroundColor: accent.hex }]}>{selected && <Check size={14} color="#fff" weight="bold" />}</View>
        </Pressable>;
      })}
    </View>
    <FieldDiff of="Colour" />

    <View style={styles.photo}>
      <View style={styles.photoRow}>
        <ImageSquare size={20} color="#5F4DB2" />
        <Text style={styles.photoLabel}>Show my profile photo on this resume</Text>
        <Switch
          accessibilityLabel="Show my profile photo on this resume"
          value={style.show_photo}
          disabled={disabled || !photoSupported || (!photoAvailable && !style.show_photo)}
          onValueChange={value => onChange({ ...style, show_photo: value })}
          trackColor={{ true: '#5F4DB2', false: '#D6D0C4' }}
          thumbColor="#fff"
        />
      </View>
      <Text style={styles.muted}>Optional. Your photo is printed only in this resume, and only if you switch it on.{photoAvailable && style.show_photo ? ' Employers see it when they open your resume.' : ''}</Text>
      {!photoAvailable && <Pressable accessibilityRole="button" disabled={disabled} onPress={() => setPhotoModal(true)} style={styles.link}><Text style={styles.linkText}>Add a profile photo</Text></Pressable>}
      <FieldDiff of="Photo" />
    </View>
    <ProfilePhotoModal visible={photoModal} onClose={() => setPhotoModal(false)} candidateName={candidateName || 'Candidate'} initials={initials} onPhotoUpdated={url => onPhotoChanged(Boolean(url))} />
  </View>;
}

function Chip({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={onPress} style={[styles.chip, selected && styles.chipSelected]}>
    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, gap: 10 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, color: '#0A1931', marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrapRow: { flexWrap: 'wrap' },
  chip: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: '#DDD6C7', backgroundColor: '#fff', justifyContent: 'center' },
  chipSelected: { borderColor: '#5F4DB2', backgroundColor: '#F1EAF7' },
  chipText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, color: '#3A4761' },
  chipTextSelected: { color: '#5F4DB2' },
  swatchRing: { padding: 3, borderRadius: 20, borderWidth: 2, borderColor: 'transparent' },
  swatchRingSelected: { borderColor: '#5F4DB2' },
  swatch: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  photo: { marginTop: 6, gap: 6, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#EFE9DC', backgroundColor: '#FFFCF7' },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  photoLabel: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, color: '#3A4761' },
  muted: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#5F6B80' },
  link: { paddingVertical: 6, alignSelf: 'flex-start' },
  linkText: { fontFamily: 'GeneralSans-Medium', fontSize: 14, color: '#5F4DB2' },
});
