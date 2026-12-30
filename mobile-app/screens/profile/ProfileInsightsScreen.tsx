import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Buildings, CaretRight, ChartBar, Sparkle } from 'phosphor-react-native';
import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import { useProfileInsights } from '@/services/profile/useProfileInsights';
import { getInsightApplications } from '@/services/api/insights';
import {
  activityMetrics,
  chartData,
  indiaDate,
  insightLabels,
  insightsSummary,
  visibleActions,
  type ActivityKey,
  type InsightApplication,
  type InsightCounter,
  type ProfileInsights,
} from '@/services/profile/insightTypes';

export function ProfileInsightsSummary() {
  const router = useRouter();
  const { data, loading } = useProfileInsights(30);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open Profile Insights"
      onPress={() => router.push('/profile-insights')}
      style={({ pressed }) => [styles.summary, pressed && styles.pressed]}
    >
      <View style={styles.summaryIcon}>
        <ChartBar size={22} color="#5F4DB2" weight="duotone" />
      </View>
      <View style={styles.summaryCopy}>
        <Text style={styles.summaryTitle}>Profile Insights</Text>
        <Text style={styles.help}>
          {data?.enabled && data.views
            ? data.views.current + ' profile views in the last 30 days'
            : loading
              ? 'Loading activity…'
              : 'Explore recruiter activity and profile updates'}
        </Text>
      </View>
      <CaretRight size={16} color="#5F6B80" weight="bold" />
    </Pressable>
  );
}

const tileLabel: Record<ActivityKey, string> = {
  search: 'In searches',
  views: 'Profile views',
  actions: 'Actions',
};
const dayNoun: Record<ActivityKey, string> = {
  search: 'search appearance',
  views: 'profile view',
  actions: 'recruiter action',
};
const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
// One short line for the change, so it is not said twice.
function delta(value: InsightCounter) {
  if (!value.change) return 'No change';
  const size = value.percent_change === null ? String(Math.abs(value.change)) : `${Math.abs(value.percent_change)}%`;
  return `${value.change > 0 ? 'Up' : 'Down'} ${size}`;
}
// A lone view must not fill the chart, so it is never scaled to less than this.
const CHART_FLOOR = 4;

