import React from 'react';
import { Linking, type StyleProp, type TextStyle } from 'react-native';
import { Text } from '@/components/AppText';

import { AppAlert } from '@/components/feedback/AppAlert';
import { describeLines } from '@/utils/descriptionLines';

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

type Segment = { key: number; before: string; link: string; after: string; url: URL } | string;

function parseSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'\\]+/gi)) {
    const start = match.index!;
    const before = text.slice(cursor, start);
    cursor = start + match[0].length;
    let link = match[0].replace(/[.,!?;:]+$/, '');
    while (link.endsWith(')') && link.split(')').length > link.split('(').length) {
      link = link.slice(0, -1);
    }
    const after = match[0].slice(link.length);
    try {
      const url = new URL(link);
      if (url.username || url.password) {
        segments.push(before + match[0]);
      } else {
        segments.push({ key: start, before, link, after, url });
      }
    } catch {
      segments.push(before + match[0]);
    }
  }
  if (cursor < text.length) {
    segments.push(text.slice(cursor));
  }
  return segments;
}

const HEADING_STYLE = { fontFamily: 'GeneralSans-Semibold', color: '#0A1931' } as const;

export function JobDescriptionLinks({ text, style,formatted }: { formatted?:boolean;text: string; style?: StyleProp<TextStyle> }) {
  // Links inside one line; a link never spans lines.
  const withLinks = (line: string) =>
    parseSegments(line).map((segment) =>
      typeof segment === 'string' ? (
        !formatted?segment:segment.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g).map((v,i)=>{
          if(i%2===0)return v;
          const n=v.startsWith("**")||v.startsWith("__")?2:1;
          return <Text key={i} style={v.startsWith("__")?{textDecorationLine:"underline"}:v.startsWith("**")?{fontWeight:"700"}:{fontStyle:"italic"}}>{v.slice(n,-n)}</Text>;
        })
      ) : (
        <React.Fragment key={segment.key}>
          {segment.before}
          <Text
            accessibilityRole="link"
            style={{ color: '#2751a4', textDecorationLine: 'underline' }}
            onPress={() => AppAlert.alert('Leave BharatPath?', 'Open ' + segment.url.hostname + ' in your browser?', [
              { text: 'Stay here', style: 'cancel' },
              { text: 'Open site', onPress: () => void openJobWebsite(segment.url.href) },
            ])}
          >
            {segment.link}
          </Text>
          {segment.after}
        </React.Fragment>
      ),
    );

  // Sub-headings and "Label:" lead-ins are bold (see descriptionLines.ts for the rule). A heading
  // gets a blank line above it, since lines of one Text cannot carry a margin.
  const parts = describeLines(text).map((line, index) => {
    const gap = index === 0 ? '' : line.kind === 'heading' ? '\n\n' : '\n';
    if (line.kind === 'blank') return <React.Fragment key={index}>{gap}</React.Fragment>;
    if (line.kind === 'heading'||(formatted&&line.kind==='text'&&line.text.startsWith('## '))) {
      return (
        <React.Fragment key={index}>
          {gap}
          <Text style={HEADING_STYLE}>{withLinks(formatted?line.text.replace(/^## /,""):line.text)}</Text>
        </React.Fragment>
      );
    }
    if (line.kind === 'label') {
      return (
        <React.Fragment key={index}>
          {gap}
          <Text style={HEADING_STYLE}>{line.label}</Text> {withLinks(line.rest)}
        </React.Fragment>
      );
    }
    return (
      <React.Fragment key={index}>
        {gap}
        {withLinks(line.text)}
      </React.Fragment>
    );
  });

  return <Text style={style}>{parts}</Text>;
}
