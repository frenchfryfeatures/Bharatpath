/** Where a student comes across an AI Interview: the application it belongs to,
 * and the Invites page. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CaretRight, ChatCircleText } from 'phosphor-react-native';
import { useMyAiInterviews } from '@/hooks/useMyAiInterviews';
import { Colors } from '@/theme/tokens';
import { standing } from '@/utils/interviewWords';

function WayIn({ title, body, wanted, onPress }: { title: string; body: string; wanted: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, wanted && styles.wanted, pressed && styles.pressed]}
    >
      <ChatCircleText size={24} color={Colors.brandAccent} weight="fill" />
      <View style={styles.words}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
      </View>
      <CaretRight size={16} color={Colors.text.muted} weight="bold" />
    </Pressable>
  );
}

export function ApplicationInterview({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { items } = useMyAiInterviews();
  // An expired invitation can be followed by another for the same job.
  const mine = items?.filter((interview) => interview.job_id === jobId)
    .sort((a, b) => Date.parse(b.invited_at) - Date.parse(a.invited_at))[0];
  if (!mine) return null;
  const now = standing(mine);
  const title = now.next === 'answer' ? 'You are invited to an AI Interview'
    : now.next === 'continue' ? 'Finish your AI Interview'
    : 'Your AI Interview';
  return (
    <WayIn title={title} body={now.next ? now.body : `${now.title}.`} wanted={now.next !== null}
      onPress={() => router.push({ pathname: '/ai-interview', params: { id: mine.id } })} />
  );
}

export function InterviewInvitations() {
  const router = useRouter();
  const { items } = useMyAiInterviews();
  if (!items?.length) return null;
  const waiting = items.filter((interview) => standing(interview).next).length;
  return (
    <WayIn
      title={waiting ? `${waiting} AI ${waiting === 1 ? 'Interview is' : 'Interviews are'} waiting for you` : 'Your AI Interviews'}
      body="Interviews that employers you applied to have invited you to."
      wanted={waiting > 0}
      onPress={() => router.push('/ai-interviews')}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 18, borderWidth: 1, padding: 16,
    borderColor: Colors.surface.border, backgroundColor: Colors.surface.card,
  },
  wanted: { borderColor: '#C9BEEB', backgroundColor: Colors.indigoSemantic.bg },
  pressed: { opacity: 0.8 },
  words: { flex: 1, gap: 2 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.navy },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Colors.text.primary },
});
