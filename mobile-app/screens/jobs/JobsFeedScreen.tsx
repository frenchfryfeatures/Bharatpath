/**
 * BharatPath - JobsFeedScreen ("Jobs" Tab Screen)
 *
 * Implements S17 (Job feed) from `docs/screen-flows.md`, wired to the real
 * backend `GET /candidate/jobs`.
 *
 * Key rules enforced here (R11 / invariants):
 *  - NO "28 matches / 706 / 734 unlock" banner. Replaced with a count-free
 *    "BharatPath verified jobs" toggle (`eligible_only`).
 *  - NO total count anywhere. The board returns `total: null`; we use
 *    `next_cursor` for infinite scroll and never render "Showing X of Y".
 *  - Each card shows an `eligibility` chip: ELIGIBLE → ✓ "You can apply",
 *    BELOW_THRESHOLD → "Not eligible" (neutral grey, NOT red),
 *    SCORE_PENDING → "Score updating".
 *  - Money is integer paise from the backend; converted to ₹ for display.
 *  - Experience is in months; shown as years.
 */
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  Animated,
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  TextInput,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  MapPin,
  SlidersHorizontal,
  MagnifyingGlass,
  Briefcase,
  X,
} from 'phosphor-react-native';
import { Colors, Spacing } from '@/theme/tokens';
import { BottomTabBar, TabName } from '@/components/navigation/BottomTabBar';
import { JobFiltersSheet } from '@/screens/jobs/JobFiltersSheet';
import { useJobs } from '@/hooks/useJobs';
import { Alert, type ViewToken } from 'react-native';
import { rankingEvent } from '@/services/api/jobs';
import { matchReasonText } from '@/utils/matchReasons';
import { NotificationButton } from '@/components/navigation/NotificationButton';
import { ExternalJobCard, JobCard } from '@/components/jobs/JobCard';
import { useJobApplications } from '@/hooks/useJobApplications';
import { getMatchingRevision } from '@/services/api/career';
import { useFocusEffect, useRouter } from 'expo-router';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { JOB_SORT_OPTIONS, type JobFilters, type JobSort } from '@/types/job';

export { JobCard } from '@/components/jobs/JobCard';

// Text strings extracted as constants so the JSX contains no literal
// apostrophes (react/no-unescaped-entities).
const TXT_ALL_CAUGHT_UP = "You're all caught up";
const TXT_NO_JOBS_SUB = "We'll tell you when one opens.";

export interface JobsFeedScreenProps {
  activeTab?: TabName;
  onExternalJobPress?: (jobId: string) => void;
  onTabPress?: (tab: TabName, href: string) => void;
  /** Called with the job id when a card is tapped. */
  onJobPress?: (jobId: string) => void;
  /** Candidate's declared city, for the header. Optional. */
  candidateCity?: string | null;
}

