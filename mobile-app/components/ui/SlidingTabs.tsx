/** A few views of one page, side by side. The highlight slides to the one they choose. */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { Colors, Radii } from '@/theme/tokens';

const SLIDE_MS = 260;

export function SlidingTabs<Key extends string>({ label, options, selected, onChange, disabled, scrolls = false }: {
  label: string;
  /** `count`: how many they have added there. `needed`: how many answers it still lacks. */
  options: readonly { key: Key; label: string; count?: number; needed?: number }[];
  selected: Key;
  onChange: (key: Key) => void;
  /** While the page is saving: a press would move the highlight and not the page. */
  disabled?: boolean;
  /** For four or more: each keeps the room its word needs, and the row moves sideways when they do not all fit. */
  scrolls?: boolean;
}) {
  const still = useReducedMotion();
  const index = Math.max(0, options.findIndex((option) => option.key === selected));
  const place = useRef(new Animated.Value(index)).current;
  const going = useRef(index);
  const [width, setWidth] = useState(0);
  const [places, setPlaces] = useState<Record<number, { x: number; width: number }>>({});
  const slide = (to: number) => {
    if (going.current === to) return;
    going.current = to;
    Animated.timing(place, { toValue: to, duration: still ? 0 : SLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: !scrolls }).start();
  };
  // The page chooses one too, to show what is missing.
  useEffect(() => { slide(index); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const part = scrolls ? 0 : width / options.length;
  const measured = scrolls && options.every((_, at) => places[at]);
  const steps = options.map((_, at) => at);
  const along = (of: 'x' | 'width') => place.interpolate({ inputRange: steps, outputRange: steps.map((at) => places[at][of]) });
  // The one they are on is in the middle, so the next on either side can be seen.
  const scroller = useRef<ScrollView>(null);
  const [seen, setSeen] = useState(0);
  const shown = useRef(false);
  const at = places[index];
  useEffect(() => {
    if (!measured || !seen) return;
    scroller.current?.scrollTo?.({ x: Math.max(0, at.x + at.width / 2 - seen / 2), animated: shown.current && !still });
    shown.current = true;
  }, [measured, seen, at?.x, at?.width]); // eslint-disable-line react-hooks/exhaustive-deps
  const row = (
      <View style={[styles.row, scrolls && styles.wide]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {part > 0 && <Animated.View pointerEvents="none" style={[styles.thumb, styles.highlight, { width: part, transform: [{ translateX: place.interpolate({ inputRange: [0, 1], outputRange: [0, part] }) }] }]} />}
        {measured && <Animated.View pointerEvents="none" style={[styles.thumb, styles.highlight, { left: along('x'), width: along('width') }]} />}
        {options.map((option, at) => (
          <Pressable key={option.key} disabled={disabled} accessibilityRole="tab" accessibilityState={{ selected: at === index }}
            accessibilityLabel={option.needed ? `${option.label}, ${option.needed} needed` : option.count ? `${option.label}, ${option.count} added` : option.label}
            hitSlop={{ top: 5, bottom: 5 }}
            // It moves at once: the boxes of the next tab take a moment to draw.
            onPress={() => { if (at === index) return; slide(at); onChange(option.key); }}
            onLayout={scrolls ? ({ nativeEvent: { layout } }) => setPlaces((now) => (now[at]?.x === layout.x && now[at].width === layout.width ? now : { ...now, [at]: { x: layout.x, width: layout.width } })) : undefined}
            style={[scrolls ? styles.free : styles.tab, !part && !measured && at === index && styles.highlight]}>
            <Text numberOfLines={1} adjustsFontSizeToFit={!scrolls} minimumFontScale={0.75} style={[styles.text, at === index && styles.chosen]}>
              {option.label}{option.count ? <Text style={styles.count}>{` ${option.count}`}</Text> : null}
            </Text>
            {!!option.needed && <View style={[styles.dot, scrolls && styles.dotFree]} />}
          </Pressable>
        ))}
      </View>
  );
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.track, scrolls && styles.clipped]}>
      {scrolls ? (
        <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.whole} onLayout={(event) => setSeen(event.nativeEvent.layout.width)}>
          {row}
        </ScrollView>
      ) : row}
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
  // No `flex` here: a phone would make them equally wide again, whatever the word.
  free: { flexGrow: 1, minHeight: 34, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  clipped: { overflow: 'hidden' },
  whole: { flexGrow: 1 },
  wide: { flexGrow: 1 },
  // Over the corner, so that it takes no room from the name.
  dot: { position: 'absolute', top: 4, right: 8, width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.amber.fg },
  dotFree: { right: 9 },
  text: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.text.muted, textAlign: 'center' },
  chosen: { color: Colors.brandAccent },
  count: { fontFamily: 'GeneralSans-Medium', fontSize: 13 },
});
