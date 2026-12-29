import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { SvgXml } from 'react-native-svg';
import QRCode from 'react-native-qrcode-svg';
import {
  ArrowLeft, ArrowRight, CheckCircle, Clock, Coins, Copy, Gift, QrCode,
  ShareNetwork, Star, UserCircle, UserPlus, Users,
} from 'phosphor-react-native';
import { Colors, Radii, Spacing, Typography } from '@/theme/tokens';
import { referrals, type ReferralSummary } from '@/services/api/referrals';
import { AppToast } from '@/components/feedback/AppToast';
import { AppModal } from '@/components/layout/AppModal';
import { gift, plane } from './referralArt';

const purple = [Colors.indigoSemantic.fg, Colors.purple, '#755FCE'] as const;
const count = (value: number) => value.toLocaleString('en-IN');

/** A button's words. Android 15 draws them a little wider than React Native
 * measures them, and the last word is then lost; the space after them is room. */
function Label({ style, children }: { style: TextStyle; children: string }) {
  return <Text style={[Typography.button, style]}>{children} </Text>;
}

function InviteCode({ code, label }: { code: string; label?: string }) {
  const copy = () => void Clipboard.setStringAsync(code)
    .then(() => AppToast.success('Code copied'))
    .catch(() => AppToast.error('Couldn’t copy your code. Please try again.'));
  return (
    <View style={styles.ticket}>
      <Text style={styles.code}>{code}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Copy Code" onPress={copy}
        style={({ pressed }) => [styles.copy, pressed && styles.pressed]}>
        <Copy size={label ? 16 : 20} color={Colors.purple} weight="bold" />
        {label && <Label style={styles.actionText}>{label}</Label>}
      </Pressable>
    </View>
  );
}

function Rewards({ data, fromReferrals }: { data: ReferralSummary; fromReferrals: boolean }) {
  const steps = [
    { Icon: ShareNetwork, title: 'Share your invite', body: 'Send your link, code or QR code to a friend.' },
    { Icon: UserPlus, title: 'Your friend joins', body: 'They use your invite when they sign up.' },
    { Icon: Coins, title: data.points_per_payment ? `Earn ${count(data.points_per_payment)} points` : 'Points are paused',
      body: data.points_per_payment ? 'You earn points once, after their first successful payment.' : 'You can still invite friends while awards are paused.' },
  ];
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <LinearGradient colors={purple} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.rewardBanner}>
        <SvgXml xml={gift} width={210} height={155} />
        <Text accessibilityRole="header" style={styles.heroTitle}>Rewards Coming Soon</Text>
        <View style={styles.balancePill}>
          <Star size={18} weight="fill" color={Colors.goldWarm} />
          <Text style={styles.whiteLabel}>{count(data.points)} referral points</Text>
        </View>
      </LinearGradient>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>How to earn points</Text>
        {steps.map(({ Icon, title, body }) => (
          <View key={title} style={styles.line}>
            <View style={[styles.icon, styles.stepIcon]}><Icon color={Colors.purple} size={21} weight="duotone" /></View>
            <View style={styles.flex}>
              <Text style={styles.label}>{title}</Text>
              <Text style={styles.caption}>{body}</Text>
            </View>
          </View>
        ))}
      </View>
      <Pressable accessibilityRole="button"
        onPress={() => fromReferrals && router.canGoBack() ? router.back() : router.navigate('/refer-earn')}
        style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
        <Label style={styles.whiteLabel}>Refer &amp; Earn</Label>
        <ArrowRight size={18} color={Colors.surface.card} weight="bold" />
      </Pressable>
      <Text style={[styles.caption, styles.center]}>Referral points are separate from your BharatPath Score.</Text>
    </ScrollView>
  );
}

type ScreenProps = { rewards?: boolean; fromReferrals?: boolean };

