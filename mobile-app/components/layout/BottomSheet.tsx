/**
 * What comes up from the bottom of the screen: it slides up over the page while
 * the page dims, and slides down again before it goes. Every such panel is this
 * one (`tests/bottom-sheet.cjs`), so they all move alike.
 *
 * Keep it mounted and change `visible`: a sheet that is taken away has no time to
 * leave. What must wait until it has gone, such as another popup, goes in `onClosed`.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, Platform, Pressable, StyleSheet, View, useWindowDimensions, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Not React Native's own: in a popup's separate Android window its padding sat a
// navigation bar's height too high once the keyboard had closed (2026-11-30).
import { KeyboardAvoidingView, KeyboardProvider } from 'react-native-keyboard-controller';
import { AppModal } from '@/components/layout/AppModal';
import { useReducedMotion } from '@/hooks/useReducedMotion';

const IN_MS = 320;
const OUT_MS = 230;
/** The keyboard closes with the sheet. Gone first, the sheet would leave what is under it lifted. */
const KEYBOARD_MS = 100;
/** Under the last line, where the phone has no bar of its own. */
const ROOM = 12;

export interface BottomSheetProps {
  visible: boolean;
  /** Pressed outside it, or the phone's own Back. */
  onClose: () => void;
  /** It has slid away. */
  onClosed?: () => void;
  /** It holds a box to type in, so it stays above the keyboard. */
  typing?: boolean;
  maxHeight?: DimensionValue;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export function BottomSheet({ visible, onClose, onClosed, typing = false, maxHeight = '88%', style, children }: BottomSheetProps) {
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  const shift = useRef(new Animated.Value(height)).current;
  const dim = useRef(new Animated.Value(0)).current;
  /** Its own height, and whether its window is up: it starts to move once both are known. */
  const tall = useRef(0);
  const shown = useRef(false);
  const entered = useRef(false);
  const latest = useRef({ visible, onClosed });
  latest.current = { visible, onClosed };

  const move = useCallback((to: number, dimTo: number, entering: boolean) => {
    const timing = { duration: entering ? IN_MS : OUT_MS, easing: entering ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic), useNativeDriver: true };
    if (still && entering) shift.setValue(to);
    Animated.parallel([
      ...(still ? [] : [Animated.timing(shift, { toValue: to, ...timing })]),
      Animated.timing(dim, { toValue: dimTo, ...timing }),
    ]).start();
  }, [dim, shift, still]);

  const enter = () => {
    if (entered.current || !tall.current || !shown.current || !latest.current.visible) return;
    entered.current = true;
    shift.setValue(tall.current);
    move(0, 1, true);
  };

  useEffect(() => {
    if (!mounted) return;
    if (visible) {
      if (entered.current) move(0, 1, true); // Opened again on its way out.
      return;
    }
    Keyboard.dismiss();
    // The keyboard goes with it, and a sheet it had made smaller grows back on the way.
    move(typing ? height : tall.current || height, 0, false);
    // A clock and not the animation's own end, which does not come while the app is behind another.
    const timer = setTimeout(() => {
      entered.current = shown.current = false;
      tall.current = 0;
      shift.setValue(height);
      setMounted(false);
      latest.current.onClosed?.();
    }, OUT_MS + (typing ? KEYBOARD_MS : 0));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a turn of the phone or a new setting does not open or close it
  }, [visible, mounted]);

  const inside = (
    <>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
      <Animated.View
        accessibilityViewIsModal
        onLayout={({ nativeEvent }) => { tall.current = nativeEvent.layout.height; enter(); }}
        style={[styles.sheet, { maxHeight, opacity: still ? dim : 1, transform: [{ translateY: shift }] }, style]}
      >
        <View style={styles.handle} />
        {children}
        <AboveTheBar />
      </Animated.View>
    </>
  );
  return (
    <AppModal visible={mounted} transparent animationType="none" underBar onRequestClose={onClose} onShow={() => { shown.current = true; enter(); }}>
      <View style={styles.fill} pointerEvents={visible ? 'auto' : 'none'}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, { opacity: dim }]} />
        {typing ? (
          <KeyboardProvider statusBarTranslucent={Platform.OS === 'android'} navigationBarTranslucent={Platform.OS === 'android'} preload={false}>
            <AboveTheKeyboard>{inside}</AboveTheKeyboard>
          </KeyboardProvider>
        ) : <View style={styles.page}>{inside}</View>}
      </View>
    </AppModal>
  );
}

/** The room under a sheet's words, which goes on behind the phone's own bar. */
function useBarRoom() {
  const { bottom } = useSafeAreaInsets();
  // Android can answer 0 when the app comes back to an open popup.
  const seen = useRef(bottom);
  seen.current = Math.max(seen.current, bottom);
  return Math.max(seen.current, ROOM);
}

function AboveTheBar() {
  return <View style={{ height: useBarRoom() }} />;
}

/** The keyboard covers the bar, and the room kept for it: left in, it was a blank strip above the keys. */
function AboveTheKeyboard({ children }: { children: React.ReactNode }) {
  return <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={ROOM - useBarRoom()} style={styles.page}>{children}</KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrim: { backgroundColor: 'rgba(10, 25, 49, 0.45)' },
  page: { flex: 1, justifyContent: 'flex-end', paddingTop: 16 },
  sheet: { flexShrink: 1, backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#DDD6C7', alignSelf: 'center', marginTop: 10, marginBottom: 6 },
});
