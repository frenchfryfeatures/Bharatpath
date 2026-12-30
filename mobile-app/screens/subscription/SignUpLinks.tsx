/**
 * Under the plans during sign-up (2026-12-28). Somebody who has not paid cannot
 * reach Home, so what they may still need is here.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CaretRight } from 'phosphor-react-native';
import { useLogout } from '@/hooks/useLogout';
import { Colors, Radii } from '@/theme/tokens';

export function SignUpLinks() {
  const router = useRouter();
  const logout = useLogout();
  const links: [string, string | null, () => void][] = [
    ['My college is paying', 'Enter their code, or answer their invitation', () => router.push('/college' as any)],
    ['Help and support', null, () => router.push('/support' as any)],
    ['Privacy policy', null, () => router.push('/privacy-policy' as any)],
    ['Delete my account', null, () => router.push({ pathname: '/privacy-policy', params: { section: 'your-data' } } as any)],
    ['Log out', null, () => void logout()],
  ];
  return (
    <View style={styles.card}>
      {links.map(([label, detail, onPress], index) => (
        <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, index > 0 && styles.line, pressed && { opacity: 0.7 }]}>
          <View style={styles.words}>
            <Text style={styles.label}>{label}</Text>
            {detail && <Text style={styles.detail}>{detail}</Text>}
          </View>
          <CaretRight size={16} color={Colors.text.muted} weight="bold" />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: Colors.surface.border, borderRadius: Radii.card, backgroundColor: Colors.surface.card, paddingHorizontal: 16 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  line: { borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  words: { flex: 1, minWidth: 0, gap: 2 },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 21, color: Colors.navy },
  detail: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: Colors.text.muted },
});
