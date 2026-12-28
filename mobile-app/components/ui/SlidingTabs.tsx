/** A few views of one page, side by side. The highlight slides to the one they choose. */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { Colors, Radii } from '@/theme/tokens';

const SLIDE_MS = 260;

export function SlidingTabs<Key extends string>({ label, options, selected, onChange, disabled }: {
  label: string;
  /** `count`: how many they have added there. `needed`: how many answers it still lacks. */
  options: readonly { key: Key; label: string; count?: number; needed?: number }[];
  selected: Key;
  onChange: (key: Key) => void;
  /** While the page is saving: a press would move the highlight and not the page. */
  disabled?: boolean;
}) {
  const still = useReducedMotion();
  const index = Math.max(0, options.findIndex((option) => option.key === selected));
  const place = useRef(new Animated.Value(index)).current;
  const going = useRef(index);
  const [width, setWidth] = useState(0);
  const slide = (to: number) => {
    if (going.current === to) return;
    going.current = to;
    Animated.timing(place, { toValue: to, duration: still ? 0 : SLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };
  // The page chooses one too, to show what is missing.
  useEffect(() => { slide(index); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const part = width / options.length;
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.track}>
      <View style={styles.row} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {part > 0 && <Animated.View pointerEvents="none" style={[styles.thumb, styles.highlight, { width: part, transform: [{ translateX: place.interpolate({ inputRange: [0, 1], outputRange: [0, part] }) }] }]} />}
        {options.map((option, at) => (
          <Pressable key={option.key} disabled={disabled} accessibilityRole="tab" accessibilityState={{ selected: at === index }}
            accessibilityLabel={option.needed ? `${option.label}, ${option.needed} needed` : option.count ? `${option.label}, ${option.count} added` : option.label}
            hitSlop={{ top: 5, bottom: 5 }}
            // It moves at once: the boxes of the next tab take a moment to draw.
            onPress={() => { if (at === index) return; slide(at); onChange(option.key); }}
            style={[styles.tab, !part && at === index && styles.highlight]}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.text, at === index && styles.chosen]}>
              {option.label}{option.count ? <Text style={styles.count}>{` ${option.count}`}</Text> : null}
            </Text>
            {!!option.needed && <View style={styles.dot} />}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { padding: 3, borderRadius: Radii.pill, backgroundColor: Colors.surface.tint, borderWidth: 1, borderColor: Colors.surface.border },
  row: { flexDirection: 'row' },
  // A line and not a shadow: on Android a raised one is drawn over the words.
  highlight: { backgroundColor: Colors.surface.card, borderRadius: Radii.pill, borderWidth: 1, borderColor: Colors.surface.borderSecondary },
  thumb: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  tab: { flex: 1, minHeight: 34, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  // Over the corner, so that it takes no room from the name.
  dot: { position: 'absolute', top: 4, right: 8, width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.amber.fg },
  text: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.text.muted, textAlign: 'center' },
  chosen: { color: Colors.brandAccent },
  count: { fontFamily: 'GeneralSans-Medium', fontSize: 13 },
});
