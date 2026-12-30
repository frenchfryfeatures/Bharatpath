/**
 * BharatPath - Invites (2026-12-15)
 *
 * The first view of the Board tab: employer invitations to apply, with the
 * same filters, counts, wording and rules as the web portal's Invites page.
 * Accepting files an application at SHORTLISTED; declining is final for that
 * job. Reading invitations is not paywalled, and neither is answering.
 */
import { EmployerSafety } from '@/components/support/EmployerSafety';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { EnvelopeSimple, MagnifyingGlass, X } from 'phosphor-react-native';
import { BottomTabBar, type TabName } from '@/components/navigation/BottomTabBar';
import { NotificationButton } from '@/components/navigation/NotificationButton';
import { AppAlert } from '@/components/feedback/AppAlert';
import { InterviewInvitations } from '@/components/ai-interview/WaysIn';
import {
  answerInvitation,
  inviteErrorMessage,
  listInvitations,
  type Invitation,
} from '@/services/api/invitations';
import { getInitials } from '@/utils/helpers';
import { Colors } from '@/theme/tokens';
import { boardDate } from './board-filters';
import {
  answeredInviteText,
  canAccept,
  confirmInviteText,
  emptyInviteBody,
  emptyInviteTitle,
  inviteCompanies,
  inviteCount,
  inviteFilters,
  inviteSorts,
  inviteStatusColors,
  inviteStatusLabels,
  matchInvitations,
  visibleInvitations,
  type InviteFilter,
  type InviteSort,
} from './invite-filters';

const purple = '#5944AC';
/** The web page shows 20 and asks for more; so does this. */
const PAGE = 20;

export interface InvitesScreenProps {
  activeTab?: TabName;
  onTabPress?: (tab: TabName, href: string) => void;
  /** The Invites / Applications switch, drawn under the heading. */
  viewSwitch?: React.ReactNode;
  onOpenApplication?: (applicationId: string) => void;
  onOpenJob?: (jobId: string) => void;
  onBrowseJobs?: () => void;
}

function Choice({
  label,
  selected,
  onPress,
  badge,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  badge?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[s.choice, selected && s.selected]}
      onPress={onPress}
    >
      <Text style={[s.small, selected && s.highlight]}>
        {label}
        {badge !== undefined ? ' · ' + badge : ''}
      </Text>
    </Pressable>
  );
}

