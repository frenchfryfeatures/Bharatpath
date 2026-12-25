/**
 * The four corners around the student's face, amber while something needs
 * fixing. They are steady: students are told they are recorded, and nothing
 * here marks each picture (the client, 2026-12-24).
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Glass } from './GlassPanel';

const CORNERS = [
  { top: 0, left: 0, turn: '0deg' },
  { top: 0, right: 0, turn: '90deg' },
  { bottom: 0, right: 0, turn: '180deg' },
  { bottom: 0, left: 0, turn: '270deg' },
] as const;

export function CameraFrame({ fix = false, children }: {
  fix?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.frame}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fix ? 0.95 : 0.6 }]}>
        {CORNERS.map(({ turn, ...place }) => (
          <View key={turn} style={[styles.corner, place, { transform: [{ rotate: turn }] }]}>
            <Svg width={44} height={44}>
              <Path
                d="M2 42 V24 A22 22 0 0 1 24 2 H42"
                stroke={fix ? Glass.amber : Glass.text}
                strokeWidth={3}
                strokeLinecap="round"
                fill="none"
              />
            </Svg>
          </View>
        ))}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 120, justifyContent: 'flex-end' },
  corner: { position: 'absolute', width: 44, height: 44 },
});
