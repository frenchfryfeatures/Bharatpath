import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ArrowRight } from 'phosphor-react-native';
import { JobCard } from '@/components/jobs/JobCard';
import { RankedItem } from './RankedItem';
import { rankingEvent,getRelatedJobs,getRecommendedJobs, type RecommendationKind } from '@/services/api/jobs';
import { isSubscriptionRequiredError } from '@/services/api/courses';
import { readScreenCache, writeScreenCache } from '@/services/cache/screenCache';
import { Colors, Spacing, Typography } from '@/theme/tokens';
import { JOB_CAROUSEL_GAP, jobCarouselLayout } from '@/utils/jobCarouselLayout';
import { matchReasonText } from '@/utils/matchReasons';

const ACCENT = '#4B2AC4';
interface RecommendedJobsSectionProps {
  kind: RecommendationKind;
  variant?: 'home' | 'detail';
  onJobPress?: (id: string, exposure?: string) => void;
  onBrowseJobs?: () => void;
  limit?: number;
  excludeJobId?: string;
  heading?: string;
  cardHeight?: number;
  onCardHeightChange?: (kind: RecommendationKind, height: number) => void;
  /** Bump to refetch, e.g. on the parent's pull-to-refresh. */
  refreshKey?: number;
}

export function RecommendedJobsSection({
  kind,
  variant = 'detail',
  onJobPress,
  onBrowseJobs,
  limit = 12,
  excludeJobId,
  heading,
  cardHeight,
  onCardHeightChange,
  refreshKey = 0,
}: RecommendedJobsSectionProps) {
  const { width } = useWindowDimensions();
  const [availableWidth, setAvailableWidth] = useState(width - 2 * Spacing.lg);
  const onHome = variant === 'home';
  const similar = kind === 'similar-to-applied';
  const homeTitle = similar ? 'Similar Jobs' : 'Recommended Jobs';
  const defaultTitle = similar
    ? 'Similar to jobs you’ve applied for'
    : 'Jobs relevant to your profile';
  const title = heading ?? (onHome ? homeTitle : defaultTitle);
  const subtitle = similar ? 'Based on jobs you’ve applied for' : 'Based on your profile';
  const cacheKey = `recommended:${kind}:${limit}:${excludeJobId ?? ''}`;

  return (
    <RecommendationResults
      key={cacheKey}
      cacheKey={cacheKey}
      kind={kind}
      title={onHome ? `${title}. ${subtitle}` : title}
      availableWidth={availableWidth}
      cardHeight={cardHeight}
      onCardHeightChange={onCardHeightChange}
      limit={limit}
      excludeJobId={excludeJobId}
      refreshKey={refreshKey}
      onJobPress={onJobPress}
      onlyWithJobs={similar || excludeJobId !== undefined}
      style={[styles.section, onHome && styles.homeSection]}
    >
      <View style={styles.intro} onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, onHome && styles.homeTitle]}>
            {title}
          </Text>
          {onBrowseJobs && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View all jobs"
              hitSlop={8}
              onPress={onBrowseJobs}
              style={({ pressed }) => [styles.browse, pressed && styles.pressed]}
            >
              <Text style={styles.link}>{onHome ? 'View all' : 'See all jobs'}</Text>
              <ArrowRight size={15} weight="bold" color={ACCENT} />
            </Pressable>
          )}
        </View>
        {onHome && <Text style={styles.subtitle}>{subtitle}</Text>}
      </View>
    </RecommendationResults>
  );
}

type RecommendationResponse = Awaited<ReturnType<typeof getRecommendedJobs>>;

interface RecommendationResultsProps {
  cacheKey: string;
  kind: RecommendationKind;
  title: string;
  availableWidth: number;
  cardHeight?: number;
  onCardHeightChange?: (kind: RecommendationKind, height: number) => void;
  limit: number;
  excludeJobId?: string;
  refreshKey: number;
  onJobPress?: (id: string, exposure?: string) => void;
  /** Draw nothing, heading included, until there are jobs to show. */
  onlyWithJobs: boolean;
  style: StyleProp<ViewStyle>;
  /** The section's heading. */
  children: React.ReactNode;
}

