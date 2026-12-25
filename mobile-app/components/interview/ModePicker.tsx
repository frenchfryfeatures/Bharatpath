/** Choosing a format comes before the device check, including for paid sessions. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckCircle, CircleIcon, Microphone, VideoCamera } from 'phosphor-react-native';
import type { InterviewMode } from '@/services/api/interview';

export interface ModeChoice {
  mode: InterviewMode;
  price: string;
  disabled: boolean;
}

const COPY = {
  AUDIO: { icon: Microphone, title: 'Audio interview', body: 'Use your microphone and get feedback on your answers.' },
  VIDEO: { icon: VideoCamera, title: 'Video interview', body: 'Use your camera and microphone. Get feedback on your answers, framing and eye contact. Ages 18+.' },
} as const;

export function ModePicker({ choices, value, busy, onChange }: {
  choices: ModeChoice[];
  value: InterviewMode | null;
  busy: boolean;
  onChange: (mode: InterviewMode) => void;
}) {
  return (
    <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel="Interview format">
      <Text style={styles.heading} accessibilityRole="header">Choose your interview</Text>
      {choices.map(({ mode, price, disabled }) => {
        const { icon: Icon, title, body } = COPY[mode];
        const chosen = mode === value;
        const status = disabled ? 'Currently unavailable' : price;
        return (
          <Pressable key={mode} onPress={() => onChange(mode)} accessibilityRole="radio"
            disabled={disabled || busy} accessibilityState={{ checked: chosen, disabled: disabled || busy }}
            accessibilityLabel={`${title}, ${status}. ${body}`}
            style={({ pressed }) => [styles.card, disabled && styles.unavailable, (chosen || pressed) && styles.chosen]}>
            <View style={[styles.icon, chosen && styles.activeIcon]}>
              <Icon size={22} color={chosen ? '#FFFFFF' : '#5F4DB2'} weight="duotone" />
            </View>
            <View style={styles.content}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.body}>{body}</Text>
              <Text style={[styles.price, disabled && styles.body]}>{status}</Text>
            </View>
            {chosen ? <CheckCircle size={22} color="#5F4DB2" weight="fill" /> : (
              <CircleIcon size={22} color={disabled ? '#CBC5BC' : '#737E90'} />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 21, lineHeight: 28, color: '#0A1931', marginTop: 6 },
  card: { flexDirection: 'row', padding: 15, gap: 12, borderRadius: 18, borderWidth: 1.5, borderColor: '#E7E0D4', backgroundColor: '#FFFFFF' },
  chosen: { borderColor: '#5F4DB2', backgroundColor: '#F8F6FF' },
  unavailable: { backgroundColor: '#F6F4EF' },
  icon: { height: 40, width: 40, borderRadius: 12, backgroundColor: '#F1EAF7', alignItems: 'center', justifyContent: 'center' },
  activeIcon: { backgroundColor: '#5F4DB2' },
  content: { flex: 1, gap: 5 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 23, color: '#0A1931' },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: '#5F6B80' },
  price: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: '#4A3E8F', marginTop: 3 },
});
