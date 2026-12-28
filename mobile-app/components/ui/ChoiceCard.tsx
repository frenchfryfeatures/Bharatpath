import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckCircle } from 'phosphor-react-native';
import { Colors, Radii } from '@/theme/tokens';

/** One of two answers big enough to explain itself. */
export function ChoiceCard({ title, detail, picture, selected, onPress }: {
  title: string;
  detail: string;
  picture: React.ReactNode;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected, checked: selected }} accessibilityLabel={`${title}. ${detail}`}
      onPress={onPress} style={({ pressed }) => [styles.card, selected && styles.selected, pressed && styles.pressed]}>
      <View style={styles.picture}>{picture}</View>
      <View style={styles.words}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <CheckCircle size={24} weight={selected ? 'fill' : 'regular'} color={selected ? Colors.brandAccent : Colors.surface.borderSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: Radii.card, borderWidth: 1.5, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card },
  selected: { borderColor: Colors.brandAccent, backgroundColor: Colors.indigoSemantic.bg },
  pressed: { opacity: 0.9 },
  picture: { width: 72, height: 64, flexShrink: 0 },
  words: { flex: 1, minWidth: 0, gap: 4 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 23, color: Colors.navy },
  detail: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Colors.text.muted },
});
