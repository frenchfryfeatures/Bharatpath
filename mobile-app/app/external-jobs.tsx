import React, { useEffect, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CompanyApplyButton, JobDetailLayout, Section, type JobDisplay } from '@/screens/jobs/JobDetailScreen';
import { externalSalaryLabel } from '@/components/jobs/JobCard';
import type { ExternalJobSummary } from '@/types/job';
import { openJobWebsite } from '@/components/jobs/JobDescriptionLinks';
import { getBaseUrl } from '@/services/api/client';
import { Colors } from '@/theme/tokens';

type JobDetail = ExternalJobSummary & {
  description: string;
  apply_url: string;
  source_url: string;
  department: string | null;
  work_schedule: string | null;
  experience_min_years: number | null;
  experience_max_years: number | null;
  qualifications: string[];
  requisition_id: string | null;
  last_verified_at: string;
  source_updated_at: string | null;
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
  const router = useRouter();
  const { result, retry } = useData<JobDetail>('/' + encodeURIComponent(id));
  const job = result?.data;
  const onBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/jobs');
  };

  if (!job) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.root}>
        <Pressable style={styles.section} accessibilityRole="button" onPress={onBack}>
          <Text style={styles.link}>Back to jobs</Text>
        </Pressable>
        {!result || result.error ? <LoadState error={result?.error} onRetry={retry} /> :
          <Text style={styles.section}>This company listing is no longer available.</Text>}
      </SafeAreaView>
    );
  }

  const mode = job.work_mode?.toUpperCase();
  const display: JobDisplay = {
    id: job.id,
    title: job.title,
    employer_name: job.company,
    description: job.description || 'Read the full job description on the company’s career site.',
    skills: job.skills,
    location: job.locations[0] ?? null,
    work_mode: mode === 'REMOTE' || mode === 'HYBRID' || mode === 'FIELD' || mode === 'ONSITE' ? mode : null,
    salary_min_minor: job.compensation?.minimum_minor ?? 0,
    salary_max_minor: job.compensation?.maximum_minor ?? 0,
    salaryLabel: externalSalaryLabel(job),
    experience_min_months: job.experience_min_years == null ? null : job.experience_min_years * 12,
    details: {
      basics: { department: job.department ?? '', employment_type: job.employment_type ?? '' },
      location: { additional_locations: job.locations.slice(1) },
      compensation: { experience_max_months: job.experience_max_years == null ? null : job.experience_max_years * 12 },
      content: { required_qualifications: job.qualifications },
      application: { method: 'EXTERNAL', deadline: job.valid_through },
    },
  };
  const apply = () => {
    void fetch(getBaseUrl() + '/public/external-jobs/' + job.id + '/apply-click?surface=student_mobile', { method: 'POST' }).catch(() => {});
    void openJobWebsite(job.apply_url);
  };
  const posted = labelDate(job.posted_at) ?? job.posted_label;

  return (
    <JobDetailLayout
      job={display}
      onBack={onBack}
      source={
        <Section title="Company listing">
          {job.work_schedule && <Text style={styles.secondary}>{job.work_schedule}</Text>}
          {job.work_mode && !display.work_mode && <Text style={styles.secondary}>{job.work_mode}</Text>}
          {posted && <Text style={styles.secondary}>Posted {posted}</Text>}
          {job.requisition_id && <Text style={styles.secondary}>Requisition {job.requisition_id}</Text>}
          {job.source_updated_at && <Text style={styles.secondary}>Source updated {labelDate(job.source_updated_at)}</Text>}
          {job.last_verified_at && <Text style={styles.secondary}>Last verified {labelDate(job.last_verified_at)}</Text>}
          <Pressable accessibilityRole="link" onPress={() => void openJobWebsite(job.source_url)}>
            <Text style={styles.link}>View original listing ↗</Text>
          </Pressable>
        </Section>
      }
      footer={<CompanyApplyButton onApply={apply} />}
    />
  );
}

export default function ExternalJobsRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id ? <ExternalJobDetails id={id} /> : <Redirect href="/jobs" />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.offWhite },
  section: { paddingHorizontal: 20, paddingVertical: 12, gap: 10 },
  secondary: { fontFamily: 'GeneralSans-Regular', color: '#5F6B80', fontSize: 14, lineHeight: 22 },
  link: { fontFamily: 'GeneralSans-Semibold', color: Colors.brandAccent, paddingVertical: 10 },
});
