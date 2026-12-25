import { Pressable, StyleSheet, View } from 'react-native';
import { Check } from 'phosphor-react-native';
import { Text } from '@/components/AppText';
import { AppToast } from '@/components/feedback/AppToast';
import { setOffers } from '@/services/api/notifications';
import { OFFERS_ASK, OFFERS_CONSENT, OFFERS_STOP } from '@/utils/offers';

/** Keeps a ticked box. One that cannot be saved is said, and holds nothing else up. */
export async function keepOffers(): Promise<boolean> {
  try {
    await setOffers(true);
    return true;
  } catch {
    AppToast.error(
      'We could not save your choice about offers. You can turn them on in the You tab, under Privacy Policy.',
    );
    return false;
  }
}

/** Asked beside "Allow notifications". It starts empty, and only that button keeps it. */
export function OffersCheckbox({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={styles.row}
    >
      <View style={[styles.box, checked && styles.ticked]}>
        {checked && <Check size={16} color="#FFFFFF" weight="bold" />}
      </View>
      <View style={styles.words}>
        <Text style={styles.ask}>{OFFERS_ASK}</Text>
        <Text style={styles.detail}>
          {OFFERS_CONSENT} {OFFERS_STOP}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, paddingVertical: 8 },
  box: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#5F4DB2',
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
  },
  ticked: { backgroundColor: '#5F4DB2' },
  words: { flex: 1, gap: 2 },
  ask: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 22, color: '#0A1931' },
  detail: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 18, color: '#5F6B80' },
});
