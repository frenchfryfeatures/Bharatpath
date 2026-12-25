/** Whether the microphone hears the student: rings that open with their voice. */
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

const QUIET_DB = -60;
const LOUD_DB = -18;
const LOOK_MS = 100;
const REACH = [0.55, 0.28];

export function VoiceRings({ level, size, children }: {
  /** How loud it is now, in dB, or nothing when it cannot be told. */
  level: () => number | undefined;
  size: number;
  children: React.ReactNode;
}) {
  const voice = useRef(new Animated.Value(0)).current;
  const latest = useRef(level);
  latest.current = level;
  useEffect(() => {
    const looking = setInterval(() => {
      const db = latest.current() ?? QUIET_DB;
      const toValue = Math.min(1, Math.max(0, (db - QUIET_DB) / (LOUD_DB - QUIET_DB)));
      Animated.timing(voice, { toValue, duration: LOOK_MS * 1.6, useNativeDriver: true }).start();
    }, LOOK_MS);
    return () => clearInterval(looking);
  }, [voice]);
  const circle = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[styles.rings, circle]}>
      {REACH.map((reach) => (
        <Animated.View
          key={reach}
          style={[styles.ring, circle, { transform: [{ scale: voice.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + reach] }) }] }]}
        />
      ))}
      <View style={[styles.middle, circle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  rings: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', backgroundColor: 'rgba(201, 190, 255, 0.20)' },
  middle: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(201, 190, 255, 0.25)' },
});