function RecommendationResults({
  cacheKey,
  kind,
  title,
  availableWidth,
  cardHeight,
  onCardHeightChange,
  limit,
  excludeJobId,
  refreshKey,
  onJobPress,
  onlyWithJobs,
  style,
  children,
}: RecommendationResultsProps) {
  const [result, setResult] = useState(() => readScreenCache<RecommendationResponse>(cacheKey));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<false | 'failed' | 'membership'>(false);
  const [revision, setRevision] = useState(0);
  const [measuredHeights, setMeasuredHeights] = useState<Record<string, number>>({});

  const tallestCard = error === 'membership' ? 0 : Math.max(0, ...(result?.items.map((job) => measuredHeights[job.id] ?? 0) ?? []));
  useEffect(() => {
    onCardHeightChange?.(kind, tallestCard);
  }, [kind, onCardHeightChange, tallestCard]);

  const measureCard = useCallback((id: string, height: number) => {
    setMeasuredHeights((current) => current[id] === height ? current : { ...current, [id]: height });
  }, []);

  useFocusEffect(useCallback(() => {
    // Both pull-to-refresh and retry invalidate the focused request.
    void refreshKey;
    void revision;
    let active = true;
    setLoading(true);
    setError(false);
    void (excludeJobId ? getRelatedJobs(excludeJobId,limit) : getRecommendedJobs(kind,limit))
      .then((data) => {
        if (!active) return;
        const next = { ...data, items: data.items.filter((job) => job.id !== excludeJobId).slice(0, limit) };
        setResult(next);
        writeScreenCache(cacheKey, next);
      })
      .catch((cause) => {
        if (active) setError(isSubscriptionRequiredError(cause) ? 'membership' : 'failed');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [cacheKey, excludeJobId, kind, limit, refreshKey, revision]));

  // Similar jobs are an extra. A page without any does not mention them.
  if (onlyWithJobs && (error === 'membership' || !result?.items.length)) return null;

  const section = (content: React.ReactNode) => <View style={style}>{children}{content}</View>;
  if (loading && !result) {
    return section(<ActivityIndicator color={ACCENT} accessibilityLabel={`Loading ${title}`} />);
  }
  if (error === 'membership') {
    return section(<View style={styles.empty}><Text style={styles.body}>You’ll see jobs here when your membership is active.</Text></View>);
  }
  // Jobs already on the page stay when a refresh fails.
  if (error && !result) {
    return section(
      <View style={styles.empty}>
        <Text style={styles.body}>We couldn’t load these recommendations.</Text>
        <Pressable accessibilityRole="button" onPress={() => setRevision((value) => value + 1)}>
          <Text style={styles.link}>Try again</Text>
        </Pressable>
      </View>,
    );
  }
  if (!result?.items.length) {
    const message = result?.has_basis
      ? 'No matching jobs right now. Check back as new roles are posted.'
      : 'Add your skills, experience and preferences to your profile to see relevant jobs.';
    return section(<View style={styles.empty}><Text style={styles.body}>{message}</Text></View>);
  }

  const layout = jobCarouselLayout(availableWidth, cardHeight !== undefined || result.items.length > 1);
  return section(
    <ScrollView
      horizontal
      style={styles.carousel}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustContentInsets={false}
      snapToInterval={layout.width + JOB_CAROUSEL_GAP}
      decelerationRate="fast"
      accessibilityLabel={title}
    >
      {result.items.map((job) => (
        <RankedItem key={job.id} id={job.exposure_id}><JobCard
          style={[styles.carouselCard, cardHeight !== undefined && { minHeight: cardHeight }]}
          carouselLayout={layout}
          onContentHeightChange={onCardHeightChange ? (height) => measureCard(job.id, height) : undefined}
          job={job}
          applicationStage={job.application_stage}
          onPress={() => {if(job.exposure_id) void rankingEvent('open',[job.exposure_id]);onJobPress?.(job.id, job.exposure_id)}}
          matchReason={matchReasonText(job.match_reasons)}
        /></RankedItem>
      ))}
    </ScrollView>,
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 14,
    marginTop: 32,
    alignSelf: 'stretch',
  },
  homeSection: {
    gap: 12,
    marginTop: 0,
  },
  intro: {
    gap: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  title: {
    ...Typography.cardTitle,
    color: Colors.navy,
    flexShrink: 1,
  },
  homeTitle: {
    ...Typography.screenTitle,
    fontSize: 20,
    lineHeight: 26,
  },
  subtitle: {
    ...Typography.body,
    color: Colors.text.muted,
  },
  browse: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 5,
  },
  link: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: ACCENT,
  },
  pressed: {
    opacity: 0.72,
  },
  carousel: {
    flexGrow: 0,
    alignSelf: 'stretch',
  },
  rail: {
    gap: JOB_CAROUSEL_GAP,
    alignItems: 'flex-start',
  },
  carouselCard: {
    flexShrink: 0,
  },
  empty: {
    padding: 18,
    borderWidth: 1,
    borderColor: '#E1DDF4',
    borderRadius: 16,
    backgroundColor: Colors.surface.card,
    gap: 10,
  },
  body: {
    ...Typography.caption,
    color: Colors.text.muted,
  },
});
