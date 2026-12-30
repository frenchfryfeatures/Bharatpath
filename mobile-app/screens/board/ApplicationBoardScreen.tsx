import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  TextInput,
  ScrollView,
  FlatList,
  Pressable,
  StyleSheet,
  Image,
  ActivityIndicator,
} from 'react-native';
import { Text } from '@/components/AppText';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  MagnifyingGlass,
  SlidersHorizontal,
  CaretRight,
  X,
} from 'phosphor-react-native';
import {
  BottomTabBar,
  type TabName,
} from '@/components/navigation/BottomTabBar';
import { NotificationButton } from '@/components/navigation/NotificationButton';
import { BottomSheet } from '@/components/layout/BottomSheet';
import { FilterChips, FilterPanel, FilterSection, FilterBox } from '@/components/filters/FilterPanel';
import { apiRequest } from '@/services/api/client';
import { getInitials } from '@/utils/helpers';
import { Colors } from '@/theme/tokens';
import type { ApplicationResponse } from '@/types/application';
import {
  tabs,
  tabKeys,
  labels,
  sorts,
  ranges,
  stages,
  boardQuery,
  type Filters,
  type BoardPage,
  boardDate,
  statusFor,
  dateIssue,
  defaults,
  changeTab,
  chips,
} from './board-filters';

export interface ApplicationBoardScreenProps {
  activeTab?: TabName;
  onTabPress?: (tab: TabName, href: string) => void;
  onApplicationPress?: (id: string) => void;
  /** The Invites / Applications switch of the Board tab, drawn under the heading. */
  viewSwitch?: React.ReactNode;
}
type Page = BoardPage<ApplicationResponse>;
const purple = '#5944AC';
function Choice({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[s.choice, selected && s.selected]}
      onPress={onPress}
    >
      <Text style={[s.small, selected && s.highlight]}>{label}</Text>
    </Pressable>
  );
}
/** One group of the filter. Written as a list: an object puts '7' and '30' before 'Any date'. */
function Choices<T extends string>({ title, options, value, select }: { title: string; options: [T, string][]; value: T; select: (v: T) => void }) {
  return (
    <FilterSection title={title}>
      <FilterChips options={options.map(([key, label]) => ({ value: key, label }))} value={value} onSelect={select} />
    </FilterSection>
  );
}
const inOrder = <T extends string>(words: Record<T, string>) =>
  (Object.entries(words) as [T, string][]).sort(([a], [b]) => Number(b === '') - Number(a === ''));

function FilterForm({ initial, companies, close, apply }: { initial: Filters; companies: string[]; close: () => void; apply: (f: Filters) => void }) {
  const [f, set] = useState(initial);
  const error = dateIssue(f);
  return (
    <FilterPanel onClose={close} onReset={() => set({ ...defaults, tab: f.tab, q: f.q })} onApply={() => apply(f)} disabled={!!error}>
      <Choices title="Sort by" options={inOrder(sorts)} value={f.sort} select={(sort) => set({ ...f, sort })} />
      {!!stages(f.tab).length && (
        <Choices<Filters['status']>
          title="Status"
          options={[['', 'All statuses'], ...stages(f.tab).map((key): [Filters['status'], string] => [key, labels[key]])]}
          value={f.status}
          select={(status) => set({ ...f, status })}
        />
      )}
      <Choices title={f.tab === 'HIRED' ? 'Hired date' : 'Applied date'} options={inOrder(ranges)} value={f.range} select={(range) => set({ ...f, range })} />
      {f.range === 'custom' && (
        <View style={{ gap: 10 }}>
          <View style={[s.row, { gap: 12 }]}>
            {(['start', 'end'] as const).map((key) => (
              <View key={key} style={{ flex: 1, gap: 5 }}>
                <Text style={s.small}>{key === 'start' ? 'From' : 'Through'}</Text>
                <FilterBox
                  accessibilityLabel={key + ' date'}
                  value={f[key]}
                  placeholder="YYYY-MM-DD"
                  keyboardType="number-pad"
                  maxLength={10}
                  onChangeText={(text) => {
                    const digits = text.replace(/\D/g, '').slice(0, 8);
                    set({ ...f, [key]: [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6)].filter(Boolean).join('-') });
                  }}
                />
              </View>
            ))}
          </View>
          {!!error && <Text style={[s.small, { color: '#973825' }]}>{error}</Text>}
        </View>
      )}
      <Choices title="Company" options={[['', 'All companies'], ...companies.map((c): [string, string] => [c, c])]} value={f.company} select={(company) => set({ ...f, company })} />
    </FilterPanel>
  );
}
function ApplicationRow({
  item,
  now,
  onPress,
}: {
  item: ApplicationResponse;
  now: number;
  onPress: () => void;
}) {
  const status = statusFor(
    item.stage,
    item.hire_confirmation,
    item.interview?.interview_at,
    now,
  );
  const company = item.employer_name || 'Employer';
  const [broken, fail] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.card,
        status.key === 'PENDING' && {
          backgroundColor: '#FFFAF0',
          borderColor: '#EDC18E',
        },
        pressed && { opacity: 0.75 },
      ]}
    >
      <View style={s.row}>
        {item.employer_logo_url && !broken ? (
          <Image
            resizeMode="contain"
            onError={() => fail(true)}
            style={s.logo}
            source={{ uri: item.employer_logo_url }}
          />
        ) : (
          <View style={s.logo}>
            <Text style={s.highlight}>{getInitials(company)}</Text>
          </View>
        )}
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={s.title}>{item.job_title || 'Job application'}</Text>
          <Text style={s.small}>{company}</Text>
        </View>
        <CaretRight size={16} color="#687887" />
      </View>
      <View
        style={[s.row, { flexWrap: 'wrap', justifyContent: 'space-between' }]}
      >
        <Text
          style={[s.badge, { backgroundColor: status.bg, color: status.color }]}
        >
          {status.label}
        </Text>
        <Text style={s.small}>Applied {boardDate(item.created_at)}</Text>
      </View>
      {status.key === 'PENDING' ? (
        <Text style={s.highlight}>Review hire →</Text>
      ) : (
        <Text style={status.join ? s.highlight : s.small}>
          {status.join
            ? status.hint
            : item.hired_at
              ? 'Hired ' + boardDate(item.hired_at)
              : 'Updated ' + boardDate(item.updated_at)}
        </Text>
      )}
    </Pressable>
  );
}

