/**
 * BharatPath, at the top left of every camera screen. The mark is navy, so it
 * sits on white. A phone has room for the mark alone.
 */
import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { GlassPanel } from './GlassPanel';

export function GlassBrand() {
  return (
    <GlassPanel radius={22} style={styles.panel} accessible accessibilityRole="image" accessibilityLabel="BharatPath">
      <View style={styles.disc}>
        <Image source={require('../../assets/icons/bharatpath-icon.png')} style={styles.mark} resizeMode="contain" />
      </View>
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  panel: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  disc: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  mark: { width: 21, height: 21, marginLeft: 2 },
});
