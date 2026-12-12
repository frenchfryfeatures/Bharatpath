import React from 'react';
import { Linking, Text, type StyleProp, type TextStyle } from 'react-native';

import { AppAlert } from '@/components/feedback/AppAlert';

export async function openJobWebsite(link: string) {
  try {
    const url = new URL(link);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('Unsupported website URL');
    }
    await Linking.openURL(url.href);
  } catch {
    AppAlert.alert('Link unavailable', 'We could not open this website. Please try again.');
  }
}

export function JobDescriptionLinks({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  let cursor = 0;
  const parts = Array.from(text.matchAll(/https?:\/\/[^\s<>"'\\]+/gi), (match) => {
    const start = match.index!;
    const before = text.slice(cursor, start);
    cursor = start + match[0].length;
    let link = match[0].replace(/[.,!?;:]+$/, '');
    while (link.endsWith(')') && link.split(')').length > link.split('(').length) {
      link = link.slice(0, -1);
    }
    let url: URL;
    try {
      url = new URL(link);
      if (url.username || url.password) return before + match[0];
    } catch {
      return before + match[0];
    }
    return (
      <React.Fragment key={start}>
        {before}
        <Text
          accessibilityRole="link"
          style={{ color: '#2751a4', textDecorationLine: 'underline' }}
          onPress={() => AppAlert.alert('Leave BharatPath?', 'Open ' + url.hostname + ' in your browser?', [
            { text: 'Stay here', style: 'cancel' },
            { text: 'Open site', onPress: () => void openJobWebsite(url.href) },
          ])}
        >
          {link}
        </Text>
        {match[0].slice(link.length)}
      </React.Fragment>
    );
  });

  return <Text style={style}>{parts}{text.slice(cursor)}</Text>;
}
