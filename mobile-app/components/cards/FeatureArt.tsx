import React from 'react';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

type Feature = 'course' | 'interview' | 'jobs';

/** `purple` draws the interview in the brand purple, not the blue of its card on Home. */
export function FeatureArt({ kind, purple = false }: { kind: Feature; purple?: boolean }) {
  const violet = purple || kind !== 'interview';
  const ink = violet ? '#36236F' : '#183D83';
  const accent = violet ? '#6954B3' : '#547BCD';
  const gradient = 'url(#' + kind + ')';
  return (
    <Svg width="100%" height="100%" viewBox="0 0 152 108" accessible={false}>
      <Defs>
        <LinearGradient id={kind} x1="0%" y1="0%" x2="85%" y2="100%">
          <Stop offset="0" stopColor={violet ? '#B9A5F4' : '#A4C9FE'} />
          <Stop offset="1" stopColor={accent} />
        </LinearGradient>
      </Defs>
      <Ellipse cx="76" cy="93" rx="48" ry="5" fill={ink} opacity={0.12} />
      <Path d="M24 26Q25 33 31 34Q25 35 24 42Q23 35 17 34Q23 33 24 26Z" fill="#FFCF61" stroke="#182441" strokeWidth={0.8} />
      <Path d="M131 61Q132 66 137 67Q132 68 131 73Q130 68 125 67Q130 66 131 61Z" fill={accent} />
      <Circle cx="32" cy="52" r="2" fill={accent} opacity={0.6} />
      {kind === 'jobs' && (
        <G stroke="#182441" strokeWidth={1.1} strokeLinejoin="round">
          <Path d="M55 45v-8a9 9 0 0 1 9-9h12a9 9 0 0 1 9 9v8" fill="none" stroke={ink} strokeWidth="5" />
          <Rect x="32" y="43" width="76" height="49" rx="9" fill={gradient} />
          <Path d="M32 60v-8a9 9 0 0 1 9-9h58a9 9 0 0 1 9 9v8q-38 15-76 0Z" fill="#513AA4" />
          <Rect x="63" y="60" width="14" height="11" rx="3" fill="#FFCE6D" />
          <Rect x="88" y="14" width="46" height="34" rx="7" fill="#FFF" />
          <Path d="M101 39q-7-7-7-11a7 7 0 0 1 14 0q0 4-7 11Z" fill={accent} />
          <Circle cx="101" cy="28" r="2.4" fill="#FFF" />
          <Path d="M114 25h13m-13 7h9" stroke="#C9BFF2" strokeWidth="3" strokeLinecap="round" />
          <Circle cx="108" cy="84" r="12" fill="#FFC43D" />
          <Path d="m102.5 84.5 4 4 7.5-8.5" fill="none" strokeWidth="2.8" strokeLinecap="round" />
        </G>
      )}
      {kind === 'course' && (
        <G stroke="#182441" strokeWidth={1.1} strokeLinejoin="round">
          <Path d="M112 74H47a9 9 0 0 0 0 18h65Z" fill={ink} />
          <Path d="M112 78H48a5 5 0 0 0 0 10h64Z" fill="#FFF9EC" />
          <Path d="M81 78v18l6-4 6 4V78" fill="#FFAD30" />
          <Rect x="46" y="58" width="73" height="17" rx="8" fill={gradient} />
          <Path d="M46 61h60a5 5 0 0 1 0 10H46Z" fill="#fff" />
          <Path d="M52 66H94M53 83H73" stroke="#D4CBED" strokeWidth="2" strokeLinecap="round" />
          <Path d="M47 35v15q25 18 50 0V35Z" fill={ink} />
          <Path d="M72 43v15q15-1 25-8V35Z" fill="#513AA4" />
          <Path d="M28 30v4l44 18 44-18v-4Z" fill={ink} />
          <Path d="M28 30 72 12l44 18-44 18Z" fill={gradient} />
          <Path d="M73 30 108 36v12" fill="none" stroke="#FFBA45" strokeWidth="3" strokeLinejoin="round" />
          <Ellipse cx="72" cy="30" rx="5" ry="3" fill="#FFE096" />
          <Path d="M108 44q-4 3-5 13h10q-1-10-5-13" fill="#F59D19" />
          <Circle cx="108" cy="45" r="3.5" fill="#FFD875" />
        </G>
      )}
      {kind === 'interview' && (
        <G stroke="#182441" strokeWidth={1.1} strokeLinejoin="round">
          <Path d="M24 69v6m6-10v14m6-9v4m62-4v4m6-11v18m6-14v10m6-8v6" stroke={accent} strokeWidth="3" strokeLinecap="round" opacity={0.65} />
          <Rect x="61" y="66" width="8" height="24" fill={ink} />
          <Rect x="46" y="86" width="38" height="7" rx="3.5" fill={ink} />
          <Path d="M42 44v7a23 23 0 0 0 46 0v-7" fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round" />
          <Rect x="48" y="16" width="34" height="50" rx="17" fill={gradient} />
          <Path d="M48 47h34v2a17 17 0 0 1-34 0Z" fill={violet ? '#513AA4' : '#2951B2'} />
          <Path d="M50 31h8m-8 7h8m14-7h8m-8 7h8" stroke={ink} strokeWidth="3" strokeLinecap="round" />
          <Circle cx="65" cy="55" r="3" fill="#FFCE6D" />
          <Path d="M94 16h22a13 13 0 0 1 13 13v6a13 13 0 0 1-13 13h-12l-12 9 2-9a13 13 0 0 1-13-13v-6a13 13 0 0 1 13-13" fill="#FFF" />
          <Path d="M93 30v4m6-8v12m6-16v20m6-14v8m6-6v4" stroke={accent} strokeWidth="3" strokeLinecap="round" />
        </G>
      )}
    </Svg>
  );
}

