import React from 'react';
import { type StyleProp, type TextStyle } from 'react-native';
import { Text } from '@/components/AppText';

export const BrandColors = { navy: '#05255C', orange: '#FF8A26' } as const;

export function BrandWordmark({ style, light = false, suffix = '' }: { style?: StyleProp<TextStyle>; light?: boolean; suffix?: string }) {
  return <Text style={[style, { color: light ? '#FFFFFF' : BrandColors.navy, textTransform: 'none' }]}>Bharat<Text style={{ color: BrandColors.orange }}>Path</Text>{suffix}</Text>;
}