function InvitationCard({
  onBlockChange,
  item,
  busy,
  onAnswer,
  onOpenApplication,
  onOpenJob,
}: {
  onBlockChange: () => void;
  item: Invitation;
  busy: boolean;
  onAnswer: (item: Invitation, action: 'accept' | 'decline') => void;
  onOpenApplication?: (applicationId: string) => void;
  onOpenJob?: (jobId: string) => void;
}) {
  const company = item.employer_name || 'Employer';
  const [broken, fail] = useState(false);
  const tone = inviteStatusColors[item.status];
  return (
    <View style={s.card}>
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
          <Text style={s.title}>{item.job_title || 'Job no longer available'}</Text>
          <Text style={s.small}>{company}</Text>
        </View>
      </View>
      <View style={[s.row, { flexWrap: 'wrap', justifyContent: 'space-between' }]}>
        <Text style={[s.badge, { backgroundColor: tone.bg, color: tone.color }]}>
          {inviteStatusLabels[item.status]}
        </Text>
        <Text style={s.small}>Invited {boardDate(item.created_at)}</Text>
      </View>
      {item.answered_at ? (
        <Text style={s.small}>Answered {boardDate(item.answered_at)}</Text>
      ) : null}
      {item.status === 'INVITED' ? (
        <View style={s.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Accept invitation to ${item.job_title ?? 'this job'}`}
            disabled={!canAccept(item) || busy}
            onPress={() => onAnswer(item, 'accept')}
            style={[s.primary, (!canAccept(item) || busy) && { opacity: 0.5 }]}
          >
            <Text style={s.primaryText}>Accept</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Decline invitation to ${item.job_title ?? 'this job'}`}
            disabled={busy}
            onPress={() => onAnswer(item, 'decline')}
            style={[s.secondary, busy && { opacity: 0.5 }]}
          >
            <Text style={s.highlight}>Decline</Text>
          </Pressable>
        </View>
      ) : item.status === 'ACCEPTED' && item.application_id ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onOpenApplication?.(item.application_id as string)}
          style={s.secondary}
        >
          <Text style={s.highlight}>View application</Text>
        </Pressable>
      ) : null}
      <EmployerSafety
        jobId={item.job_id}
        name={company}
        content={'Invitation ' + item.id + ' · ' + (item.job_title ?? 'Job invitation')}
        onChange={onBlockChange}
      />
      {item.job_title ? (
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => onOpenJob?.(item.job_id)}>
          <Text style={s.highlight}>View job details</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function InvitesScreen({
  activeTab = 'board',
  onTabPress,
  viewSwitch,
  onOpenApplication,
  onOpenJob,
  onBrowseJobs,
}: InvitesScreenProps) {
  const [items, setItems] = useState<Invitation[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState<InviteFilter>('all');
  const [search, setSearch] = useState('');
  const [company, setCompany] = useState('');
  const [sort, setSort] = useState<InviteSort>('newest');
  const [limit, setLimit] = useState(PAGE);
  const [answering, setAnswering] = useState<string | null>(null);
  const [notice, setNotice] = useState<Invitation | null>(null);
  const generation = useRef(0);
  const answeringNow = useRef(false);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError(false);
    try {
      const all = await listInvitations();
      if (generation.current === request) setItems(all);
    } catch {
      if (generation.current === request) setError(true);
    } finally {
      if (generation.current === request) setLoading(false);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        generation.current++;
      };
    }, [refresh]),
  );

  const all = items ?? [];
  const companies = inviteCompanies(all);
  const matches = matchInvitations(all, search, company);
  const visible = visibleInvitations(matches, filter, sort);
  const searching = !!search.trim() || !!company;
  const filtered = searching || filter !== 'all';
  const clear = () => {
    setSearch('');
    setCompany('');
    setFilter('all');
    setLimit(PAGE);
  };

  async function respond(item: Invitation, action: 'accept' | 'decline') {
    if (answeringNow.current) return;
    answeringNow.current = true;
    setAnswering(item.id);
    setNotice(null);
    try {
      const answered = await answerInvitation(item.id, action);
      setItems((current) => (current ?? []).map((i) => (i.id === answered.id ? answered : i)));
      setNotice(answered);
    } catch (failure) {
      AppAlert.alert('Could not respond', inviteErrorMessage(failure, 'Could not respond. Please try again.'), [
        { text: 'OK' },
      ]);
      void refresh();
    } finally {
      answeringNow.current = false;
      setAnswering(null);
    }
  }
  function confirm(item: Invitation, action: 'accept' | 'decline') {
    const accept = action === 'accept';
    const { title, message } = confirmInviteText(item, accept);
    AppAlert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: accept ? 'Accept' : 'Decline', style: accept ? 'default' : 'destructive', onPress: () => void respond(item, action) },
    ]);
  }

  return (
    <View style={s.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        <View style={{ padding: 16, paddingBottom: 8, gap: 12 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.heading}>Invites</Text>
            <NotificationButton />
          </View>
          {viewSwitch}
          <InterviewInvitations />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 8 }}
          >
            {inviteFilters.map(({ value, label }) => (
              <Choice
                key={value}
                label={label}
                badge={items ? String(inviteCount(matches, value)) : '–'}
                selected={filter === value}
                onPress={() => {
                  setFilter(value);
                  setLimit(PAGE);
                }}
              />
            ))}
          </ScrollView>
          {all.length > 0 && (
            <>
              <View style={[s.row, s.search]}>
                <MagnifyingGlass size={16} color="#5F6B80" />
                <TextInput
                  style={{ flex: 1, minHeight: 42, color: '#0A1931', fontFamily: 'GeneralSans-Regular', fontSize: 15 }}
                  maxLength={120}
                  accessibilityLabel="Search invitations"
                  placeholder="Search by role or company"
                  placeholderTextColor="#627083"
                  value={search}
                  onChangeText={(text) => {
                    setSearch(text);
                    setLimit(PAGE);
                  }}
                />
                {!!search && (
                  <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
                    <X size={16} />
                  </Pressable>
                )}
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 8, alignItems: 'center' }}
              >
                <Text style={s.small}>Sort</Text>
                {(Object.keys(inviteSorts) as InviteSort[]).map((key) => (
                  <Choice
                    key={key}
                    label={inviteSorts[key]}
                    selected={sort === key}
                    onPress={() => {
                      setSort(key);
                      setLimit(PAGE);
                    }}
                  />
                ))}
              </ScrollView>
              {companies.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 8, alignItems: 'center' }}
                >
                  <Text style={s.small}>Company</Text>
                  {['', ...companies].map((name) => (
                    <Choice
                      key={name || 'all'}
                      label={name || 'All companies'}
                      selected={company === name}
                      onPress={() => {
                        setCompany(name);
                        setLimit(PAGE);
                      }}
                    />
                  ))}
                </ScrollView>
              )}
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={s.small}>
                  {visible.length} {visible.length === 1 ? 'invitation' : 'invitations'}
                </Text>
                {filtered && (
                  <Pressable hitSlop={8} onPress={clear}>
                    <Text style={s.highlight}>Clear filters</Text>
                  </Pressable>
                )}
              </View>
            </>
          )}
          {notice ? (
            <View accessibilityLiveRegion="polite" style={s.notice}>
              <Text style={s.noticeText}>{answeredInviteText(notice)}</Text>
              {notice.application_id ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onOpenApplication?.(notice.application_id as string)}
                >
                  <Text style={s.highlight}>View application</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
        <FlatList
          data={visible.slice(0, limit)}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingTop: 6, paddingBottom: 145 }}
          refreshing={loading && !!items}
          onRefresh={refresh}
          renderItem={({ item }) => (
            <InvitationCard
              onBlockChange={() => void refresh()}
              item={item}
              busy={answering !== null}
              onAnswer={confirm}
              onOpenApplication={onOpenApplication}
              onOpenJob={onOpenJob}
            />
          )}
          ListEmptyComponent={
            loading && !items ? (
              <ActivityIndicator color={purple} />
            ) : error ? null : (
              <View style={[s.card, { alignItems: 'center' }]}>
                <View style={s.emptyIcon}>
                  <EnvelopeSimple size={22} color={purple} weight="duotone" />
                </View>
                <Text style={s.title}>{emptyInviteTitle(all.length, searching, filter)}</Text>
                <Text style={[s.small, { textAlign: 'center' }]}>
                  {emptyInviteBody(all.length, searching)}
                </Text>
                {!all.length && (
                  <Choice label="Explore jobs" selected onPress={() => onBrowseJobs?.()} />
                )}
              </View>
            )
          }
          ListFooterComponent={
            error ? (
              <Pressable onPress={refresh} style={s.card}>
                <Text style={s.highlight}>Couldn’t load invites. Tap to retry.</Text>
              </Pressable>
            ) : visible.length > limit ? (
              <Choice label="Load more invites" selected onPress={() => setLimit(limit + PAGE)} />
            ) : null
          }
        />
      </SafeAreaView>
      {onTabPress && <BottomTabBar activeTab={activeTab} onTabPress={onTabPress} />}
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
  primary: {
    backgroundColor: purple,
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  primaryText: { color: 'white', fontSize: 14, fontWeight: '600' },
  secondary: {
    alignSelf: 'flex-start',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#C9BEEB',
    backgroundColor: '#F1EAF7',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  notice: {
    gap: 6,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: '#F7F4EC',
  },
  noticeText: { fontSize: 13, lineHeight: 19, color: '#3A4761' },
  emptyIcon: {
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#F1ECFC',
  },
});
