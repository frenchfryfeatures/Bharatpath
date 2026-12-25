/** Record, and stop: one round button, with the time used as its rim. */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Glass } from './GlassPanel';

const RIM = 4;

export function RecordButton({ size = 76, recording, used, onPress, disabled }: {
  size?: number;
  recording: boolean;
  /** 0 to 1 of the time allowed. */
  used: number;
  onPress: () => void;
  disabled?: boolean;
}) {
  const r = (size - RIM) / 2;
  const around = 2 * Math.PI * r;
  const inside = recording ? Math.round(size * 0.37) : size - 20;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={recording ? 'Stop recording' : 'Record answer'}
      style={({ pressed }) => [styles.button, { width: size, height: size }, pressed && styles.pressed]}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={recording ? 'rgba(255,255,255,0.22)' : Glass.text}
          strokeWidth={RIM} fill="none" />
        {recording ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={Glass.coral} strokeWidth={RIM} fill="none"
            strokeLinecap="round" strokeDasharray={around} strokeDashoffset={around * (1 - Math.min(1, used))}
            transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ) : null}
      </Svg>
      <View style={[styles.record, { width: inside, height: inside, borderRadius: recording ? 8 : inside / 2 }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.96 }] },
  record: { backgroundColor: Glass.coral },
});
