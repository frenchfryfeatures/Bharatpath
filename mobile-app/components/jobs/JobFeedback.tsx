import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { AppAlert } from '@/components/feedback/AppAlert';
import { rankingEvent } from '@/services/api/jobs';
import { Colors } from '@/theme/tokens';

export function JobFeedback() {
  const { exposure } = useLocalSearchParams<{ exposure?: string }>();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  if (!exposure) return null;

  async function submit(event: 'dismiss' | 'hide_company') {
    if (!exposure || pending) return;
    setPending(true);
    const saved = await rankingEvent(event, [exposure]);
    setPending(false);
    if (!saved) {
      AppAlert.alert('Could not update preferences', 'Please try again.');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/jobs');
    }
  }

  return (
    <View style={styles.row}>
      {(['dismiss', 'hide_company'] as const).map(event => (
        <Pressable
          key={event}
          accessibilityRole="button"
          onPress={() => void submit(event)}
          disabled={pending}
          style={({ pressed }) => [styles.button, (pressed || pending) && styles.muted]}
        >
          <Text style={styles.label}>{event === 'dismiss' ? 'Not interested' : 'Hide employer'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', alignSelf: 'stretch', gap: 10, paddingVertical: 12 },
  button: { minHeight: 44, justifyContent: 'center', backgroundColor: '#FFFFFF', borderRadius: 24, borderWidth: 1, borderColor: '#E7E0D4', paddingHorizontal: 16 },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 14, color: Colors.brandAccent },
  muted: { opacity: 0.55 },
});
