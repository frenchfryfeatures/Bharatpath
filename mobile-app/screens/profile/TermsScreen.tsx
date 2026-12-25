import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft } from 'phosphor-react-native';
import { TERMS, TERMS_UPDATED } from '@/utils/termsOfUse';

export function TermsScreen({ onBack }: { onBack: () => void }) {
  return <SafeAreaView style={styles.screen} edges={['top']}>
    <View style={styles.header}>
      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}><ArrowLeft size={22} color="#0A1931" /></Pressable>
      <Text accessibilityRole="header" style={styles.title}>Terms of use</Text>
    </View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.date}>Last updated: {TERMS_UPDATED}</Text>
      {TERMS.map(section => <View key={section.title} style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>{section.title}</Text>
        {section.text.map(text => <Text key={text} style={styles.body}>{text}</Text>)}
      </View>)}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFCF7' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, gap: 12, borderBottomWidth: 1, borderBottomColor: '#E7E0D4' },
  back: { minWidth: 40, minHeight: 44, justifyContent: 'center' },
  title: { flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: '#0A1931' },
  content: { padding: 20, gap: 24, paddingBottom: 32 },
  date: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 20, color: '#5F6B80' },
  section: { gap: 8 },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 24, color: '#0A1931' },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 22, color: '#5F6B80' },
});
