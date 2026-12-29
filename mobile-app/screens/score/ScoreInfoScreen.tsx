/**
 * "Bharatpath Score details" and "Update your resume" (2026-12-15).
 *
 * The website's two short score pages -- a heading, a note and one button --
 * in the same words (`screens/score/score-view.ts`). They exist to say, kindly
 * and plainly, what the score is not: no breakdown, no points to chase.
 */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Info } from 'phosphor-react-native';
import { TopBar } from '@/components/navigation/TopBar';

export interface ScoreInfoScreenProps {
  /** The top bar's title. */
  title: string;
  heading: string;
  note: string;
  buttonLabel: string;
  /** Filled purple (a way forward) or an outline (a way back). */
  primary?: boolean;
  onButtonPress: () => void;
  onBack: () => void;
}

export function ScoreInfoScreen({
  title,
  heading,
  note,
  buttonLabel,
  primary = false,
  onButtonPress,
  onBack,
}: ScoreInfoScreenProps) {
  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <TopBar title={title} showBack onBackPress={onBack} />
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.heading}>
            {heading}
          </Text>
          <View style={styles.note}>
            <Info size={16} color="#5F4DB2" weight="bold" />
            <Text style={styles.noteText}>{note}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={onButtonPress}
            style={({ pressed }) => [
              styles.button,
              primary ? styles.buttonPrimary : styles.buttonSecondary,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={[styles.buttonText, !primary && styles.buttonTextSecondary]}>{buttonLabel}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFCF7' },
  content: { padding: 20, paddingBottom: 40, gap: 16 },
  heading: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: '#0A1931' },
  note: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: '#F7F4EC',
  },
  noteText: { flex: 1, fontSize: 14, lineHeight: 21, color: '#3A4761' },
  button: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 22,
    paddingVertical: 14,
  },
  buttonPrimary: { backgroundColor: '#5F4DB2' },
  buttonSecondary: { backgroundColor: 'white', borderWidth: 1, borderColor: '#DDD6C7' },
  buttonText: { fontSize: 15, fontWeight: '600', color: 'white' },
  buttonTextSecondary: { color: '#0A1931' },
});
