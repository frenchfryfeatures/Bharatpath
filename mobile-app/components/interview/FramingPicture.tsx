/** What a good picture looks like: the interview's own four corners around a
 * head and shoulders, lit from the front, with room above. */
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

export function FramingPicture() {
  return (
    <View style={{ width: '100%', aspectRatio: 328 / 216 }} accessible accessibilityRole="image"
      accessibilityLabel="A face and shoulders in the middle of the picture, lit from the front">
    <Svg width="100%" height="100%" viewBox="0 0 328 216">
      <Defs>
        <RadialGradient id="light" cx="50%" cy="38%" r="62%">
          <Stop offset="0" stopColor="#7C6BD0" />
          <Stop offset="1" stopColor="#2A2358" />
        </RadialGradient>
      </Defs>
      <Rect width={328} height={216} rx={22} fill="url(#light)" />
      <Path d="M92 216 C94 172 126 156 164 156 C202 156 234 172 236 216 Z" fill="#0A1931" />
      <Path d="M147 128 H181 V160 C181 170 147 170 147 160 Z" fill="#E5D9FF" />
      <Circle cx={164} cy={100} r={38} fill="#F4EEFF" />
      {['M80 60 V46 A18 18 0 0 1 98 28 H112', 'M216 28 H230 A18 18 0 0 1 248 46 V60',
        'M248 156 V170 A18 18 0 0 1 230 188 H216', 'M112 188 H98 A18 18 0 0 1 80 170 V156'].map((d) => (
        <Path key={d} d={d} stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" fill="none" />
      ))}
    </Svg>
    </View>
  );
}
