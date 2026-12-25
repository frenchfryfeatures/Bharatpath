/** The time left, with the ring around it running out. */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Glass } from '@/components/interview/GlassPanel';
import { timeLeft } from '@/utils/interviewWords';

const SIZE = 78;
const RIM = 5;
const RADIUS = (SIZE - RIM) / 2;
const AROUND = 2 * Math.PI * RADIUS;

export function TimeRing({ leftMs, wholeMs, color }: { leftMs: number; wholeMs: number; color: string }) {
  const used = Math.min(1, Math.max(0, 1 - leftMs / wholeMs));
  const ring = { cx: SIZE / 2, cy: SIZE / 2, r: RADIUS, strokeWidth: RIM, fill: 'none' };
  return (
    <View style={styles.box} accessible accessibilityRole="timer" accessibilityLabel={`${timeLeft(leftMs)} left`}>
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
        <Circle {...ring} stroke="rgba(255,255,255,0.18)" />
        <Circle {...ring} stroke={color} strokeLinecap="round" strokeDasharray={AROUND} strokeDashoffset={-AROUND * used}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} />
      </Svg>
      <Text style={styles.time} maxFontSizeMultiplier={1.2}>{timeLeft(leftMs)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  time: { fontFamily: 'GeneralSans-Semibold', fontSize: 21, lineHeight: 27, fontVariant: ['tabular-nums'], color: Glass.text },
});
