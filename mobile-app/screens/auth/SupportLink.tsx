import React from 'react';
import { Linking, Pressable, StyleSheet, Text } from 'react-native';
import { Colors, Spacing } from '@/theme/tokens';
import { AppAlert } from '@/components/feedback/AppAlert';
import { CONTACT_EMAIL } from '@/utils/contact';

/**
 * Where to write, under an error that sends somebody to Support. The Support
 * page opens only after signing in. Nothing is drawn under any other error.
 */
export function SupportLink({ error }: { error: string | null }) {
  if (!error || !/\bsupport\b/i.test(error)) return null;
  const write = () => {
    Linking.openURL(`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Help with signing in')}`)
      .catch(() => AppAlert.alert('Contact Support', `Write to us at ${CONTACT_EMAIL}.`));
  };
  return (
    <Pressable style={styles.link} onPress={write} accessibilityRole="link">
      <Text style={styles.text}>
        Write to Support: <Text style={styles.address}>{CONTACT_EMAIL}</Text>
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: {
    width: '100%',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Spacing.base,
  },
  text: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.text.primary,
  },
  address: {
    fontFamily: 'GeneralSans-Semibold',
    color: Colors.brandAccent,
    textDecorationLine: 'underline',
  },
});
