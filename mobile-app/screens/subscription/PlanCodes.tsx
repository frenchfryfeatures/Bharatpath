/**
 * Every code a student can have, behind one line on the plans page (2026-12-29).
 * Create your account used to ask for two of them.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Gift, GraduationCap, Tag, type IconProps } from 'phosphor-react-native';
import { AppModal } from '@/components/layout/AppModal';
import { claimReferral } from '@/services/api/referrals';
import { CollegeReferralConsentScreen } from '@/screens/onboarding/CollegeReferralConsentScreen';
import { Radii } from '@/theme/tokens';

export function CodeRow({ icon: Icon, label, value, onChange, button, onPress, busy, disabled, editable = true, maxLength, ok, error }: {
  icon: React.ComponentType<IconProps>;
  label: string;
  value: string;
  onChange: (value: string) => void;
  button: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  editable?: boolean;
  maxLength?: number;
  ok?: string | null;
  error?: string | null;
}) {
  return (
    <View style={styles.block}>
      <View style={styles.row}>
        <View style={styles.inputWrap}>
          <Icon size={16} color="#5F6B80" weight="bold" />
          <TextInput
            style={styles.input}
            accessibilityLabel={label}
            placeholder={label}
            placeholderTextColor="#8A93A5"
            value={value}
            onChangeText={onChange}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={editable}
            maxLength={maxLength}
          />
        </View>
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          onPress={onPress}
          disabled={busy || disabled}
          accessibilityRole="button"
          accessibilityLabel={`${button} ${label.toLowerCase()}`}
        >
          {busy ? <ActivityIndicator size="small" color="#0A1931" /> : <Text style={styles.buttonText}>{button}</Text>}
        </Pressable>
      </View>
      {!!ok && <Text style={styles.ok}>{ok}</Text>}
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
    </View>
  );
}

/** What a row says when Continue is pressed with its code typed and not sent. */
function unsent(button: string, refused: string | null) {
  if (!refused) return `Tap ${button}, or clear the box, to continue.`;
  // Some refusals already say how to go on.
  return /to continue|clear the box/i.test(refused) ? refused : `${refused} Clear the box to continue.`;
}

/**
 * `children` is the discount code's row, which the page itself prices.
 * `held` says, before an order is made, whether a typed code is still waiting.
 */
export function PlanCodes({ children, onCollegeLinked, held }: { children: React.ReactNode; onCollegeLinked: () => void; held: React.MutableRefObject<() => boolean> }) {
  const [open, setOpen] = useState(false);
  const [friend, setFriend] = useState('');
  const [adding, setAdding] = useState(false);
  const [friendAdded, setFriendAdded] = useState(false);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [college, setCollege] = useState('');
  const [linking, setLinking] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [collegeError, setCollegeError] = useState<string | null>(null);

  // Paying first would lose the friend their points, or pay for what a college covers.
  held.current = () => {
    const friendWaits = !friendAdded && Boolean(friend.trim());
    const collegeWaits = !linked && Boolean(college.trim());
    if (friendWaits) setFriendError((refused) => unsent('Add', refused));
    if (collegeWaits) setCollegeError((refused) => unsent('Link', refused));
    return friendWaits || collegeWaits;
  };

  const addFriend = async () => {
    setAdding(true);
    setFriendError(null);
    try {
      await claimReferral(friend.trim());
      setFriendAdded(true);
    } catch (error) {
      setFriendError(error instanceof Error ? error.message : 'That code could not be added.');
    } finally {
      setAdding(false);
    }
  };
  /** A college is linked only after they agree to what it may count. */
  const closeConsent = (done?: boolean) => {
    setLinking(null);
    if (!done) return;
    setLinked(true);
    onCollegeLinked();
  };

  if (!open) {
    return (
      <Pressable style={styles.open} onPress={() => setOpen(true)} accessibilityRole="button" hitSlop={8}>
        <Tag size={18} color={PURPLE} weight="duotone" />
        <Text style={styles.openText}>Have a code?</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.codes}>
      {children}
      <CodeRow
        icon={Gift}
        label="Friend’s referral code"
        value={friend}
        onChange={(value) => { setFriend(value.toUpperCase()); setFriendError(null); }}
        maxLength={40}
        editable={!friendAdded && !adding}
        button={friendAdded ? 'Added' : 'Add'}
        onPress={addFriend}
        busy={adding}
        disabled={friendAdded || !friend.trim()}
        ok={friendAdded ? 'Your friend earns points after your first payment.' : null}
        error={friendAdded ? null : friendError}
      />
      <CodeRow
        icon={GraduationCap}
        label="College code"
        value={college}
        onChange={(value) => { setCollege(value.toUpperCase()); setCollegeError(null); }}
        maxLength={32}
        editable={!linked}
        button={linked ? 'Linked' : 'Link'}
        onPress={() => setLinking(college.trim())}
        disabled={linked || !college.trim()}
        ok={linked ? 'Your college is linked.' : null}
        error={linked ? null : collegeError}
      />
      <AppModal visible={linking !== null} animationType="slide" onRequestClose={() => setLinking(null)}>
        {linking !== null && <CollegeReferralConsentScreen code={linking} onDone={closeConsent} />}
      </AppModal>
    </View>
  );
}

const PURPLE = '#5F4DB2';
const styles = StyleSheet.create({
  open: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  openText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: PURPLE },
  codes: { gap: 10 },
  block: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: Radii.input,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  input: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, color: '#0A1931', padding: 0 },
  // One width for all three, so the rows line up.
  button: {
    width: 86,
    paddingVertical: 13,
    alignItems: 'center',
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#FFFFFF',
  },
  buttonText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 18, color: '#0A1931' },
  pressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  ok: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: '#1F6B45' },
  error: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: '#993A22' },
});
