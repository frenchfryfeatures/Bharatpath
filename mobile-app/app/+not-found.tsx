import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Text } from '@/components/AppText';
import { PrimaryButton } from '@/components/buttons/PrimaryButton';
import { Colors, Typography } from '@/theme/tokens';

/** Where an old or mistyped link lands. */
export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <View style={styles.page}>
      <Text accessibilityRole="header" style={styles.title}>We can’t find that page</Text>
      <Text style={styles.body}>The link may be old, or part of it may be missing.</Text>
      <PrimaryButton label="Go to Home" onPress={() => router.replace('/')} style={styles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#FFFCF7' },
  title: { ...Typography.screenTitle, color: Colors.navy },
  body: { ...Typography.body, color: Colors.text.muted, marginTop: 8 },
  button: { marginTop: 24 },
});
