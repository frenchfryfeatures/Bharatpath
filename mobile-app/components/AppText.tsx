import React, { createContext, useContext } from 'react';
import { StyleSheet, Text as NativeText, type TextProps, type TextStyle } from 'react-native';
import type { FontFamily } from '@/theme/tokens';

/** True for words inside a sentence, which share its font. */
const InSentence = createContext(false);

function family(weight: TextStyle['fontWeight']): FontFamily {
  const heavy = weight === 'bold' ? 700 : Number(weight) || 400;
  if (heavy >= 700) return 'GeneralSans-Bold';
  if (heavy >= 600) return 'GeneralSans-Semibold';
  return heavy >= 500 ? 'GeneralSans-Medium' : 'GeneralSans-Regular';
}

/**
 * React Native draws a text that names no font in the phone's own. This one is
 * drawn in General Sans, by its weight; a text that names a font keeps it.
 */
export function Text({ style, ...props }: TextProps) {
  const inSentence = useContext(InSentence);
  const { fontFamily, fontWeight } = StyleSheet.flatten(style) ?? {};
  const shared = inSentence && fontWeight === undefined;
  // Each weight is a font of its own, so the phone must not embolden it again.
  const own = fontFamily || shared ? undefined : { fontFamily: family(fontWeight), fontWeight: 'normal' as const };
  return (
    <InSentence.Provider value={true}>
      <NativeText {...props} style={own ? [style, own] : style} />
    </InSentence.Provider>
  );
}
