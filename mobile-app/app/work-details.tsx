import { useState, useEffect } from 'react';
import {
  ScrollView,
  TextInput,
  Pressable,
  StyleSheet,
} from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { apiRequest } from '@/services/api/client';
type Work = {
  languages_spoken: string[];
  languages_written: string[];
  team_size_managed: number | null;
};
const path = '/candidate/profile/work-details';
export default function WorkDetails() {
  const [form, change] = useState<{
    spoken: string;
    written: string;
    team: string;
  } | null>(null);
  const [msg, status] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiRequest<Work>(path)
      .then((d) =>
        change({
          spoken: d.languages_spoken.join(', '),
          written: d.languages_written.join(', '),
          team: String(d.team_size_managed ?? ''),
        }),
      )
      .catch(() =>
        status('Unable to load your details. Please reopen this page.'),
      );
  }, []);
  async function save() {
    if (!form || busy) return;
    const list = (s: string) =>
      s
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
    if (form.team && (!/^\d+$/.test(form.team) || Number(form.team) > 100000)) {
      status('Enter a whole number from 0 to 100,000.');
      return;
    }
    const body: Work = {
      languages_spoken: list(form.spoken),
      languages_written: list(form.written),
      team_size_managed: form.team ? Number(form.team) : null,
    };
    const languages = [body.languages_spoken, body.languages_written];
    if (languages.some((names) => names.length > 20)) {
      status('Use up to 20 languages in each box.');
      return;
    }
    if (languages.flat().some((name) => name.length > 160)) {
      status('Use up to 160 characters for each language, with commas between them.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest(path, { method: 'PUT', body });
      status('Saved');
    } catch (failure) {
      status(failure instanceof Error && failure.message ? failure.message : 'We could not save your details. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFCF7' }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, gap: 14 }}
      >
        <Pressable accessibilityRole="button" onPress={() => router.back()}>
          <Text style={{ color: '#5944AC' }}>← Profile</Text>
        </Pressable>
        <Text style={{ fontSize: 20, fontWeight: '600' }}>
          Languages and leadership
        </Text>
        <Text>
          Optional details for practice interviews. Separate languages with
          commas.
        </Text>
        {form &&
          (['spoken', 'written', 'team'] as const).map((key) => {
            const label =
              key === 'team' ? 'Largest team managed' : 'Languages ' + key;
            return (
              <SafeAreaView edges={[]} key={key}>
                <Text>{label}</Text>
                <TextInput
                  style={s.input}
                  editable={!busy}
                  value={form[key]}
                  accessibilityLabel={label}
                  keyboardType={key === 'team' ? 'number-pad' : 'default'}
                  onChangeText={(v) => {
                    change({ ...form, [key]: v });
                    status('');
                  }}
                />
              </SafeAreaView>
            );
          })}
        <Text accessibilityLiveRegion="polite">{msg}</Text>
        {form && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={save}
            style={s.button}
          >
            <Text style={{ color: 'white', fontWeight: '600' }}>
              Save details
            </Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  input: {
    fontFamily: 'GeneralSans-Regular',
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 12,
    padding: 14,
    marginTop: 6,
    color: '#0A1931',
  },
  button: {
    backgroundColor: '#5944AC',
    padding: 16,
    borderRadius: 28,
    alignItems: 'center',
  },
});
