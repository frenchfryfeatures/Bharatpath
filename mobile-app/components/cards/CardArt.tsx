import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { cardArt } from './cardArtXml';

/** The picture behind the share card, edge to edge. */
export function CardArt() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <SvgXml xml={cardArt} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" />
    </View>
  );
}