export function ReferralScreen({ rewards = false, fromReferrals = false }: ScreenProps) {
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.root}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={6} style={styles.back}
          onPress={() => router.canGoBack() ? router.back() : router.replace(rewards ? '/home' : '/you')}>
          <ArrowLeft size={18} color={Colors.navy} weight="bold" />
        </Pressable>
        <Text style={styles.navTitle}>{rewards ? 'Rewards' : 'Refer & Earn'}</Text>
        <View style={styles.spacer} />
      </View>
      <ReferralContent rewards={rewards} fromReferrals={fromReferrals} />
    </SafeAreaView>
  );
}

function ReferralContent({ rewards, fromReferrals }: Required<ScreenProps>) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 360;
  const [data, setData] = useState<ReferralSummary>();
  const [request, setRequest] = useState({ offset: 0 });
  const { offset } = request;
  const [failed, setFailed] = useState(false);
  const [qr, setQR] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    setFailed(false);
    setData(undefined);
    referrals(request.offset).then((result) => {
      if (active) setData(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [request]));

  async function share(link: string) {
    try {
      if (Platform.OS === 'web') {
        await Clipboard.setStringAsync(link);
        AppToast.success('Link copied');
      } else {
        await Share.share({ message: `Join me on BharatPath! ${link}` });
      }
    } catch {
      AppToast.error('Couldn’t share your link. Please try again.');
    }
  }

  if (!data) return (
    <View style={styles.loading}>
      {failed ? (
        <>
          <Text style={styles.caption}>Couldn’t load referrals.</Text>
          <Pressable accessibilityRole="button" style={styles.outline} onPress={() => setRequest({ offset })}>
            <Text style={styles.actionText}>Try again</Text>
          </Pressable>
        </>
      ) : <ActivityIndicator color={Colors.purple} accessibilityLabel="Loading referral points" />}
    </View>
  );
  if (rewards) return <Rewards data={data} fromReferrals={fromReferrals} />;

  const totals = [
    { label: 'Total signups', value: data.registrations, Icon: Users, tone: Colors.indigoSemantic },
    { label: 'Pending payment', value: data.pending, Icon: Clock, tone: Colors.amber },
    { label: 'Paid referrals', value: data.paid, Icon: CheckCircle, tone: Colors.green },
    { label: 'Reward-eligible', value: data.eligible, Icon: Gift, tone: Colors.indigoSemantic },
  ];

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <LinearGradient colors={purple} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View pointerEvents="none" style={styles.art}><SvgXml xml={plane} width="100%" height="100%" /></View>
        <Text style={styles.eyebrow}>REFERRAL POINTS</Text>
        <Text style={styles.balance} numberOfLines={1} adjustsFontSizeToFit>{count(data.points)}</Text>
        <Pressable accessibilityRole="button" style={styles.rewardLink} onPress={() => router.push('/rewards?from=referrals')}>
          <Label style={styles.linkLabel}>View rewards</Label>
          <ArrowRight size={16} color={Colors.goldWarm} weight="bold" />
        </Pressable>
      </LinearGradient>
      <View style={styles.card}>
        <View style={styles.intro}>
          <Text accessibilityRole="header" style={styles.title}>Invite a friend</Text>
          <Text style={styles.caption}>
            {data.points_per_payment
              ? `Earn ${count(data.points_per_payment)} points when a friend makes their first payment.`
              : 'Referral points are paused. You can still invite friends.'}
          </Text>
        </View>
        <InviteCode code={data.code} label={compact ? 'Copy' : 'Copy Code'} />
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" aria-expanded={qr} onPress={() => setQR(true)}
            style={({ pressed }) => [styles.outline, styles.flex, pressed && styles.pressed]}>
            <QrCode size={19} color={Colors.purple} />
            <Label style={styles.actionText}>QR Code</Label>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void share(data.link)}
            style={({ pressed }) => [styles.primary, styles.flex, pressed && styles.pressed]}>
            <ShareNetwork weight="bold" color={Colors.surface.card} size={17} />
            <Label style={styles.whiteLabel}>Share Link</Label>
          </Pressable>
        </View>
        {qr && (
          <AppModal visible transparent animationType="fade" onRequestClose={() => setQR(false)}>
            <SafeAreaView edges={['top', 'left', 'right']} style={styles.overlay}>
              <View style={[styles.card, styles.qr]}>
                <ScrollView contentContainerStyle={styles.qrContent}>
                  <Text accessibilityRole="header" style={styles.title}>Scan to join BharatPath</Text>
                  <QRCode value={data.link} size={190} quietZone={10} />
                  <InviteCode code={data.code} />
                </ScrollView>
                <Pressable accessibilityRole="button" style={styles.primary} onPress={() => setQR(false)}>
                  <Text style={styles.whiteLabel}>Done</Text>
                </Pressable>
              </View>
            </SafeAreaView>
          </AppModal>
        )}
      </View>
      <View style={styles.stats}>
        {totals.map(({ label, value, Icon, tone }) => (
          <View key={label} style={styles.stat}>
            <View style={[styles.icon, { backgroundColor: tone.bg }]}><Icon size={18} color={tone.fg} weight="duotone" /></View>
            <View style={styles.flex}>
              <Text style={styles.title}>{count(value)}</Text>
              <Text style={styles.statLabel}>{label}</Text>
            </View>
          </View>
        ))}
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Referral history</Text>
        {!data.history.length && <Text style={styles.caption}>Your friends’ signups will appear here.</Text>}
        {data.history.map((item) => {
          const paid = item.status === 'PAID';
          const tone = paid ? Colors.green : Colors.amber;
          return (
            <View key={item.reference} style={styles.item}>
              <View style={styles.line}>
                <UserCircle size={28} weight="duotone" color={Colors.purple} />
                <View>
                  <Text style={styles.label}>#{item.reference}</Text>
                  <Text style={styles.statLabel}>{new Date(item.registered_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</Text>
                </View>
              </View>
              <Text style={[styles.badge, { color: tone.fg, backgroundColor: tone.bg }]}>
                {paid ? (item.points ? `Paid · +${count(item.points)} points` : 'Paid · 0 points') : 'Pending payment'}
              </Text>
            </View>
          );
        })}
        {data.registrations > 20 && <View style={styles.actions}>
          {offset > 0 && <Pressable accessibilityRole="button" style={styles.outline} onPress={() => setRequest({ offset: offset - 20 })}>
            <Text style={styles.actionText}>Previous</Text>
          </Pressable>}
          {offset + 20 < data.registrations && <Pressable accessibilityRole="button" style={styles.outline} onPress={() => setRequest({ offset: offset + 20 })}>
            <Text style={styles.actionText}>Next</Text>
          </Pressable>}
        </View>}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.offWhite },
  flex: { flex: 1, minWidth: 0 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.md, backgroundColor: Colors.offWhite },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, borderBottomColor: Colors.surface.hairline, borderBottomWidth: 1 },
  navTitle: { ...Typography.button, color: Colors.navy },
  back: { width: 40, height: 40, borderRadius: Radii.pill, backgroundColor: Colors.surface.card, borderColor: Colors.surface.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  spacer: { width: 40 },
  body: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingHorizontal: Spacing.lg, paddingTop: Spacing.base, paddingBottom: Spacing.xxl, gap: Spacing.opt14 },
  pressed: { opacity: 0.78 },
  intro: { gap: Spacing.xs },
  title: { ...Typography.cardTitle, color: Colors.navy },
  caption: { ...Typography.caption, fontSize: 13, lineHeight: 18, color: Colors.text.muted },
  center: { textAlign: 'center', alignSelf: 'stretch' },
  label: { ...Typography.button, color: Colors.navy, fontSize: 15 },
  hero: { paddingTop: Spacing.base, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm, borderRadius: Radii.cardLg, overflow: 'hidden' },
  art: { position: 'absolute', right: '1%', width: '52%', height: '100%', top: '0%' },
  eyebrow: { ...Typography.monoEyebrow, color: Colors.text.onNavy },
  balance: { ...Typography.displayScore, fontFamily: 'GeneralSans-Semibold', fontSize: 42, lineHeight: 48, color: Colors.text.onNavy, maxWidth: '60%' },
  rewardLink: { alignSelf: 'flex-start', flexDirection: 'row', gap: Spacing.opt6, minHeight: 44, alignItems: 'center' },
  linkLabel: { ...Typography.button, fontSize: 14, color: Colors.goldWarm },
  rewardBanner: { paddingTop: Spacing.md, paddingHorizontal: Spacing.base, paddingBottom: Spacing.xl, borderRadius: Radii.cardLg, alignItems: 'center', gap: Spacing.sm },
  heroTitle: { ...Typography.screenTitle, fontSize: 24, lineHeight: 30, textAlign: 'center', color: Colors.text.onNavy },
  balancePill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.15)', paddingVertical: Spacing.sm, paddingHorizontal: Spacing.base, borderRadius: Radii.pill, gap: Spacing.sm },
  card: { padding: Spacing.base, gap: Spacing.md, backgroundColor: Colors.surface.card, borderRadius: Radii.card, borderWidth: 1, borderColor: Colors.surface.border },
  ticket: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, alignItems: 'center', justifyContent: 'space-between', borderRadius: Radii.input, borderStyle: 'dashed', borderWidth: 1, borderColor: '#B8A9E2', backgroundColor: '#F7F4FD', paddingHorizontal: Spacing.opt10 },
  code: { ...Typography.monoNumber, fontSize: 14, color: Colors.indigoSemantic.fg, paddingVertical: Spacing.sm },
  copy: { minWidth: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 46, gap: Spacing.xs },
  actions: { flexDirection: 'row', gap: Spacing.sm },
  outline: { flexDirection: 'row', paddingHorizontal: Spacing.sm, gap: Spacing.opt6, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: Radii.pill, borderWidth: 1, borderColor: '#B8A9E2' },
  primary: { flexDirection: 'row', paddingHorizontal: Spacing.sm, gap: Spacing.opt6, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: Radii.pill, borderWidth: 1, borderColor: Colors.purple, backgroundColor: Colors.purple },
  actionText: { ...Typography.button, flexShrink: 1, fontSize: 14, color: Colors.purple },
  whiteLabel: { ...Typography.button, flexShrink: 1, fontSize: 15, color: Colors.text.onNavy, textAlign: 'center' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.lg, backgroundColor: 'rgba(10,25,49,0.5)' },
  qr: { width: '100%', maxWidth: 390, maxHeight: '94%' },
  qrContent: { alignItems: 'center', gap: Spacing.md },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  stat: { flexDirection: 'row', alignItems: 'center', flexBasis: '46%', flexGrow: 1, gap: Spacing.sm, backgroundColor: Colors.surface.card, padding: Spacing.opt10, borderRadius: Radii.input, borderWidth: 1, borderColor: Colors.surface.border },
  statLabel: { ...Typography.caption, fontSize: 12, lineHeight: 16, color: Colors.text.muted },
  icon: { width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  stepIcon: { width: 40, height: 40, borderRadius: Radii.iconWell, backgroundColor: Colors.indigoSemantic.bg },
  item: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: Spacing.sm, alignItems: 'center', borderTopWidth: 1, borderTopColor: Colors.surface.hairline, paddingTop: Spacing.md },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.opt10 },
  badge: { ...Typography.bodyMedium, fontSize: 12, lineHeight: 16, paddingVertical: Spacing.opt6, paddingHorizontal: Spacing.opt10, borderRadius: Radii.pill, overflow: 'hidden' },
});
