import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, Sparkle, WarningCircle } from 'phosphor-react-native';
import { getResumeImport,describeFact,type ResumeImport,savePrimaryResume } from '@/services/api/career';
import { confirmResumeVersion } from '@/services/api/resume';
import { logger } from '@/utils/logger';

export function PaidScoringScreen({
  versionId,
  onConfirmed,
  onContinue,
  onBack,
}: {
  versionId: string;
  onContinue: () => void;
  onConfirmed: (confirmedAt: string) => void;
  onBack: () => void;
}) {

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [review,setReview]=useState<ResumeImport|null>(null);
  const [attempt,retry]=useState(0);
  React.useEffect(()=>{
    let active=true;
    setReview(null);
    setError('');
    void getResumeImport(versionId).then(value=>{if(active)setReview(value);}).catch(()=>{
      if(active)setError('Couldn’t compare your profile. Tap Save to retry.');
    });
    return ()=>{active=false;};
  },[versionId,attempt]);
  const start = async (score: boolean) => {
    if (!review) {retry(i=>i+1);return;}
    setBusy(true);
    setError('');
    logger.step('PaidScoringScreen', `Confirming resume version for scoring: ${versionId}`);
    try {
      await savePrimaryResume(versionId,review.revision);
      if (!score) return onContinue();
      const result = await confirmResumeVersion(versionId);
      logger.step('PaidScoringScreen', `Resume version confirmed: ${versionId}`, result);
      onConfirmed(result.confirmed_at);
    } catch (failure) {
      setReview(null);
      logger.error('PaidScoringScreen', `Failed to confirm resume version ${versionId}`, failure);
      setError(
        failure instanceof Error
          ? failure.message
          : 'Scoring could not start. Confirm your membership is active and try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <StatusBar style="dark" animated />
      <View style={styles.content}>
        <View style={styles.icon}>
          <Sparkle size={30} color="#5F4DB2" weight="fill" />
        </View>
        <Text style={styles.title}>Save your primary resume</Text>
        <Text style={styles.subtitle}>
          This document will be used for new applications. Saving also updates shared profile details.
        </Text>
        {review && !review.readable ? <Text>We couldn’t read this file. Only your resume will change.</Text> :
          review && Object.keys(review.changes).length>0 && <ScrollView style={{maxHeight:220}}>{Object.entries(review.changes).map(([key,v])=>
            <View key={key}><Text style={{fontWeight:'700'}}>{key.replace('_',' ')}</Text><Text>Before · {describeFact(v.before)}</Text><Text>After · {describeFact(v.after)}</Text></View>)}</ScrollView>}
        {busy ? <ActivityIndicator size="large" color="#5F4DB2" /> : null}
        {error ? (
          <View style={styles.error}>
            <WarningCircle size={18} color="#993A22" weight="fill" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        <Pressable style={styles.primary} disabled={busy} onPress={() => void start(false)}>
          <Text style={styles.primaryText}>Save and continue</Text>
        </Pressable>
        <Pressable style={styles.back} disabled={busy} onPress={() => void start(true)}>
          <Text style={styles.backText}>Save and score · 1 update</Text>
        </Pressable>
        <Pressable
          style={styles.back}
          onPress={onBack}
          disabled={busy}
          accessibilityRole="button"
        >
          <ArrowLeft size={18} color="#0A1931" weight="bold" />
          <Text style={styles.backText}>Back to review</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFCF7' },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 18,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 28,
    lineHeight: 34,
    color: '#0A1931',
  },
  subtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    lineHeight: 23,
    color: '#3A4761',
  },
  error: {
    flexDirection: 'row',
    gap: 10,
    borderRadius: 14,
    backgroundColor: '#FCEDE9',
    padding: 14,
  },
  errorText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#8F3B3B',
  },
  primary: {
    minHeight: 54,
    borderRadius: 28,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: '#FFFFFF',
  },
  back: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  backText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: '#0A1931',
  },
});