function Activity({ data }: { data: ProfileInsights }) {
  const [selected, select] = useState<ActivityKey | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const metrics = activityMetrics.filter((m) => data[m.key]);
  const metric =
    metrics.find((m) => m.key === selected) ?? metrics.find((m) => data[m.key]?.current) ?? metrics[0];
  if (!metric) return null;
  const { daily, peak, index, date } = chartData(data, metric.key, day);
  const summary = insightsSummary(data);
  return (
    <View style={styles.card}>
      <View style={styles.between}>
        <Text style={[styles.heading, styles.flex]}>Recruiter activity</Text>
        <Text style={styles.small}>vs previous {data.days} days</Text>
      </View>
      <View style={styles.tiles}>
        {metrics.map(({ key, label, color }) => {
          const value = data[key]!;
          const active = metric.key === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${value.current}, ${delta(value)}`}
              accessibilityState={{ selected: active }}
              onPress={() => {
                select(key);
                setDay(null);
              }}
              style={[styles.metric, active && { borderBottomColor: color }]}
            >
              <Text adjustsFontSizeToFit numberOfLines={1} style={styles.number}>
                {value.current.toLocaleString('en-IN')}
              </Text>
              <Text numberOfLines={1} style={[styles.tileTitle, active && { color }]}>
                {tileLabel[key]}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.small, value.change > 0 && styles.positive, value.change < 0 && styles.negative]}
              >
                {delta(value)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {daily.length > 0 ? (
        <View style={styles.plot}>
          <Pressable
            accessibilityRole="adjustable"
            accessibilityLabel={metric.label}
            accessibilityValue={{
              min: 1,
              max: daily.length,
              now: index + 1,
              text: date(index) + ', ' + daily[index],
            }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) =>
              setDay(
                Math.min(
                  daily.length - 1,
                  Math.max(0, index + (e.nativeEvent.actionName === 'increment' ? 1 : -1)),
                ),
              )
            }
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            onPress={(e) => {
              if (!width) return;
              const i = Math.max(
                0,
                Math.min(daily.length - 1, Math.floor((e.nativeEvent.locationX / width) * daily.length)),
              );
              setDay(i === day ? null : i);
            }}
            style={styles.chart}
          >
            {daily.map((n, i) => (
              <View key={i} style={styles.barCell}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: n ? (((n / Math.max(peak, CHART_FLOOR)) * 100 + '%') as `${number}%`) : 3,
                      backgroundColor: n || i === day ? metric.color : '#DAD5E6',
                      opacity: n && i !== index ? 0.45 : 1,
                    },
                  ]}
                />
              </View>
            ))}
          </Pressable>
          {/* Each date has its own third: left to size itself, Android cut "19 Nov" down to "19". */}
          <View style={styles.axis}>
            {(
              [
                [0, 'left'],
                [Math.floor(daily.length / 2), 'center'],
                [daily.length - 1, 'right'],
              ] as const
            ).map(([i, textAlign]) => (
              <Text key={i} numberOfLines={1} style={[styles.axisLabel, { textAlign }]}>
                {date(i)}
              </Text>
            ))}
          </View>
          <Text accessibilityLiveRegion="polite" style={[styles.dayLine, { color: metric.color }]}>
            {peak === 0 && day === null
              ? `No ${dayNoun[metric.key]}s in these ${data.days} days`
              : `${date(index)}: ${counted(daily[index], dayNoun[metric.key])}`}
          </Text>
        </View>
      ) : (
        data[metric.key]?.current === 0 && (
          <Text style={styles.body}>No {metric.label.toLowerCase()} recorded in this period.</Text>
        )
      )}
      <Text style={styles.small}>{metric.description}</Text>
      {!!summary && (
        <View style={styles.callout}>
          <Sparkle color="#604BB5" weight="fill" size={15} />
          <Text style={[styles.tip, styles.flex]}>{summary}</Text>
        </View>
      )}
    </View>
  );
}

function Strength({ value }: { value: NonNullable<ProfileInsights['strength']> }) {
  const router = useRouter();
  const [expanded, toggle] = useState(false);
  const steps = [...value.next_steps].sort((a, b) => (b.gain ?? 0) - (a.gain ?? 0));
  return (
    <View style={styles.card}>
      <View style={styles.between}>
        <Text style={[styles.heading, styles.flex]}>Profile completeness</Text>
        <Text style={styles.percentage}>{value.score}%</Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: value.score }}
        accessibilityLabel="Profile completeness"
        style={styles.track}
      >
        <View style={[styles.fill, { width: `${value.score}%` }]} />
      </View>
      <Text style={styles.small}>Not part of your Bharatpath Score.</Text>
      {steps.slice(0, expanded ? undefined : 3).map((step) => (
        <Pressable
          key={step.key}
          style={styles.line}
          accessibilityRole="button"
          accessibilityHint={step.benefit}
          onPress={() =>
            router.push(
              step.key === 'resume' ? '/resume-details' : step.key === 'photo' ? '/you' : { pathname: '/profile-details', params: { field: step.key } },
            )
          }
        >
          <Text style={[styles.lineTitle, styles.flex]}>{step.label}</Text>
          {step.optional ? (
            <Text style={styles.small}>Optional</Text>
          ) : (
            !!step.gain && <Text style={styles.gain}>+{step.gain}%</Text>
          )}
          <CaretRight color="#604BB5" size={14} />
        </Pressable>
      ))}
      {steps.length > 3 && (
        <Pressable
          style={styles.button}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => toggle(!expanded)}
        >
          <Text style={styles.link}>{expanded ? 'Show fewer' : `Show all ${steps.length}`}</Text>
        </Pressable>
      )}
    </View>
  );
}

function Details({ data }: { data: ProfileInsights }) {
  const [all, setAll] = useState(false);
  const actions = visibleActions(data);
  return (
    <>
      {!!data.search?.current && (
        <View style={styles.card}>
          <Text style={styles.heading}>Recruiters searched for</Text>
          {data.keywords?.length ? (
            <View style={styles.chips}>
              {data.keywords.map((item) => (
                <Text key={item.keyword} style={styles.badge}>
                  {`${item.keyword} · ${item.count}`}
                </Text>
              ))}
            </View>
          ) : (
            <Text style={styles.help}>No skill or city was part of these searches.</Text>
          )}
        </View>
      )}
      {actions.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.heading}>What recruiters did</Text>
          {actions.map((item) => (
            <View style={styles.line} key={item.action}>
              <Text style={[styles.lineTitle, styles.flex]}>{insightLabels[item.action]}</Text>
              {item.previous !== item.current && <Text style={styles.small}>was {item.previous}</Text>}
              <Text style={styles.label}>{item.current}</Text>
            </View>
          ))}
          {actions.some((a) => a.action.endsWith('_OPENED')) && (
            <Text style={styles.small}>
              Opening a contact link does not confirm that a call or email took place.
            </Text>
          )}
        </View>
      )}
      {!!data.companies?.length && (
        <View style={styles.card}>
          <Text style={styles.heading}>Companies taking action</Text>
          {data.companies.slice(0, all ? undefined : 3).map((c, i) => (
            <View key={i} style={styles.line}>
              <Buildings size={19} color="#604BB5" />
              <View style={styles.flex}>
                <Text numberOfLines={1} style={styles.lineTitle}>
                  {c.name}
                </Text>
                {!!(c.industry || c.city) && (
                  <Text numberOfLines={1} style={styles.small}>
                    {[c.industry, c.city].filter(Boolean).join(' · ')}
                  </Text>
                )}
              </View>
              <Text style={styles.badge}>
                {c.actions} {c.actions === 1 ? 'action' : 'actions'}
              </Text>
            </View>
          ))}
          {data.companies.length > 3 && (
            <Pressable
              style={styles.button}
              accessibilityRole="button"
              accessibilityState={{ expanded: all }}
              onPress={() => setAll(!all)}
            >
              <Text style={styles.link}>{all ? 'Show fewer' : 'Show more companies'}</Text>
            </Pressable>
          )}
          {data.companies_truncated && (
            <Text style={styles.small}>Limited to the 20 most active companies.</Text>
          )}
        </View>
      )}
    </>
  );
}

function Applications({ value }: { value: NonNullable<ProfileInsights['applications']> }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [extra, setExtra] = useState<InsightApplication[]>([]);
  const [next, setNext] = useState(value.next_offset);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const items = [...value.items, ...extra];
  const hidden = items.length > 3 || next != null;
  async function more() {
    if (next === null || busy) return;
    setBusy(true);
    setError(false);
    try {
      const page = await getInsightApplications(next);
      setExtra((old) => [...old, ...page.items]);
      setNext(page.next_offset);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Application history</Text>
      {!items.length && (
        <Text style={styles.help}>Your application timeline starts when you apply for a job.</Text>
      )}
      {items.slice(0, expanded ? undefined : 3).map((app) => (
        <View key={app.id} style={styles.entry}>
          <Pressable
            style={styles.row}
            accessibilityRole="button"
            accessibilityState={{ expanded: open === app.id }}
            onPress={() => setOpen(open === app.id ? null : app.id)}
          >
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.lineTitle}>
                {app.title}
              </Text>
              <Text numberOfLines={1} style={styles.small}>
                {app.company}
              </Text>
            </View>
            <Text style={styles.badge}>{insightLabels[app.current_stage] || app.current_stage}</Text>
            <CaretRight
              size={15}
              color="#604BB5"
              style={{ transform: [{ rotate: open === app.id ? '90deg' : '0deg' }] }}
            />
          </Pressable>
          {open === app.id && (
            <View style={styles.timeline}>
              {app.timeline.map((event, i) => (
                <View key={i}>
                  <Text style={styles.label}>{insightLabels[event.stage] || event.stage}</Text>
                  <Text style={styles.help}>{indiaDate(event.at, true)} IST</Text>
                </View>
              ))}
              <Pressable
                style={styles.button}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/application-detail', params: { id: app.id } })}
              >
                <Text style={styles.link}>View application</Text>
              </Pressable>
            </View>
          )}
        </View>
      ))}
      {!value.items.length && (
        <Pressable style={styles.button} accessibilityRole="button" onPress={() => router.push('/jobs')}>
          <Text style={styles.link}>Browse jobs</Text>
        </Pressable>
      )}
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          Could not load the next page. Try again.
        </Text>
      )}
      {expanded && next != null && (
        <Pressable style={styles.button} accessibilityRole="button" disabled={busy} onPress={more}>
          <Text style={styles.link}>{busy ? 'Loading…' : 'Load more applications'}</Text>
        </Pressable>
      )}
      {hidden && (
        <Pressable
          style={styles.button}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
        >
          <Text style={styles.link}>
            {expanded ? 'Show fewer' : next != null ? 'Show more' : `Show all ${items.length}`}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

export function ProfileInsightsScreen() {
  const router = useRouter();
  const [days, setDays] = useState<7 | 30>(30);
  const { data, loading, error, refresh } = useProfileInsights(days);
  useScreenRefresh(refresh);
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Back"
          accessibilityRole="button"
          style={styles.icon}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/you'))}
        >
          <ArrowLeft size={20} color="#0A1931" />
        </Pressable>
        <Text style={styles.title}>Profile Insights</Text>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={loading && !!data} onRefresh={refresh} tintColor="#604BB5" />
        }
      >
        <View style={styles.periodControl}>
          {([7, 30] as const).map((period) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: period === days }}
              key={period}
              onPress={() => setDays(period)}
              style={[styles.pill, period === days && styles.active]}
            >
              <Text style={[styles.periodLabel, period === days && styles.activeLabel]}>
                Last {period} days
              </Text>
            </Pressable>
          ))}
        </View>
        {loading && !data && <ActivityIndicator color="#604BB5" accessibilityLabel="Loading insights" />}
        {!!error && (
          <View style={styles.card}>
            <Text style={styles.error} accessibilityRole="alert">
              {data ? 'Showing saved activity. Could not refresh insights.' : error}
            </Text>
            <Pressable style={styles.button} onPress={refresh} accessibilityRole="button">
              <Text style={styles.link}>Retry</Text>
            </Pressable>
          </View>
        )}
        {data && !data.enabled && (
          <Text style={styles.body}>Profile Insights isn’t available for your account yet.</Text>
        )}
        {data?.enabled && (
          <>
            <Text style={styles.small}>
              {indiaDate(data.period_start)} – {indiaDate(data.period_end)} ·{' '}
              {data.aggregated_at ? 'updated ' + indiaDate(data.aggregated_at) : 'activity summary pending'}
            </Text>
            <Activity key={days} data={data} />
            {data.strength && <Strength value={data.strength} />}
            <Details key={'details' + days} data={data} />
            {data.applications && (
              <Applications key={data.applications.items[0]?.id} value={data.applications} />
            )}
            {!!data.coverage_note && <Text style={styles.help}>{data.coverage_note}</Text>}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  flex: { flex: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tiles: { flexDirection: 'row' },
  metric: {
    flex: 1,
    paddingVertical: 4,
    paddingRight: 8,
    borderBottomWidth: 2,
    borderBottomColor: '#EEF0F4',
  },
  tileTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 16, color: '#3A4761' },
  small: { fontFamily: 'GeneralSans-Medium', fontSize: 12, color: '#59677C', lineHeight: 17 },
  positive: { color: '#147060' },
  negative: { color: '#993A22' },
  plot: { gap: 4 },
  chart: { height: 48, flexDirection: 'row', borderBottomWidth: 1, borderColor: '#E5E8EE' },
  barCell: { pointerEvents: 'none', flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '64%', maxWidth: 28, borderTopRightRadius: 3, borderTopLeftRadius: 3 },
  axis: { flexDirection: 'row' },
  axisLabel: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 11, lineHeight: 16, color: '#59677C' },
  dayLine: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, lineHeight: 18 },
  callout: { flexDirection: 'row', gap: 8, backgroundColor: '#F5F3FC', borderRadius: 12, padding: 10 },
  tip: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: '#3A4761' },
  percentage: { fontFamily: 'GeneralSans-Semibold', fontSize: 20, color: '#604BB5' },
  badge: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    color: '#5945A7',
    backgroundColor: '#F2EFFB',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: '#F0EBDF',
    paddingTop: 8,
  },
  lineTitle: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#0A1931' },
  gain: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, lineHeight: 18, color: '#147060' },
  entry: { borderTopWidth: 1, borderTopColor: '#F0EBDF', paddingTop: 8 },
  button: { minHeight: 44, justifyContent: 'center' },
  screen: { flex: 1, backgroundColor: '#FFFCF7' },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0D4',
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
    color: '#0A1931',
  },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  summary: {
    marginHorizontal: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  summaryIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCopy: { flex: 1, gap: 4 },
  summaryTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: '#0A1931' },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  card: {
    padding: 14,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: '#0A1931' },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 21, color: '#0A1931' },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: '#3A4761' },
  help: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 20, color: '#5F6B80' },
  number: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.5,
    color: '#0A1931',
  },
  link: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 22, color: '#5F4DB2' },
  periodControl: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 13, backgroundColor: '#F1EAF7' },
  pill: { flex: 1, alignItems: 'center', minHeight: 38, justifyContent: 'center', borderRadius: 10 },
  active: { backgroundColor: '#5F4DB2' },
  periodLabel: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#5F4DB2' },
  activeLabel: { color: '#FFFFFF', fontFamily: 'GeneralSans-Semibold' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#F1EAF7', overflow: 'hidden' },
  fill: { height: 6, backgroundColor: '#5F4DB2' },
  timeline: { borderLeftWidth: 2, borderLeftColor: '#D9D0EE', paddingLeft: 12, gap: 8, marginTop: 8 },
  error: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: '#993A22' },
});
