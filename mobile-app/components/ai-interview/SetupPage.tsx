/** A page before an employer's interview: what to read, and what to do next
 * within reach of a thumb. */
import React, { useEffect } from 'react';
import { BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft } from 'phosphor-react-native';
import { Colors } from '@/theme/tokens';

export function SetupPage({ onBack, footer, refresh, swipeBack = false, children }: {
  onBack: () => void;
  /** Going back leaves the screen, rather than a step of it. */
  swipeBack?: boolean;
  footer?: React.ReactNode;
  refresh?: { refreshing: boolean; onRefresh: () => void };
  children: React.ReactNode;
}) {
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack]);
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safe}>
      <Stack.Screen options={{ gestureEnabled: swipeBack }} />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.page}
        refreshControl={refresh ? (
          <RefreshControl {...refresh} tintColor={Colors.brandAccent} colors={[Colors.brandAccent]} />
        ) : undefined}
      >
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.back} onPress={onBack} hitSlop={8}>
          <ArrowLeft size={18} color={Colors.navy} weight="bold" />
        </Pressable>
        {children}
      </ScrollView>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </SafeAreaView>
  );
}

export function Points({ lines }: { lines: string[] }) {
  return (
    <View style={styles.points}>
      {lines.map((line) => (
        <View key={line} style={styles.point}>
          <View style={styles.dot} />
          <Text style={styles.line}>{line}</Text>
        </View>
      ))}
    </View>
  );
}

export function SetupButton({ label, onPress, quiet = false }: { label: string; onPress: () => void; quiet?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, quiet && styles.quiet, pressed && styles.pressed]}
    >
      <Text style={[styles.label, quiet && styles.quietLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.surface.card },
  scroll: { flex: 1 },
  page: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 10, paddingBottom: 28, gap: 18 },
  back: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: Colors.surface.border,
  },
  footer: {
    width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 16, paddingBottom: 12, gap: 4,
    borderTopWidth: 1, borderTopColor: Colors.surface.hairline,
  },
  points: { gap: 12 },
  point: { flexDirection: 'row', gap: 12 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 8, backgroundColor: Colors.brandAccent },
  line: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 23, color: Colors.text.primary },
  button: {
    minHeight: 50, borderRadius: 25, paddingHorizontal: 20, paddingVertical: 12,
    alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.button.primaryBg,
  },
  quiet: { backgroundColor: 'transparent' },
  pressed: { opacity: 0.8 },
  label: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: Colors.button.primaryText },
  quietLabel: { color: Colors.brandAccent },
});
