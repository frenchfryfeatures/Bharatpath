import React, { useEffect, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { JobDescriptionLinks, openJobWebsite } from '@/components/jobs/JobDescriptionLinks';
import { getBaseUrl } from '@/services/api/client';
import { Colors } from '@/theme/tokens';

type JobSummary = {
  id: string;
  title: string;
  company: string;
  locations: string[];
  department: string | null;
  employment_type: string | null;
  work_mode: string | null;
};

type JobDetail = JobSummary & {
  description: string;
  apply_url: string;
  posted_at: string | null;
  posted_label: string | null;
  valid_through: string | null;
  requisition_id: string | null;
  compensation: { minimum_minor: number | null; maximum_minor: number | null; period: string | null } | null;
};


async function request<T>(suffix: string, signal: AbortSignal): Promise<T | null> {
  const response = await fetch(`${getBaseUrl()}/public/external-jobs${suffix}`, { signal });
  if (response.status === 404 && suffix.startsWith('/')) return null;
  if (!response.ok) throw new Error('Could not load company listings.');
  return response.json();
}

function useData<T>(suffix: string) {
  const [result, setResult] = useState<{ key: string; data?: T | null; error?: true }>();
  const [retry, setRetry] = useState(0);
  const key = `${suffix}#${retry}`;

  useEffect(() => {
    const controller = new AbortController();
    void request<T>(suffix, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ key, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, error: true });
    });
    return () => controller.abort();
  }, [key, suffix]);

  return { result: result?.key === key ? result : undefined, retry: () => setRetry((count) => count + 1) };
}

function LoadState({ error, onRetry }: { error?: boolean; onRetry: () => void }) {
  return error ? (
    <View style={styles.section}>
      <Text style={styles.secondary}>Company listings could not be loaded.</Text>
      <Pressable accessibilityRole="button" onPress={onRetry}><Text style={styles.link}>Try again</Text></Pressable>
    </View>
  ) : <ActivityIndicator style={styles.section} color={Colors.navy} accessibilityLabel="Loading company listings" />;
}

function labelDate(value: string | null) {
  return value ? new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium', timeZone: 'Asia/Kolkata',
  }).format(new Date(value)) : null;
}

function ExternalJobDetails({ id }: { id: string }) {
  const { result, retry } = useData<JobDetail>('/' + encodeURIComponent(id));
  if (!result || result.error) return <LoadState error={result?.error} onRetry={retry} />;
  const job = result.data;
  if (!job) return <Text style={styles.section}>This company listing is no longer available.</Text>;

  return <View style={styles.fill}>
    <ScrollView contentContainerStyle={styles.section}>
      <Text style={styles.heading}>{job.title}</Text>
      <Text style={styles.title}>{job.company}</Text>
      <Text style={styles.secondary}>{[...job.locations, job.employment_type, job.work_mode, job.department].filter(Boolean).join(' · ')}</Text>
      {!job.compensation && <Text style={styles.secondary}>Salary not disclosed</Text>}
      {(job.posted_at || job.posted_label) && <Text style={styles.secondary}>{labelDate(job.posted_at) ?? job.posted_label}</Text>}
      {job.valid_through && <Text style={styles.secondary}>Apply by {labelDate(job.valid_through)}</Text>}
      {job.requisition_id && <Text style={styles.secondary}>Requisition {job.requisition_id}</Text>}
      <Text style={styles.title}>Job description</Text>
      <JobDescriptionLinks text={job.description || 'Read the full job description on the company’s career site.'} style={styles.body} />
    </ScrollView>
    <Pressable accessibilityRole="button" style={styles.apply} onPress={() => {
      void fetch(getBaseUrl() + "/public/external-jobs/" + job.id + "/apply-click?surface=student_mobile", { method: "POST" }).catch(() => {});
      void openJobWebsite(job.apply_url);
    }}>
      <Text style={styles.applyLabel}>Apply on company site</Text>
    </Pressable>
  </View>;
}

export default function ExternalJobsRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!id) return <Redirect href="/jobs" />;
  return <SafeAreaView style={styles.root}>
    <Pressable style={styles.section} accessibilityRole="button" onPress={() => {
      if (router.canGoBack()) router.back();
      else router.replace('/jobs');
    }}><Text style={styles.link}>Back to jobs</Text></Pressable>
    <ExternalJobDetails id={id} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  fill: { flex: 1 },
  section: { paddingHorizontal: 20, paddingVertical: 12, gap: 10 },
  heading: { fontSize: 27, fontWeight: '700', color: Colors.navy },
  title: { fontSize: 17, fontWeight: '600', color: Colors.navy },
  secondary: { color: '#5f6b80', fontSize: 14 },
  body: { color: Colors.navy, fontSize: 15, lineHeight: 23 },
  link: { color: '#2751a4', fontWeight: '600' },
  apply: { backgroundColor: Colors.navy, padding: 14, borderRadius: 12, margin: 20, alignItems: 'center' },
  applyLabel: { color: '#fff', fontWeight: '700' },
});