export function JobsFeedScreen({
  activeTab = 'jobs',
  onTabPress,
  onExternalJobPress,
  onJobPress,
  candidateCity,
}: JobsFeedScreenProps) {
  const {
    jobs,
    loading,
    searching,
    loadingMore,
    hasReachedEnd,
    error,
    loadMore,
    setSearch,
    search,
    setFilters,
    filters,
    sort,
    setSort,
    hasActiveFilters,
    reset,
    reload,
    refreshSilently,
    membershipRequired,
  } = useJobs();
  const router = useRouter();
  const applications = useJobApplications();
  const reloadApplications = applications.reload;
  const latestReload = useRef(refreshSilently);
  latestReload.current = refreshSilently;
  const focusedBefore = useRef(false);
  // Coming back to the tab refreshes quietly, at most every 30 seconds:
  // switching tabs back and forth must not re-ask the server each time.
  const matchingRevision = useRef(getMatchingRevision());
  const lastFocusRefreshAt = useRef(Date.now());
  useFocusEffect(useCallback(() => {
    const changed = matchingRevision.current !== getMatchingRevision();
    matchingRevision.current = getMatchingRevision();
    if (changed || (focusedBefore.current && Date.now() - lastFocusRefreshAt.current >= 30_000)) {
      lastFocusRefreshAt.current = Date.now();
      void latestReload.current();
    }
    focusedBefore.current = true;
  }, []));

  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // While a search runs the current results stay put, dimmed a little, and
  // the new ones fade in -- no full-screen reload on each keystroke.
  const listOpacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(listOpacity, {
      toValue: searching ? 0.55 : 1,
      duration: searching ? 120 : 220,
      useNativeDriver: true,
    }).start();
  }, [searching, listOpacity]);

  const handleJobPress = useCallback(
    (jobId: string) => {
      onJobPress?.(jobId);
    },
    [onJobPress],
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([reload(), reloadApplications()]);
    setRefreshing(false);
  }, [reload, reloadApplications]);

  const handleApplyFilters = useCallback(
    (next: JobFilters) => {
      setFilters(next);
    },
    [setFilters],
  );

  const handleResetFilters = useCallback(() => {
    reset();
  }, [reset]);

  const visibleJobs = React.useMemo(
  const visibleChanged = useRef(({changed}:{changed:ViewToken[]})=>{
    const ids=changed.flatMap(({item,isViewable})=>isViewable && item.exposure_id ? [item.exposure_id as string] : []);
    if(ids.length) void rankingEvent('seen',ids);
  }).current;
  const visibility=useRef({itemVisiblePercentThreshold:50,minimumViewTime:700}).current;
  async function feedback(action:'dismiss'|'hide_company'|'reset',id?:string){
    if(await rankingEvent(action,id?[id]:[])) await reload();
    else Alert.alert('Could not update preferences','Try again.');
  }
    () =>
      jobs.filter((item) => {
        if ('provider' in item || search.trim()) return true;
        const stage = applications.byJob[item.id]?.stage ?? item.application_stage;
        return !stage;
      }),
    [applications.byJob, jobs, search],
  );

  // Jobs applied to during this visit are still hidden here, so a loaded
  // page can come to nothing on screen. Fetch on instead of calling that an
  // empty board: the list is empty, so no scroll would ever ask.
  useEffect(() => {
    if (visibleJobs.length === 0 && jobs.length > 0 && !hasReachedEnd && !loadingMore && !error) {
      void loadMore();
    }
  }, [visibleJobs.length, jobs.length, hasReachedEnd, loadingMore, error, loadMore]);

  const renderFooter = () => {
    if (loadingMore) {
      return (
        <View style={styles.footerLoading}>
          <ActivityIndicator size="small" color={Colors.brandAccent} />
        </View>
      );
    }
    if (hasReachedEnd && visibleJobs.length > 0) {
      return (
        <View style={styles.footerEnd}>
          <Text style={styles.footerEndText}>{TXT_ALL_CAUGHT_UP}</Text>
        </View>
      );
    }
    return null;
  };

  // BP-05: a failed refresh keeps the jobs already shown and says so here.
  const renderRefreshBanner = () => {
    if (!error || visibleJobs.length === 0) return null;
    return (
      <View style={styles.refreshBanner} accessibilityRole="alert">
        <Text style={styles.refreshBannerText}>{error}</Text>
        <Pressable
          onPress={membershipRequired ? () => router.push('/subscription' as any) : reload}
          accessibilityRole="button"
          hitSlop={8}
        >
          <Text style={styles.refreshBannerAction}>{membershipRequired ? 'View membership' : 'Retry'}</Text>
        </Pressable>
      </View>
    );
  };

  const renderEmpty = () => {
    if (loading || searching) return null; // nothing to judge "no results" on yet
    // More pages exist: what is loaded was all hidden, and the next is coming.
    if (!error && !hasReachedEnd && jobs.length > 0) {
      return (
        <View style={styles.emptyState}>
          <ActivityIndicator size="small" color={Colors.brandAccent} />
        </View>
      );
    }
    if (error) {
      // BP-40: a membership refusal is not a network fault; retrying cannot
      // fix it, so the action leads to the membership screen instead.
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle} accessibilityRole="alert">{error}</Text>
          <Pressable
            style={({ pressed }) => [
              styles.retryBtn,
              pressed && styles.btnPressed,
            ]}
            onPress={membershipRequired ? () => router.push('/subscription' as any) : reload}
            accessibilityRole="button"
          >
            <Text style={styles.retryBtnText}>{membershipRequired ? 'View membership' : 'Try again'}</Text>
          </Pressable>
        </View>
      );
    }
    if (hasActiveFilters || search.trim()) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No jobs match these filters</Text>
          <Pressable
            style={({ pressed }) => [
              styles.retryBtn,
              pressed && styles.btnPressed,
            ]}
            onPress={handleResetFilters}
          >
            <Text style={styles.retryBtnText}>Reset filters</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.emptyState}>
        <View style={styles.emptyIcon}>
          <Briefcase size={24} color={Colors.brandAccent} weight="duotone" />
        </View>
        <Text style={styles.emptyTitle}>No jobs in your area yet.</Text>
        <Text style={styles.emptySubtitle}>{TXT_NO_JOBS_SUB}</Text>
        <Pressable
          style={({ pressed }) => [styles.emptyActionBtn, pressed && styles.btnPressed]}
          onPress={() => setIsFilterSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Change job filters"
        >
          <SlidersHorizontal size={16} color={Colors.brandAccent} weight="bold" />
          <Text style={styles.emptyActionText}>Change filters</Text>
        </Pressable>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        {/* Fixed header (does not scroll with the list) */}
        <View style={styles.headerSection}>
          <View style={styles.topRow}>
            <View style={styles.titleCol}>
              <Text style={styles.mainTitle}>Jobs</Text>
              <View style={styles.locationRow}>
                <MapPin size={13} color="#5F6B80" weight="bold" />
                <Text style={styles.locationText}>
                  {candidateCity ? candidateCity : 'India'}
                </Text>
              </View>
            </View>

            {/* Top action button: Filter */}
            <View style={styles.topActionsRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.filterIconBtn,
                  pressed && styles.btnPressed,
                ]}
                onPress={() => setIsFilterSheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Open job filters"
              >
                <SlidersHorizontal size={18} color={Colors.navy} weight="bold" />
                {hasActiveFilters && <View style={styles.goldBadgeDot} />}
              </Pressable>
              <NotificationButton />
            </View>
          </View>


          {/* Search bar */}
          <View style={styles.searchBar}>
            {searching ? (
              <ActivityIndicator size="small" color={Colors.brandAccent} accessibilityLabel="Searching jobs" />
            ) : (
              <MagnifyingGlass size={16} color="#5F6B80" weight="bold" />
            )}
            <TextInput
              style={styles.searchInput}
              placeholder="Role, company or skill"
              placeholderTextColor="#566073"
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {search.length > 0 && (
              <Pressable
                hitSlop={8}
                onPress={() => setSearch('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <X size={16} color="#5F6B80" weight="bold" />
              </Pressable>
            )}
          </View>


          {/* Order: the job engine's own, or by posted date, or by closing date. */}
          <View style={styles.sortRow}>
            <Text style={styles.sortLabel}>Sort by</Text>
            <View style={styles.sortDropdown}>
              <DropdownSelect
                compact
                triggerStyle={styles.sortTrigger}
                modalTitle="Sort jobs"
                value={sort}
                options={JOB_SORT_OPTIONS}
                onChange={(value) => setSort(value as JobSort)}
              />
            </View>
          </View>
        </View>

        {/* Job list with infinite scroll */}
        <Animated.View style={{ flex: 1, opacity: listOpacity }}>
        <FlatList
          onViewableItemsChanged={visibleChanged}
          viewabilityConfig={visibility}
          data={visibleJobs}
          keyExtractor={(item) => ('provider' in item ? 'external:' : 'native:') + item.id}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (<View>{'provider' in item ?
            <ExternalJobCard job={item} onPress={() => {if(item.exposure_id) void rankingEvent('open',[item.exposure_id]);onExternalJobPress?.(item.id)}} /> :
            <JobCard job={item} matchReason={matchReasonText(item.fit_reasons)} onPress={() => {if(item.exposure_id) void rankingEvent('open',[item.exposure_id]);handleJobPress(item.id)}}
              applicationStage={applications.byJob[item.id]?.stage ?? item.application_stage}
              statusLoading={applications.loading && !applications.byJob[item.id] && item.application_stage === undefined}
              statusError={applications.error && !applications.byJob[item.id] && item.application_stage === undefined} />
          }
          {item.exposure_id && <View style={{paddingHorizontal:10}}>
            {item.missing_skills?.length ? <Text style={{color:'#536079',fontSize:12}}>Skills to build: {item.missing_skills.join(', ')}</Text>:null}
            <View style={{flexDirection:'row',gap:20}}>
              <Pressable onPress={()=>feedback('dismiss',item.exposure_id)}><Text style={{color:'#514993',paddingVertical:12}}>Not interested</Text></Pressable>
              <Pressable onPress={()=>feedback('hide_company',item.exposure_id)}><Text style={{color:'#514993',paddingVertical:12}}>Hide employer</Text></Pressable>
            </View>
          </View>}
          </View>)}
          contentContainerStyle={[
            styles.listContent,
            visibleJobs.length === 0 && styles.listContentEmpty,
          ]}
          ItemSeparatorComponent={() => <View style={styles.cardGap} />}
          ListHeaderComponent={<>{renderRefreshBanner()}<Pressable accessibilityRole="button" onPress={()=>Alert.alert('Reset job personalization?', 'Restore hidden jobs and employers and clear ranking history. Your applications and saved jobs will stay intact.', [{text:'Cancel',style:'cancel'},{text:'Reset',onPress:()=>void feedback('reset')}])}><Text style={{textAlign:'right',color:'#514993',paddingVertical:10,fontSize:12}}>Reset job personalization</Text></Pressable></>}
          ListFooterComponent={renderFooter}
          ListEmptyComponent={renderEmpty}
          onEndReached={() => loadMore()}
          onEndReachedThreshold={0.4}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={Colors.brandAccent}
              colors={[Colors.brandAccent]}
            />
          }
        />
        </Animated.View>

        {/* First-load loading overlay */}
        {loading && jobs.length === 0 && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color={Colors.brandAccent} />
          </View>
        )}
      </SafeAreaView>

      {/* Filter bottom sheet */}
      <JobFiltersSheet
        visible={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        onApply={handleApplyFilters}
        onReset={handleResetFilters}
        currentFilters={filters}
        search={search}
      />


      {/* Floating bottom tab bar */}
      {onTabPress && (
        <BottomTabBar activeTab={activeTab} onTabPress={onTabPress} />
      )}
    </View>
  );
}

