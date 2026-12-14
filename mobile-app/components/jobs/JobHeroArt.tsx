/**
 * BharatPath - the job screen's backdrop (2026-12-01).
 *
 * Soft lavender shapes behind the top of the job details screen, and a
 * purple briefcase in the top-right corner. Decorative only: hidden from
 * screen readers. The web portal draws the same shapes
 * (`frontend/features/student/jobs/job-hero-art.tsx`); change both together.
 */
import React from 'react';
import { View } from 'react-native';
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/** The shapes behind the header, drawn to the screen's width. */
export function JobHeroBackdrop({ width, height }: { width: number; height: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width, height }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          <LinearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#F3F0FC" />
            <Stop offset="1" stopColor="#FFFCF7" />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={width} height={height} fill="url(#wash)" />
        <Path
          d={`M${width * 0.42} 0 C ${width * 0.38} ${height * 0.22}, ${width * 0.55} ${height * 0.42}, ${width * 0.78} ${height * 0.46} S ${width} ${height * 0.62}, ${width} ${height * 0.62} L ${width} 0 Z`}
          fill="#ECE7FA"
          opacity={0.75}
        />
        <Path
          d={`M${width * 0.6} 0 C ${width * 0.58} ${height * 0.16}, ${width * 0.7} ${height * 0.3}, ${width * 0.86} ${height * 0.32} S ${width} ${height * 0.42}, ${width} ${height * 0.42} L ${width} 0 Z`}
          fill="#E3DCF7"
          opacity={0.7}
        />
      </Svg>
    </View>
  );
}

/** The briefcase, tilted, with three spark lines above it. */
export function JobBriefcaseArt({ size = 150 }: { size?: number }) {
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={size} height={size * 0.9} viewBox="0 0 200 180">
        <Defs>
          <LinearGradient id="caseFront" x1="0" y1="0" x2="0.6" y2="1">
            <Stop offset="0" stopColor="#7C6BDD" />
            <Stop offset="1" stopColor="#5140B4" />
          </LinearGradient>
          <LinearGradient id="caseLid" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#8676E3" />
            <Stop offset="1" stopColor="#6A58D0" />
          </LinearGradient>
        </Defs>
        <Ellipse cx={114} cy={163} rx={56} ry={7} fill="#5F4DB2" opacity={0.14} />
        {/* spark lines */}
        <G stroke="#5F4DB2" strokeWidth={5} strokeLinecap="round">
          <Path d="M44 46 L52 58" />
          <Path d="M62 32 L64 48" />
          <Path d="M28 66 L42 69" />
        </G>
        <G transform="rotate(8 112 100)">
          {/* handle */}
          <Path
            d="M92 58 v-9 a11 11 0 0 1 11 -11 h20 a11 11 0 0 1 11 11 v9"
            fill="none"
            stroke="#4B3AA8"
            strokeWidth={8}
            strokeLinecap="round"
          />
          {/* depth: the back of the case, offset behind the front */}
          <Rect x={60} y={62} width={114} height={86} rx={16} fill="#3A2B8C" />
          {/* body and lid */}
          <Rect x={54} y={56} width={114} height={86} rx={16} fill="url(#caseFront)" />
          <Path d="M54 72 a16 16 0 0 1 16 -16 h82 a16 16 0 0 1 16 16 v20 h-114 Z" fill="url(#caseLid)" />
          <Path d="M54 92 h114" stroke="#3B2C8E" strokeWidth={3} opacity={0.5} />
          {/* straps and highlight */}
          <Rect x={78} y={56} width={6} height={86} fill="#FFFFFF" opacity={0.1} />
          <Rect x={138} y={56} width={6} height={86} fill="#FFFFFF" opacity={0.1} />
          <Rect x={64} y={62} width={52} height={6} rx={3} fill="#FFFFFF" opacity={0.22} />
          {/* clasp */}
          <Rect x={99} y={84} width={24} height={17} rx={4.5} fill="#EDE8FC" />
          <Rect x={104} y={89} width={14} height={7} rx={2.5} fill="#C9BFF2" />
        </G>
      </Svg>
    </View>
  );
}

/** The soft wave behind the pinned apply button. */
export function JobFooterWave({ width }: { width: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: -22, left: 0, width, height: 24 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={width} height={24} viewBox={`0 0 ${width} 24`}>
        <Path d={`M0 24 C ${width * 0.25} 2, ${width * 0.6} 0, ${width} 14 L ${width} 24 Z`} fill="#F1EDFB" />
      </Svg>
    </View>
  );
}
