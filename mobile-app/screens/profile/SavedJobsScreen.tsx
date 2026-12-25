/**
 * BharatPath - Saved jobs (2026-12-01).
 *
 * Every job the candidate bookmarked, most recent first, from
 * `GET /candidate/saved-jobs`. Each card opens the job, and its filled
 * bookmark removes it in one tap -- the card leaves at once, with Undo.
 *
 * A job that closed (or whose employer was suspended) stays on the list as
 * "No longer open": it can be removed, but not opened or saved again,
 * because its detail screen would answer 404.
 *
 * The list stays in step with the bookmark on every other screen through the
 * saved-jobs store: unsaving a job elsewhere takes it off here, and the list
 * is fetched again whenever the screen comes back into view.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  ArrowLeft,
  BookmarkSimple,
  Briefcase,
  ChatCircleText,
  MapPin,
  Wallet,
} from 'phosphor-react-native';
import { Colors } from '@/theme/tokens';
import type { SavedJob } from '@/types/job';
import { ApiError } from '@/services/api/client';
import { listSavedJobs, setJobSaved, subscribeToSavedJobs } from '@/services/api/savedJobs';
import { AppToast } from '@/components/feedback/AppToast';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ScreenSkeleton } from '@/components/feedback/ScreenSkeleton';
import {
  formatSalaryRangePaise,
  getInitials,
  workModeLabel,
} from '@/utils/helpers';

const PURPLE = '#5F4DB2';
const PAGE_SIZE = 20;

export interface SavedJobsScreenProps {
  onBack?: () => void;
  onOpenJob?: (jobId: string) => void;
  onBrowseJobs?: () => void;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };

/** A 404 with no code is a route the server lacks, not a missing job. */
function loadErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 404 && !err.code) {
    return 'Saved jobs is not available yet. Please try again later.';
  }
  return 'Could not load your saved jobs. Pull down to try again.';
}