export function ApplicationBoardScreen({
  activeTab = 'board',
  onTabPress,
  onApplicationPress,
  viewSwitch,
}: ApplicationBoardScreenProps) {
  const [filters, set] = useState(defaults);
  const [search, type] = useState('');
  const [sheet, show] = useState(false);
  /** What was last loaded, and what it was asked with. It stays on screen, dimmed, while the next loads. */
  const [page, update] = useState<Page & { asked: Filters }>();
  const [pulled, pull] = useState(false);
  const [loading, load] = useState(true);
  const [error, fail] = useState(false);
  const [more, extend] = useState(false);
  const [now, tick] = useState(() => Date.now());
  const generation = useRef(0);
  const pages = useRef(1);
  const loadingMore = useRef(false);
  const list = useRef<FlatList<ApplicationResponse>>(null);
  const [meta, metadata] = useState<Pick<Page, 'counts' | 'companies'>>();
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const apply=useCallback((next: Filters) => {
    show(false);
    if (JSON.stringify(filters) === JSON.stringify(next)) return;
    generation.current++;
    pages.current = 1;
    list.current?.scrollToOffset({ offset: 0, animated: false });
    load(true);
    fail(false);
    type(next.q);
    set(next);
  },[filters]);
  useEffect(() => {
    if (sheet || filters.q === search) return;
    const id = setTimeout(() => {
      apply({ ...filters, q: search });
    }, 300);
    return () => clearTimeout(id);
  }, [filters, search, sheet, apply]);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    loadingMore.current = false;
    extend(false);
    load(true);
    fail(false);
    try {
      let result = await apiRequest<Page>(boardQuery(filters));
      for (
        let n = 1;
        n < pages.current &&
        result.next_cursor &&
        generation.current === request;
        n++
      ) {
        const next = await apiRequest<Page>(
          boardQuery(filters, result.next_cursor),
        );
        result = { ...next, items: [...result.items, ...next.items] };
      }
      if (generation.current === request) {
        metadata({ counts: result.counts, companies: result.companies });
        update({
          ...result,
          asked: filters,
          items: Array.from(
            new Map(result.items.map((i) => [i.id, i])).values(),
          ),
        });
      }
    } catch {
      if (generation.current === request) {
        fail(true);
        // Another tab's applications are not passed off as this one's.
        update((last) => (last?.asked === filters ? last : undefined));
      }
    } finally {
      if (generation.current === request) load(false);
      pull(false);
    }
  }, [filters]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        generation.current++;
      };
    }, [refresh]),
  );
  async function loadMore() {
    if (!page?.next_cursor || loading || loadingMore.current || error) return;
    const request = generation.current;
    loadingMore.current = true;
    extend(true);
    try {
      const next = await apiRequest<Page>(
        boardQuery(filters, page.next_cursor),
      );
      if (generation.current === request) {
        pages.current++;
        update({
          ...next,
          asked: filters,
          items: Array.from(
            new Map(
              [...page.items, ...next.items].map((i) => [i.id, i]),
            ).values(),
          ),
        });
      }
    } catch {
      if (generation.current === request) fail(true);
    } finally {
      if (generation.current === request) {
        loadingMore.current = false;
        extend(false);
      }
    }
  }
  const active = chips(filters);
  const stale = !!page && page.asked !== filters;
  /** What an empty list says is about what was asked, not what is being asked. */
  const told = page?.asked ?? filters;
  const narrowed = chips(told).length;
  const reset = () =>
    apply({ ...defaults, tab: filters.tab, sort: filters.sort });
  return (
    <View style={s.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        <View style={{ padding: 16, paddingBottom: 8, gap: 12 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.heading}>Your applications</Text>
            <NotificationButton />
          </View>
          {viewSwitch}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 8 }}
          >
            {tabKeys.map((tab) => (
              <Choice
                key={tab}
                label={tabs[tab] + ' · ' + (meta?.counts[tab] ?? '–')}
                selected={filters.tab === tab}
                onPress={() => apply({ ...changeTab(filters, tab), q: search })}
              />
            ))}
          </ScrollView>
          <View style={s.row}>
            <View style={[s.row, s.search, { flex: 1 }]}>
              <MagnifyingGlass size={16} color="#5F6B80" />
              <TextInput
                style={{ flex: 1, minHeight: 42, color: '#0A1931', fontFamily: 'GeneralSans-Regular', fontSize: 15 }}
                maxLength={120}
                accessibilityLabel="Search jobs or companies"
                placeholder="Search jobs or companies"
                placeholderTextColor="#627083"
                value={search}
                onChangeText={type}
              />
              {!!search && (
                <Pressable
                  hitSlop={8}
                  accessibilityRole="button" accessibilityLabel="Clear search"
                  onPress={() => type('')}
                >
                  <X size={16} />
                </Pressable>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Filters and sort"
              onPress={() => show(true)}
              style={[s.search, s.row]}
            >
              <SlidersHorizontal color={purple} size={20} />
              <Text style={s.highlight}>Filters</Text>
            </Pressable>
          </View>
          {!!active.length && (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.row}
            >
              <Pressable onPress={reset}>
                <Text style={s.highlight}>Clear all</Text>
              </Pressable>
              {active.map(([k, v]) => (
                <Choice
                  key={k}
                  selected
                  label={v + ' ×'}
                  onPress={() => apply({ ...filters, [k]: '' })}
                />
              ))}
            </ScrollView>
          )}
        </View>
        <FlatList
          ref={list}
          style={{ opacity: stale && loading ? 0.55 : 1 }}
          data={page?.items ?? []}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 16,
            paddingTop: 6,
            paddingBottom: 145,
          }}
          refreshing={pulled}
          onRefresh={() => {
            pull(true);
            void refresh();
          }}
          onEndReachedThreshold={0.4}
          onEndReached={loadMore}
          renderItem={({ item }) => (
            <ApplicationRow
              now={now}
              item={item}
              onPress={() => onApplicationPress?.(item.id)}
            />
          )}
          ListEmptyComponent={
            loading && (!page || page.asked.tab !== filters.tab) ? (
              <ActivityIndicator color={purple} />
            ) : error ? null : (
              <View style={[s.card, { alignItems: 'center' }]}>
                <Text style={s.title}>
                  {narrowed
                    ? 'No matching applications'
                    : told.tab === 'ACTION'
                      ? 'You’re all caught up'
                      : meta?.counts.ALL
                        ? 'No applications in this tab'
                        : 'You haven’t applied yet'}
                </Text>
                <Choice
                  selected
                  label={
                    narrowed
                      ? 'Clear filters'
                      : meta?.counts.ALL
                        ? 'View all applications'
                        : 'Browse jobs'
                  }
                  onPress={() =>
                    narrowed
                      ? reset()
                      : meta?.counts.ALL
                        ? apply({ ...defaults, tab: 'ALL' })
                        : onTabPress?.('jobs', '/jobs')
                  }
                />
              </View>
            )
          }
          ListFooterComponent={
            error ? (
              <Pressable onPress={refresh} style={s.card}>
                <Text style={s.highlight}>
                  Couldn’t load applications. Tap to retry.
                </Text>
              </Pressable>
            ) : more ? (
              <ActivityIndicator color={purple} />
            ) : page?.next_cursor ? (
              <Choice label="Load more" selected onPress={loadMore} />
            ) : null
          }
        />
      </SafeAreaView>
      {onTabPress && (
        <BottomTabBar activeTab={activeTab} onTabPress={onTabPress} />
      )}
      <BottomSheet visible={sheet} typing onClose={() => show(false)}>
        <FilterForm
          initial={{ ...filters, q: search }}
          companies={meta?.companies ?? []}
          close={() => show(false)}
          apply={apply}
        />
      </BottomSheet>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFCF7' },
  heading: { fontSize: 22, fontWeight: '700', color: '#0A1931' },
  title: { fontSize: 16, fontWeight: '600', lineHeight: 22, color: '#0A1931' },
  small: { fontSize: 13, color: '#516277', lineHeight: 18 },
  highlight: { fontSize: 13, fontWeight: '600', color: purple },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  choice: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6DECF',
    backgroundColor: 'white',
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  selected: { backgroundColor: '#F1EBFB', borderColor: '#C4B6E9' },
  search: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: Colors.surface.border,
    borderRadius: 14,
    minHeight: 52,
    paddingHorizontal: 16,
  },
  card: {
    gap: 12,
    padding: 16,
    marginBottom: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E6DECF',
    backgroundColor: 'white',
  },
  badge: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 18,
    overflow: 'hidden',
  },
  logo: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#EEEAF9',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
