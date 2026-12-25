import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '@/components/AppText';
import { getNotificationPreferences, setOffers } from '@/services/api/notifications';
import { enablePushNotifications } from '@/services/notifications/device';
import { OFFERS_CONSENT, OFFERS_LABEL } from '@/utils/offers';

/** What the server holds, or null when it cannot be asked. */
const savedChoice = () =>
  getNotificationPreferences()
    .then((saved) => saved.options?.marketing === true)
    .catch(() => null);

/**
 * The only choice a student has about alerts (client, 2026-12-23). Messages
 * that are part of the service have no switch; the clause above this says so.
 */
export function OffersSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [phoneBlocked, setPhoneBlocked] = useState(false);

  const load = useCallback(async () => {
    setError('');
    const saved = await savedChoice();
    setOn(saved);
    if (saved === null) setError('Could not load your choice.');
  }, []);
  useEffect(() => void load(), [load]);

  const change = async (next: boolean) => {
    setOn(next);
    setSaving(true);
    setError('');
    setPhoneBlocked(false);
    // An answer can be lost after the choice was saved, so a failure asks what is saved.
    const kept = await setOffers(next).then(() => next, savedChoice);
    setOn(kept);
    if (kept === null) setError('Your choice may not be saved. Check your connection.');
    else if (kept !== next)
      setError('Could not save your choice. Check your connection and try again.');
    else if (next) {
      // A yes means alerts on this phone, so it asks for them when they are off.
      const phone = await enablePushNotifications().catch(() => null);
      setPhoneBlocked(phone?.status === 'denied');
    }
    setSaving(false);
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.words}>
          <Text style={styles.label}>{OFFERS_LABEL}</Text>
          <Text style={styles.detail}>{OFFERS_CONSENT}</Text>
        </View>
        {on !== null ? (
          <Switch
            accessibilityLabel={OFFERS_LABEL}
            value={on}
            disabled={saving}
            onValueChange={(next) => void change(next)}
            trackColor={{ true: '#5F4DB2', false: '#D6D0C4' }}
            thumbColor="#fff"
          />
        ) : (
          error === '' && <ActivityIndicator color="#5F4DB2" />
        )}
      </View>
      {error !== '' && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      {on === null && error !== '' && (
        <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.tap}>
          <Text style={styles.link}>Try again</Text>
        </Pressable>
      )}
      {phoneBlocked && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void Linking.openSettings()}
          style={styles.tap}
        >
          <Text style={styles.link}>
            Your choice is saved, but alerts are off on this phone. Open phone settings
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, gap: 2 },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#0A1931' },
  detail: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 18, color: '#5F6B80' },
  tap: { minHeight: 48, justifyContent: 'center' },
  error: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: '#993A22' },
  link: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 20, color: '#5F4DB2' },
});
