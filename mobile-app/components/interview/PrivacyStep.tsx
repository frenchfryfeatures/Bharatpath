import React, { useCallback, useState } from 'react';
import { BackHandler, View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft, CaretDown, CaretUp, Check, FileText } from 'phosphor-react-native';
import { Colors } from '@/theme/tokens';
import { CONTACT_EMAIL } from '@/utils/contact';
import { interviewPrivacy, privacySummary } from '@/utils/interviewPrivacy';

type Props = {
  video: boolean;
  busy?: boolean;
  /** Why going on did not work. */
  error?: string | null;
  onBack: () => void;
  onContinue: () => void;
};

export function PrivacyStep({ video, busy = false, error = null, onBack, onContinue }: Props) {
  const [checked, setChecked] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const router = useRouter();
  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack]));
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.page}>
        <Pressable accessibilityRole="button" style={styles.back} onPress={onBack}>
          <ArrowLeft size={17} color={Colors.text.muted} />
          <Text style={styles.body}>Back</Text>
        </Pressable>
        <Text style={styles.mode}>{video ? 'Video' : 'Audio'} interview</Text>
        <Text accessibilityRole="header" style={styles.heading}>Interview privacy</Text>
        {privacySummary(video).map((line) => <Text key={line} style={styles.body}>{line}</Text>)}
        <View style={styles.details}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={styles.toggle}>
            <FileText size={17} color={Colors.indigoSemantic.fg} />
            <Text style={styles.detailLabel}>Recording and data details</Text>
            {expanded ? <CaretUp size={16} color={Colors.brandAccent} /> : <CaretDown size={16} color={Colors.brandAccent} />}
          </Pressable>
          {expanded && interviewPrivacy(video, CONTACT_EMAIL).map(([title, ...points]) => (
            <View key={title} style={styles.detail}>
              <Text accessibilityRole="header" style={styles.title}>{title}</Text>
              {points.map((point) => (
                <View key={point} style={styles.point}>
                  <View style={styles.dot} />
                  <Text style={styles.pointText}>{point}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
        <View style={styles.row}>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }}
            accessibilityLabel="I agree to the interview recording terms and the BharatPath Privacy Policy"
            onPress={() => setChecked(!checked)} hitSlop={10} style={[styles.box, checked && styles.selected]}>
            {checked && <Check size={15} weight="bold" color={Colors.button.primaryText} />}
          </Pressable>
          <Text style={[styles.body, styles.agreement]}>
            <Text onPress={() => setChecked(!checked)}>I have read and agree to the interview recording terms and the BharatPath </Text>
            <Text accessibilityRole="link" onPress={() => router.push('/privacy-policy')}
              style={[styles.link, styles.policy]}>Privacy Policy</Text>.
          </Text>
        </View>
        {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !checked || busy }} disabled={!checked || busy}
          onPress={() => checked && !busy && onContinue()} style={[styles.button, checked && styles.selected]}>
          <Text style={[styles.title, { color: checked ? Colors.button.primaryText : Colors.indigoSemantic.fg }]}>Continue</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.surface.card },
  page: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 36, gap: 14, maxWidth: 520, width: '100%', alignSelf: 'center' },
  back: { flexDirection: 'row', gap: 8, alignItems: 'center', alignSelf: 'flex-start', minHeight: 44 },
  mode: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: Colors.brandAccent },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 26, color: Colors.navy, marginTop: -10 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, color: Colors.navy },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.text.primary },
  details: { overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: '#E3DCF3' },
  detail: { gap: 8, marginHorizontal: 14, paddingVertical: 14, borderTopWidth: 1, borderTopColor: '#EEEAF6' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#F8F6FF' },
  detailLabel: { flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: Colors.indigoSemantic.fg },
  point: { flexDirection: 'row', gap: 8 },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 8, backgroundColor: Colors.brandAccent },
  pointText: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: Colors.text.primary },
  link: { fontFamily: 'GeneralSans-Medium', color: Colors.brandAccent, fontSize: 14 },
  policy: { textDecorationLine: 'underline' },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  agreement: { flex: 1, fontSize: 14, lineHeight: 20, color: Colors.navy },
  box: { width: 20, height: 20, borderWidth: 1, borderRadius: 2, borderColor: Colors.text.muted, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: Colors.button.primaryBg, borderColor: Colors.button.primaryBg },
  error: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#993A22' },
  button: { backgroundColor: Colors.indigoSemantic.bg, padding: 14, alignItems: 'center', borderRadius: 28 },
});
