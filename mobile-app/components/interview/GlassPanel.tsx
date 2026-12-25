/**
 * Black glass over the camera picture.
 *
 * On an iPhone the picture behind is really blurred. Android draws the camera
 * on a layer of its own that an app cannot blur, so there the glass is smoked:
 * darker, with the same light along its top edge. Either way white text on it
 * is readable over a bright wall (6:1 at worst).
 */
import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

export const Glass = {
  text: '#FFFFFF',
  quiet: 'rgba(255, 255, 255, 0.74)',
  line: 'rgba(255, 255, 255, 0.14)',
  fill: 'rgba(255, 255, 255, 0.10)',
  /** The brand purple, light enough for black. */
  lilac: '#C9BEFF',
  /** Recording. */
  coral: '#FF6B5E',
  /** Something to fix. */
  amber: '#FFC76B',
} as const;

const BLURS = Platform.OS !== 'android';

export function GlassPanel({ children, style, radius = 26, ...rest }: ViewProps & {
  style?: StyleProp<ViewStyle>;
  radius?: number;
}) {
  return (
    <View {...rest} style={[styles.panel, { borderRadius: radius }, style]}>
      {BLURS ? <BlurView tint="dark" intensity={48} style={StyleSheet.absoluteFill} /> : null}
      <LinearGradient
        colors={BLURS
          ? ['rgba(6, 8, 14, 0.50)', 'rgba(6, 8, 14, 0.66)']
          : ['rgba(6, 8, 14, 0.66)', 'rgba(6, 8, 14, 0.80)']}
        style={StyleSheet.absoluteFill}
      />
      {/* Light falling across the glass from the top left. */}
      <LinearGradient
        colors={['rgba(255, 255, 255, 0.15)', 'rgba(255, 255, 255, 0.03)', 'rgba(255, 255, 255, 0)']}
        locations={[0, 0.35, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: 'rgba(255, 255, 255, 0.20)',
  },
});
