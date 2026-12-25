/** Every employer's AI Interview this student was invited to. */
import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, CaretRight, ChatCircleText } from 'phosphor-react-native';
import { CompanyMonogram } from '@/components/CompanyMonogram';
import { useMyAiInterviews } from '@/hooks/useMyAiInterviews';
import { aiInterviewError } from '@/services/api/aiInterviews';
import { Colors } from '@/theme/tokens';
import { company, standing } from '@/utils/interviewWords';

const TONES = { info: Colors.indigoSemantic, warning: Colors.amber, success: Colors.green, neutral: Colors.indigoSemantic };

export function AiInterviewsScreen({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const { items, error, refreshing, onRefresh } = useMyAiInterviews();
  // Those that need something come first; the server sends the newest first.
  const rows = (items ?? [])
    .map((interview) => ({ interview, now: standing(interview) }))
    .sort((a, b) => Number(b.now.next !== null) - Number(a.now.next !== null));
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.back} onPress={onBack} hitSlop={6}>
          <ArrowLeft size={18} color={Colors.navy} weight="bold" />
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>AI Interviews</Text>
      </View>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.brandAccent} colors={[Colors.brandAccent]} />}
      >
        {!items && !error ? (
          <View style={styles.centred}><ActivityIndicator size="large" color={Colors.brandAccent} /></View>
        ) : !items ? (
          <View style={styles.centred}>
            <Text style={[styles.title, styles.middle]}>Your interviews could not be loaded</Text>
            <Text style={[styles.body, styles.middle]}>{aiInterviewError(error, 'Check your connection and try again.')}</Text>
            <Pressable accessibilityRole="button" onPress={onRefresh} hitSlop={10}><Text style={styles.link}>Try again</Text></Pressable>
          </View>
        ) : rows.length === 0 ? (
          <View style={styles.centred}>
            <ChatCircleText size={40} color={Colors.brandAccent} weight="duotone" />
            <Text style={[styles.title, styles.middle]}>No invitations yet</Text>
            <Text style={[styles.body, styles.middle]}>
              Some employers interview the applicants they shortlist this way. When one invites you, it appears here and we notify you.
            </Text>
          </View>
        ) : rows.map(({ interview, now }) => {
          const job = interview.job_title ?? 'AI Interview';
          const state = now.next === 'answer' ? 'Invited' : now.next ? 'Not finished' : null;
          const said = now.next ? now.body : now.title;
          return (
            <Pressable
              key={interview.id}
              accessibilityRole="button"
              accessibilityLabel={[job, company(interview), state, said].filter(Boolean).join('. ')}
              onPress={() => router.push({ pathname: '/ai-interview', params: { id: interview.id } })}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              <CompanyMonogram name={company(interview)} logoUrl={interview.employer_logo_url} />
              <View style={styles.words}>
                <Text style={styles.title} numberOfLines={2}>{job}</Text>
                <Text style={styles.employer} numberOfLines={1}>{company(interview)}</Text>
                <Text style={styles.body}>{said}</Text>
                {state ? (
                  <View style={[styles.chip, { backgroundColor: TONES[now.tone].bg }]}>
                    <Text style={[styles.chipText, { color: TONES[now.tone].fg }]}>{state}</Text>
                  </View>
                ) : null}
              </View>
              <CaretRight size={16} color={Colors.text.muted} weight="bold" />
            </Pressable>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.offWhite },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 10 },
  back: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card,
  },
  heading: { flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 20, lineHeight: 27, color: Colors.navy },
  page: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 6, paddingBottom: 36, gap: 12 },
  centred: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18, paddingBottom: 80 },
  middle: { textAlign: 'center' },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 20, borderWidth: 1, padding: 16,
    borderColor: Colors.surface.border, backgroundColor: Colors.surface.card,
  },
  pressed: { opacity: 0.8 },
  words: { flex: 1, gap: 2 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Colors.navy },
  employer: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Colors.text.muted },
  body: { marginTop: 4, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Colors.text.primary },
  chip: { alignSelf: 'flex-start', marginTop: 8, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 16 },
  link: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.brandAccent },
});
