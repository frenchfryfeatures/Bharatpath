/** On the page of a job whose employer has bought AI Interviews, for somebody
 * deciding whether to apply. */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ChatCircleText } from 'phosphor-react-native';
import { Colors } from '@/theme/tokens';
import type { InterviewKind } from '@/utils/interviewWords';

export function AiInterviewNotice({ kind }: { kind: InterviewKind }) {
  return (
    <View style={styles.notice}>
      <View style={styles.row}>
        <ChatCircleText size={18} color={Colors.brandAccent} weight="fill" />
        <Text accessibilityRole="header" style={styles.title}>AI Interview</Text>
      </View>
      <Text style={styles.body}>
        Only shortlisted applicants will be invited. It has 6 questions, and you answer each one{' '}
        {kind === 'VIDEO' ? 'on camera or in your own voice' : 'in your own voice'}, for up to 2 minutes. It is free for
        you, and you take it when it suits you.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { gap: 8, borderRadius: 18, padding: 16, backgroundColor: Colors.indigoSemantic.bg },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.navy },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: Colors.text.primary },
});