// ─── Styles ────────────────────────────────────────────────────

const styles = StyleSheet.create({
  refreshBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
    borderRadius: 12,
    backgroundColor: '#FFF4E5',
    borderWidth: 1,
    borderColor: '#E8C27A',
  },
  refreshBannerText: { flex: 1, color: '#6B4A12', fontSize: 13 },
  refreshBannerAction: { color: '#6B4A12', fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
  root: {
    flex: 1,
    backgroundColor: Colors.offWhite,
  },
  safeArea: {
    flex: 1,
  },
  headerSection: {
    paddingHorizontal: 20,
    paddingTop: Spacing.lg,
    paddingBottom: 16,
    gap: 16,
    backgroundColor: Colors.offWhite,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  titleCol: {
    flex: 1,
    gap: 2,
  },
  mainTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.5,
    color: Colors.navy,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 16,
    color: '#5F6B80',
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  filterIconBtn: {
    position: 'relative',
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  goldBadgeDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.gold,
    borderWidth: 1.5,
    borderColor: Colors.offWhite,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.surface.border,
    borderRadius: 14,
    paddingHorizontal: 16,
    minHeight: 52,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    lineHeight: 20,
    color: Colors.navy,
    padding: 0,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sortDropdown: { width: 176 },
  sortTrigger: { minHeight: 40, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 20 },
  sortLabel: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 16,
    color: '#5F6B80',
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 2,
    paddingBottom: 110, // space for floating bottom tab bar
  },
  listContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  cardGap: {
    height: 12,
  },
  // Empty / error states
  emptyState: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 32,
  },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.indigoSemantic.bg,
  },
  emptyTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 22,
    color: Colors.navy,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#5F6B80',
    textAlign: 'center',
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C9BEEB',
    backgroundColor: '#FFFFFF',
  },
  emptyActionText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 18,
    color: Colors.brandAccent,
  },
  retryBtn: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 999,
    backgroundColor: Colors.brandAccent,
  },
  retryBtnText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 18,
    color: '#FFFFFF',
  },
  // Loading
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 252, 247, 0.7)',
  },
  footerLoading: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  footerEnd: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  footerEndText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  // Press states
  btnPressed: {
    transform: [{ scale: 0.96 }],
    opacity: 0.9,
  },
});
