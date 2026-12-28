import React from 'react';
import { View, Text, StyleSheet, Image, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Colors, Layout, Radii, Spacing } from '@/theme/tokens';

interface IntroScreenProps {
  onGetStarted?: () => void;
  onAlreadyHaveAccount?: () => void;
}

export function IntroScreen({ onGetStarted, onAlreadyHaveAccount }: IntroScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // As tall as the picture (3 by 2) at most, and smaller where the words need the room.
  const hero = { flexBasis: height * 0.21, maxHeight: (Math.min(width, Layout.maxContentWidth) - 2 * Spacing.xl) / 1.5 };
  return (
    <View style={styles.screen}>
      <StatusBar style="dark" animated />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.top}>
        {/* Scrolls on a small phone or with large text; the panel below stays. */}
        <ScrollView contentContainerStyle={styles.topContent} alwaysBounceVertical={false} showsVerticalScrollIndicator={false}>
          <Image source={require('../../assets/icons/intro-hero.png')} style={[styles.hero, hero]} resizeMode="contain" accessible={false} />
          <Text accessibilityRole="header" style={styles.title}>Build your career profile</Text>
          <Text style={styles.subtitle}>
            Start with your resume/CV, review your details, and discover opportunities. Scoring starts once you have a plan or a college seat.
          </Text>
        </ScrollView>
      </SafeAreaView>

      <View testID="first-screen-panel" style={[styles.panel, { paddingBottom: Math.max(insets.bottom, Spacing.sm) + Spacing.md }]}>
        <View style={styles.panelContent}>
          <Pressable accessibilityRole="button" accessibilityLabel="Create Account" onPress={onGetStarted}
            style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}>
            <Text style={styles.primaryText}>Create Account</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Have an account? Sign In" onPress={onAlreadyHaveAccount}
            style={({ pressed }) => [styles.signIn, pressed && styles.signInPressed]}>
            <Text style={styles.signInText}>Have an account? <Text style={styles.signInLink}>Sign In</Text></Text>
          </Pressable>
          <Text style={styles.legal}>
            By continuing, you agree to our{' '}
            <Text accessibilityRole="link" onPress={() => router.push('/terms' as any)} style={styles.legalLink}>Terms</Text>
            {' '}and{' '}
            <Text accessibilityRole="link" onPress={() => router.push('/privacy-policy' as any)} style={styles.legalLink}>{'Privacy\u00a0Policy'}</Text>.
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Warmer than the other pages, so the white panel stands out from it.
  screen: { flex: 1, backgroundColor: Colors.surface.tint },
  top: { flex: 1 },
  topContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.base,
  },
  hero: { width: '100%', flexGrow: 1 },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.5,
    color: Colors.navy,
    textAlign: 'center',
    maxWidth: 290,
    marginTop: Spacing.lg,
  },
  subtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 22,
    color: Colors.text.primary,
    textAlign: 'center',
    marginTop: Spacing.sm,
    maxWidth: 320,
  },
  panel: {
    backgroundColor: Colors.surface.card,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    alignItems: 'center',
  },
  panelContent: { width: '100%', maxWidth: Layout.maxContentWidth },
  primary: {
    minHeight: 56,
    paddingVertical: Spacing.md,
    borderRadius: Radii.pill,
    backgroundColor: Colors.indigo,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  primaryText: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 20, color: '#FFFFFF' },
  signIn: { minHeight: 48, marginTop: Spacing.xs, alignItems: 'center', justifyContent: 'center' },
  signInPressed: { opacity: 0.7 },
  signInText: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.text.primary, textAlign: 'center' },
  signInLink: { fontFamily: 'GeneralSans-Semibold', color: Colors.navy, textDecorationLine: 'underline' },
  legal: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 18, color: Colors.text.muted, textAlign: 'center' },
  legalLink: { textDecorationLine: 'underline' },
});