function savedAgo(iso: string): string {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return 'Saved';
  const days = Math.floor((Date.now() - ms) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'Saved today';
  if (days === 1) return 'Saved yesterday';
  if (days < 30) return `Saved ${days} days ago`;
  return `Saved ${new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}

export function SavedJobsScreen({ onBack, onOpenJob, onBrowseJobs }: SavedJobsScreenProps) {
  const [items, setItems] = useState<SavedJob[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Ids the candidate just removed here, so a reload that races the DELETE
  // does not put the card back.
  const removing = useRef(new Set<string>());
  const loadId = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh') => {
    const id = ++loadId.current;
    if (mode === 'refresh') setRefreshing(true);
    try {
      const page = await listSavedJobs(null, PAGE_SIZE);
      if (id !== loadId.current) return;
      setItems(page.items.filter((job) => !removing.current.has(job.id)));
      setCursor(page.next_cursor);
      setState({ kind: 'ready' });
    } catch (err) {
      if (id !== loadId.current) return;
      // Keep what is already on screen; only an empty screen shows the error.
      setState((prev) =>
        prev.kind === 'ready' && mode === 'refresh'
          ? prev
          : { kind: 'error', message: loadErrorMessage(err) },
      );
      if (mode === 'refresh') AppToast.error(loadErrorMessage(err));
    } finally {
      if (id === loadId.current) setRefreshing(false);
    }
  }, []);

  // Fetch on every visit: a job may have been saved or closed meanwhile.
  useFocusEffect(
    useCallback(() => {
      void load('initial');
    }, [load]),
  );

  // Unsaving a job anywhere else takes it off this list.
  useEffect(
    () =>
      subscribeToSavedJobs((jobId, saved) => {
        if (!saved) setItems((prev) => prev.filter((job) => job.id !== jobId));
      }),
    [],
  );

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore || state.kind !== 'ready') return;
    setLoadingMore(true);
    try {
      const page = await listSavedJobs(cursor, PAGE_SIZE);
      setItems((prev) => {
        const seen = new Set(prev.map((job) => job.id));
        return [
          ...prev,
          ...page.items.filter((job) => !seen.has(job.id) && !removing.current.has(job.id)),
        ];
      });
      setCursor(page.next_cursor);
    } catch {
      AppToast.error('Could not load more saved jobs.');
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, state.kind]);

  const remove = useCallback(async (job: SavedJob) => {
    if (removing.current.has(job.id)) return;
    removing.current.add(job.id);
    const index = items.findIndex((j) => j.id === job.id);
    setItems((prev) => prev.filter((j) => j.id !== job.id));
    const putBack = () =>
      setItems((prev) => {
        if (prev.some((j) => j.id === job.id)) return prev;
        const next = [...prev];
        next.splice(Math.min(Math.max(index, 0), next.length), 0, job);
        return next;
      });
    try {
      await setJobSaved(job.id, false);
      removing.current.delete(job.id);
      if (job.is_open) {
        AppToast.show('Removed from saved jobs', 'success', 5000, {
          label: 'Undo',
          onPress: () => {
            putBack();
            setJobSaved(job.id, true).catch(() => {
              setItems((prev) => prev.filter((j) => j.id !== job.id));
              AppToast.error('Could not save this job again.');
            });
          },
        });
      } else {
        AppToast.success('Removed from saved jobs');
      }
    } catch {
      removing.current.delete(job.id);
      putBack();
      AppToast.error('Could not remove this job. Try again.');
    }
  }, [items]);

  const header = (
    <View style={styles.headerBlock}>
      <View style={styles.topBar}>
        <Pressable
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ArrowLeft size={16} color={Colors.navy} weight="bold" />
        </Pressable>
        <Text style={styles.topBarTitle}>Saved jobs</Text>
      </View>
      <Text style={styles.mainTitle}>Jobs you bookmarked</Text>
      <Text style={styles.subtitle}>
        Only you can see this list. Tap the bookmark to remove a job.
      </Text>
    </View>
  );

  if (state.kind === 'loading' && items.length === 0) {
    return (
      <View style={styles.root}>
        <StatusBar style="dark" animated />
        <SafeAreaView style={styles.safeArea} edges={['top']}>
          <View style={styles.padded}>{header}</View>
          <ScreenSkeleton blocks={3} />
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <FlatList
          data={items}
          keyExtractor={(job) => job.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={header}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          renderItem={({ item }) => (
            <SavedJobCard
              job={item}
              onOpen={() => onOpenJob?.(item.id)}
              onRemove={() => void remove(item)}
            />
          )}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? <ActivityIndicator style={styles.footerSpinner} color={PURPLE} /> : null
          }
          ListEmptyComponent={
            state.kind === 'error' ? (
              <EmptyState
                icon={<BookmarkSimple size={24} color={PURPLE} weight="duotone" />}
                title="Something went wrong"
                subtitle={state.message}
              />
            ) : (
              <EmptyState
                icon={<BookmarkSimple size={24} color={PURPLE} weight="duotone" />}
                title="No saved jobs yet"
                subtitle="Tap the bookmark on any job to keep it here for later."
                action={
                  onBrowseJobs ? (
                    <Pressable
                      style={({ pressed }) => [styles.browseButton, pressed && styles.pressed]}
                      onPress={onBrowseJobs}
                      accessibilityRole="button"
                    >
                      <Text style={styles.browseButtonText}>Browse jobs</Text>
                    </Pressable>
                  ) : undefined
                }
              />
            )
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load('refresh')}
              tintColor={PURPLE}
              colors={[PURPLE]}
            />
          }
        />
      </SafeAreaView>
    </View>
  );
}

function SavedJobCard({
  job,
  onOpen,
  onRemove,
}: {
  job: SavedJob;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const employer = job.employer_name || 'Employer';
  const place = [job.location, workModeLabel(job.work_mode)].filter(Boolean).join(' · ');
  const salary =
    job.salary_disclosed === false
      ? 'Salary not disclosed'
      : job.pay_kind==="INCENTIVE_ONLY"?"Incentive only":formatSalaryRangePaise(job.salary_min_minor, job.salary_max_minor);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        !job.is_open && styles.cardClosed,
        pressed && job.is_open && styles.cardPressed,
      ]}
      onPress={job.is_open ? onOpen : undefined}
      disabled={!job.is_open}
      accessibilityRole="button"
      accessibilityLabel={`${job.title} at ${employer}${job.is_open ? '' : ', no longer open'}`}
    >
      <View style={styles.cardHeader}>
        <View style={styles.monogram}>
          {job.employer_logo_url && !logoFailed ? (
            <Image
              source={{ uri: job.employer_logo_url }}
              style={styles.logo}
              resizeMode="contain"
              onError={() => setLogoFailed(true)}
              accessibilityLabel={`${employer} logo`}
            />
          ) : (
            <Text style={styles.initials}>{getInitials(employer)}</Text>
          )}
        </View>
        <View style={styles.heading}>
          <Text style={styles.title} numberOfLines={2}>
            {job.title}
          </Text>
          <Text style={styles.employer} numberOfLines={1}>
            {employer}
          </Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.bookmarkButton, pressed && styles.pressed]}
          onPress={onRemove}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${job.title} from saved jobs`}
        >
          <BookmarkSimple size={20} color={PURPLE} weight="fill" />
        </Pressable>
      </View>

      <View style={styles.facts}>
        {place ? (
          <View style={styles.fact}>
            <MapPin size={14} color="#5F6B80" weight="bold" />
            <Text style={styles.factText} numberOfLines={1}>
              {place}
            </Text>
          </View>
        ) : null}
        <View style={styles.fact}>
          <Wallet size={14} color="#5F6B80" weight="bold" />
          <Text style={styles.factText} numberOfLines={1}>
            {salary}
          </Text>
        </View>
        {job.ai_interview ? (
          <View style={styles.fact}>
            <ChatCircleText size={14} color={Colors.brandAccent} weight="fill" />
            <Text style={styles.factText} numberOfLines={1}>AI Interview</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.cardFooter}>
        {job.is_open ? (
          <View style={styles.openPill}>
            <Briefcase size={12} color={Colors.green.fg} weight="bold" />
            <Text style={styles.openPillText}>Open</Text>
          </View>
        ) : (
          <View style={styles.closedPill}>
            <Text style={styles.closedPillText}>No longer open</Text>
          </View>
        )}
        <Text style={styles.savedAgo}>{savedAgo(job.saved_at)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFCF7' },
  safeArea: { flex: 1 },
  padded: { paddingHorizontal: 20, paddingTop: 12 },
  listContent: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, flexGrow: 1 },
  headerBlock: { gap: 4, paddingBottom: 16 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12 },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBarTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: Colors.navy,
  },
  mainTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: Colors.navy,
  },
  subtitle: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: '#5F6B80' },
  separator: { height: 12 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2DCF6',
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  cardPressed: { borderColor: '#B8A9EE', backgroundColor: '#FBF9FF' },
  cardClosed: { backgroundColor: '#FAF8F4', borderColor: '#E7E0D4' },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  monogram: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F1EAF7',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  logo: { width: '100%', height: '100%', backgroundColor: '#FFFFFF' },
  initials: { fontFamily: 'GeneralSans-Bold', fontSize: 15, lineHeight: 18, color: PURPLE },
  heading: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 21, color: Colors.navy },
  employer: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: '#5F6B80' },
  bookmarkButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PURPLE,
    backgroundColor: '#F1EAF7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  facts: { gap: 6 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  factText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.navy,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#F0ECE4',
    paddingTop: 10,
  },
  openPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: Colors.green.bg,
  },
  openPillText: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 16, color: Colors.green.fg },
  closedPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#EFEBE4',
  },
  closedPillText: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 16, color: '#6E7889' },
  savedAgo: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 16, color: '#6E7889' },
  footerSpinner: { paddingVertical: 16 },
  browseButton: {
    marginTop: 8,
    backgroundColor: PURPLE,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  browseButtonText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 18, color: '#FFFFFF' },
});
