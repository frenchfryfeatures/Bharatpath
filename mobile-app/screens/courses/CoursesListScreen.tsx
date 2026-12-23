import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle,
  Clock,
  Crown,
  Lock,
  MagnifyingGlass,
  PlayCircle,
  SlidersHorizontal,
  Sparkle,
  ArrowRight,
  GraduationCap,
  X,
} from 'phosphor-react-native';
import { AppModal as Modal } from '@/components/layout/AppModal';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import { CourseSummary } from '@/types/course';
import {
  formatPriceINR,
  isSubscriptionRequiredError,
  listCourses,
} from '@/services/api/courses';

interface Props {
  onBack?: () => void;
}

type CourseStatusFilter = 'all' | 'not_started' | 'in_progress' | 'completed' | 'locked';
type CourseSortOption = 'default' | 'progress' | 'price_asc';

const STATUS_FILTER_OPTIONS: { value: CourseStatusFilter; label: string }[] = [
  { value: 'all', label: 'All courses' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'not_started', label: 'Not started' },
  { value: 'completed', label: 'Completed' },
  { value: 'locked', label: 'Not purchased' },
];

const SORT_OPTIONS: { value: CourseSortOption; label: string }[] = [
  { value: 'default', label: 'Recommended' },
  { value: 'progress', label: 'Most progress' },
  { value: 'price_asc', label: 'Price: Low to high' },
];

function isCourseInProgress(course: CourseSummary) {
  return (
    course.purchased &&
    !course.completed &&
    (course.percent_complete > 0 || course.lessons_completed > 0)
  );
}

function isCourseNotStarted(course: CourseSummary) {
  return course.purchased && !course.completed && !isCourseInProgress(course);
}

export function CoursesListScreen({ onBack }: Props) {
  const router = useRouter();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [subscriptionRequired, setSubscriptionRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<CourseStatusFilter>('all');
  const [sortBy, setSortBy] = useState<CourseSortOption>('default');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState<CourseStatusFilter>('all');
  const [draftSort, setDraftSort] = useState<CourseSortOption>('default');
  const searchAnim = useRef(new Animated.Value(0)).current;
  const searchInputRef = useRef<TextInput>(null);
  const scrollRef = useRef<ScrollView>(null);
  const inFlight = useRef(false);
  const hasData = useRef(false);

  // `manual`: the refresh button or pull-to-refresh, which show a spinner.
  // A return to the screen refetches quietly, keeping the list on screen.
  const load = useCallback(async (manual = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (manual) setRefreshing(true);
    setError(null);
    setSubscriptionRequired(false);
    try {
      const data = await listCourses();
      setCourses(data);
      hasData.current = true;
    } catch (caught) {
      if (isSubscriptionRequiredError(caught)) {
        setCourses([]);
        hasData.current = false;
        setSubscriptionRequired(true);
      } else if (!hasData.current || manual) {
        setError('Could not load courses at this time.');
      }
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Every visit: a course finished or bought elsewhere shows at once.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const openSearch = useCallback(() => {
    setIsSearchActive(true);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    searchAnim.setValue(0);
    Animated.timing(searchAnim, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
  }, [searchAnim]);

  const closeSearch = useCallback(() => {
    Keyboard.dismiss();
    Animated.timing(searchAnim, {
      toValue: 0,
      duration: 180,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setIsSearchActive(false);
        setSearchQuery('');
      }
    });
  }, [searchAnim]);

  // Hardware back on Android exits search mode cleanly before leaving the screen.
  useFocusEffect(
    useCallback(() => {
      if (!isSearchActive || filterSheetOpen) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        closeSearch();
        return true;
      });
      return () => sub.remove();
    }, [isSearchActive, filterSheetOpen, closeSearch]),
  );

  const goBack = () => {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace('/home');
  };

  const handleCoursePress = (courseId: string) => {
    router.push({
      pathname: '/course-detail',
      params: { courseId },
    });
  };

  const hasCatalogue = courses.length > 0 && !subscriptionRequired;
  const hasActiveFilter = statusFilter !== 'all' || sortBy !== 'default';

  const filteredCourses = useMemo(() => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = courses.filter((course) => {
      if (tokens.length > 0) {
        const haystack = `${course.title} ${course.code || ''}`.toLowerCase();
        if (!tokens.every((token) => haystack.includes(token))) return false;
      }
      switch (statusFilter) {
        case 'in_progress':
          return isCourseInProgress(course);
        case 'not_started':
          return isCourseNotStarted(course);
        case 'completed':
          return course.completed;
        case 'locked':
          return !course.purchased;
        default:
          return true;
      }
    });

    if (sortBy === 'progress') {
      return [...list].sort((a, b) => b.percent_complete - a.percent_complete);
    }
    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.price_minor - b.price_minor);
    }
    return list;
  }, [courses, searchQuery, statusFilter, sortBy]);

  const openFilterSheet = () => {
    setDraftStatus(statusFilter);
    setDraftSort(sortBy);
    setFilterSheetOpen(true);
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setSortBy('default');
  };

  const progressMetrics = [
    {
      label: 'Completed',
      value: courses.filter((course) => course.completed).length,
      icon: CheckCircle,
      tint: Colors.green,
    },
    {
      label: 'In progress',
      value: courses.filter(isCourseInProgress).length,
      icon: PlayCircle,
      tint: Colors.indigoSemantic,
    },
    {
      label: 'Lessons done',
      value: courses.reduce((total, course) => total + course.lessons_completed, 0),
      icon: BookOpen,
      tint: Colors.amber,
    },
  ];

  const activeFilterChips = hasActiveFilter ? (
    <View style={styles.activeFiltersRow}>
      {statusFilter !== 'all' && (
        <Pressable
          style={styles.activeFilterChip}
          onPress={() => setStatusFilter('all')}
          accessibilityRole="button"
          accessibilityLabel="Remove status filter"
        >
          <Text style={styles.activeFilterChipText}>
            {STATUS_FILTER_OPTIONS.find((opt) => opt.value === statusFilter)?.label}
          </Text>
          <X size={12} color={Colors.brandAccent} weight="bold" />
        </Pressable>
      )}
      {sortBy !== 'default' && (
        <Pressable
          style={styles.activeFilterChip}
          onPress={() => setSortBy('default')}
          accessibilityRole="button"
          accessibilityLabel="Remove sort order"
        >
          <Text style={styles.activeFilterChipText}>
            {SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label}
          </Text>
          <X size={12} color={Colors.brandAccent} weight="bold" />
        </Pressable>
      )}
    </View>
  ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Header — smoothly transitions into the top-of-page Search Bar when active */}
      {isSearchActive ? (
        <Animated.View
          style={[
            styles.topSearchHeader,
            {
              opacity: searchAnim,
              transform: [
                {
                  translateY: searchAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [12, 0],
                  }),
                },
                {
                  scale: searchAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.98, 1],
                  }),
                },
              ],
            },
          ]}
        >
          <Pressable
            style={styles.topSearchBackBtn}
            onPress={closeSearch}
            accessibilityRole="button"
            accessibilityLabel="Exit course search"
          >
            <ArrowLeft size={18} color={Colors.navy} weight="bold" />
          </Pressable>

          <View style={[styles.searchBar, styles.topSearchBarActive]}>
            <MagnifyingGlass size={16} color={Colors.brandAccent} weight="bold" />
            <TextInput
              ref={searchInputRef}
              style={styles.searchInput}
              placeholder="Search skill courses…"
              placeholderTextColor={Colors.text.muted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
              autoCorrect={false}
              autoCapitalize="none"
            />
            {searchQuery.length > 0 && (
              <Pressable
                hitSlop={8}
                onPress={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <X size={16} color={Colors.text.muted} weight="bold" />
              </Pressable>
            )}
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.filterBtn,
              hasActiveFilter && styles.filterBtnActive,
              pressed && styles.btnPressed,
            ]}
            onPress={openFilterSheet}
            accessibilityRole="button"
            accessibilityLabel="Filter skill courses"
          >
            <SlidersHorizontal
              size={18}
              color={hasActiveFilter ? Colors.brandAccent : Colors.navy}
              weight="bold"
            />
            {hasActiveFilter && <View style={styles.filterBadgeDot} />}
          </Pressable>
        </Animated.View>
      ) : (
        <View style={styles.header}>
          <Pressable
            style={styles.backBtn}
            onPress={goBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={18} color={Colors.navy} weight="bold" />
          </Pressable>
          <View style={styles.headerTextGroup}>
            <Text style={styles.headerTitle}>Skill Courses</Text>
          </View>
        </View>
      )}

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        {!isSearchActive && (
          <>
            <LinearGradient
              colors={[Colors.navy, Colors.indigoSemantic.fg]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.overviewBanner}
            >
              <View style={styles.overviewRow}>
                <View style={styles.overviewCopy}>
                  <Text accessibilityRole="header" style={styles.overviewTitle}>
                    Self-paced videos
                  </Text>
                  <Text style={styles.overviewBody}>
                    Explore workplace communication, problem solving, software engineering and interview prep.
                  </Text>
                </View>
                <View style={styles.overviewIcon}>
                  <GraduationCap size={28} color={Colors.goldWarm} weight="duotone" />
                </View>
              </View>
              {/* The score offer applies to a single course and is hidden after the first purchase. */}
              {hasCatalogue && !courses.some((course) => course.purchased) && (
                <View style={styles.scoreOffer}>
                  <Sparkle size={14} color={Colors.goldWarm} weight="fill" />
                  <Text style={styles.scoreOfferText}>
                    Earn up to 30 Bharatpath Score points
                  </Text>
                </View>
              )}
            </LinearGradient>

            {hasCatalogue && (
              <>
                <View style={styles.progressSummary}>
                  <Text accessibilityRole="header" style={styles.summaryTitle}>Your progress</Text>
                  <View style={styles.metricRow}>
                    {progressMetrics.map(({ label, value, icon: Icon, tint }) => (
                      <View key={label} style={styles.metricCard} accessible>
                        <View style={styles.metricValueRow}>
                          <View style={[styles.metricIcon, { backgroundColor: tint.bg }]}>
                            <Icon size={15} color={tint.fg} weight="bold" />
                          </View>
                          <Text style={styles.metricValue}>{value}</Text>
                        </View>
                        <Text
                          style={styles.metricLabel}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.85}
                        >
                          {label}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>

                {/* Search trigger + Filter just above the starting of the course list */}
                <View style={styles.searchSection}>
                  <View style={styles.searchFilterRow}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.searchBar,
                        pressed && styles.searchBarPressed,
                      ]}
                      onPress={openSearch}
                      accessibilityRole="search"
                      accessibilityLabel="Search skill courses"
                    >
                      <MagnifyingGlass size={16} color={Colors.text.muted} weight="bold" />
                      <Text style={styles.searchPlaceholderText} numberOfLines={1}>
                        Search skill courses…
                      </Text>
                    </Pressable>

                    <Pressable
                      style={({ pressed }) => [
                        styles.filterBtn,
                        hasActiveFilter && styles.filterBtnActive,
                        pressed && styles.btnPressed,
                      ]}
                      onPress={openFilterSheet}
                      accessibilityRole="button"
                      accessibilityLabel="Filter skill courses"
                    >
                      <SlidersHorizontal
                        size={18}
                        color={hasActiveFilter ? Colors.brandAccent : Colors.navy}
                        weight="bold"
                      />
                      {hasActiveFilter && <View style={styles.filterBadgeDot} />}
                    </Pressable>
                  </View>

                  {activeFilterChips}
                </View>
              </>
            )}
          </>
        )}

        {isSearchActive && hasCatalogue && (
          <Animated.View
            style={[
              styles.searchResultsHeader,
              {
                opacity: searchAnim,
                transform: [
                  {
                    translateY: searchAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [10, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            {activeFilterChips}
            <Text style={styles.searchResultsCount}>
              {searchQuery.trim()
                ? `${filteredCourses.length} ${filteredCourses.length === 1 ? 'course' : 'courses'} matching "${searchQuery.trim()}"`
                : `Showing ${filteredCourses.length} ${filteredCourses.length === 1 ? 'course' : 'courses'}`}
            </Text>
          </Animated.View>
        )}

        {/* Loading state */}
        {loading && courses.length === 0 && (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={Colors.brandAccent} />
            <Text style={styles.loadingText}>Loading catalogue…</Text>
          </View>
        )}

        {/* 402 Subscription Required Paywall */}
        {subscriptionRequired && (
          <View style={styles.subscriptionCard}>
            <View style={styles.subscriptionIconContainer}>
              <Crown size={28} color="#B9891A" weight="fill" />
            </View>
            <Text style={styles.subscriptionTitle}>
              Membership Access Required
            </Text>
            <Text style={styles.subscriptionBody}>
              Skill courses and certified add-ons are available exclusively to
              active BharatPath members.
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.subscribeBtn,
                pressed && styles.btnPressed,
              ]}
              onPress={() => router.push('/you')}
            >
              <Text style={styles.subscribeBtnText}>View Membership Plans</Text>
              <ArrowRight size={14} color="#FFFFFF" weight="bold" />
            </Pressable>
          </View>
        )}

        {/* Error state */}
        {error && !subscriptionRequired && (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable style={styles.retryBtn} onPress={() => void load(true)}>
              <Text style={styles.retryBtnText}>Try Again</Text>
            </Pressable>
          </View>
        )}

        {/* Empty catalogue */}
        {!loading && !subscriptionRequired && !error && courses.length === 0 && (
          <View style={styles.emptyCard}>
            <GraduationCap size={36} color={Colors.text.muted} weight="duotone" />
            <Text style={styles.emptyTitle}>New Courses Coming Soon</Text>
            <Text style={styles.emptyBody}>
              Our career experts are preparing certified skill modules. Check back
              soon!
            </Text>
          </View>
        )}

        {/* Filtered empty state */}
        {hasCatalogue && filteredCourses.length === 0 && (
          <View style={styles.emptyCard}>
            <MagnifyingGlass size={32} color={Colors.text.muted} weight="duotone" />
            <Text style={styles.emptyTitle}>No matching courses</Text>
            <Text style={styles.emptyBody}>
              Try a different search keyword or reset your filters.
            </Text>
            <Pressable
              style={({ pressed }) => [styles.clearFiltersBtn, pressed && styles.btnPressed]}
              onPress={clearAllFilters}
            >
              <Text style={styles.clearFiltersBtnText}>Clear search & filters</Text>
            </Pressable>
          </View>
        )}

        {/* Course Cards */}
        {filteredCourses.map((course) => {
          const isPurchased = course.purchased;
          const isDone = course.completed;
          const inProgress = isCourseInProgress(course);

          return (
            <Pressable
              key={course.id}
              style={({ pressed }) => [
                styles.courseCard,
                pressed && styles.cardPressed,
              ]}
              onPress={() => handleCoursePress(course.id)}
            >
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle} numberOfLines={2}>{course.title}</Text>
                {isDone ? (
                  <View style={styles.completedPill}>
                    <CheckCircle size={12} color={Colors.green.fg} weight="fill" />
                    <Text style={styles.completedPillText}>COMPLETED</Text>
                  </View>
                ) : inProgress ? (
                  <View style={styles.inProgressPill}>
                    <Text style={styles.inProgressPillText}>IN PROGRESS</Text>
                  </View>
                ) : isPurchased ? (
                  <View style={styles.notStartedPill}>
                    <Text style={styles.notStartedPillText}>NOT STARTED</Text>
                  </View>
                ) : (
                  <View style={styles.pricePill}>
                    <Text style={styles.pricePillText}>
                      {formatPriceINR(course.price_minor)}
                    </Text>
                  </View>
                )}
              </View>

              {/* Meta row */}
              <View style={styles.cardMetaRow}>
                <View style={styles.metaItem}>
                  <BookOpen size={14} color={Colors.text.muted} />
                  <Text style={styles.metaText}>
                    {course.lessons_total} {course.lessons_total === 1 ? 'Lesson' : 'Lessons'}
                  </Text>
                </View>
                <View style={styles.metaDot} />
                <View style={styles.metaItem}>
                  <Clock size={14} color={Colors.text.muted} />
                  <Text style={styles.metaText}>Self-Paced Video</Text>
                </View>
              </View>

              {/* Progress bar if purchased */}
              {isPurchased && (
                <View style={styles.progressContainer}>
                  <View style={styles.progressHeader}>
                    <Text style={styles.progressLabel}>
                      {course.percent_complete}% Done
                    </Text>
                    <Text style={styles.progressSub}>
                      {course.lessons_completed} of {course.lessons_total} {course.lessons_total === 1 ? 'lesson' : 'lessons'}
                      {course.assessments_total ? ` • ${course.assessments_passed} of ${course.assessments_total} ${course.assessments_total === 1 ? 'assessment' : 'assessments'}` : ''}
                    </Text>
                  </View>
                  <View style={styles.progressBarTrack}>
                    <View
                      style={[
                        styles.progressBarFill,
                        { width: `${course.percent_complete}%` },
                      ]}
                    />
                  </View>
                </View>
              )}

              {/* Footer CTA Button */}
              <View style={styles.cardFooter}>
                <Text style={styles.ctaText}>
                  {isDone
                    ? 'Review Course'
                    : inProgress
                      ? 'Continue Learning'
                      : isPurchased
                        ? 'Start Learning'
                        : 'View Syllabus'}
                </Text>
                {course.locked ? (
                  <Lock size={14} color={Colors.brandAccent} weight="bold" />
                ) : (
                  <ArrowRight size={14} color={Colors.brandAccent} weight="bold" />
                )}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Filter & Sort Bottom Sheet */}
      <Modal
        visible={filterSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterSheetOpen(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable style={styles.sheetScrim} onPress={() => setFilterSheetOpen(false)} />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter courses</Text>
              <Pressable
                style={styles.sheetCloseBtn}
                onPress={() => setFilterSheetOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close filters"
              >
                <X size={18} color={Colors.navy} weight="bold" />
              </Pressable>
            </View>

            <View style={styles.sheetSection}>
              <Text style={styles.sheetSectionLabel}>COURSE STATUS</Text>
              <View style={styles.sheetChipsWrap}>
                {STATUS_FILTER_OPTIONS.map((option) => {
                  const active = draftStatus === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      style={[styles.sheetChip, active && styles.sheetChipActive]}
                      onPress={() => setDraftStatus(option.value)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.sheetChipText, active && styles.sheetChipTextActive]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.sheetSection}>
              <Text style={styles.sheetSectionLabel}>SORT BY</Text>
              <View style={styles.sheetChipsWrap}>
                {SORT_OPTIONS.map((option) => {
                  const active = draftSort === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      style={[styles.sheetChip, active && styles.sheetChipActive]}
                      onPress={() => setDraftSort(option.value)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.sheetChipText, active && styles.sheetChipTextActive]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.sheetFooter}>
              <Pressable
                style={({ pressed }) => [styles.sheetResetBtn, pressed && styles.btnPressed]}
                onPress={() => {
                  setDraftStatus('all');
                  setDraftSort('default');
                  setStatusFilter('all');
                  setSortBy('default');
                  setFilterSheetOpen(false);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.sheetResetBtnText}>Reset</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.sheetApplyBtn, pressed && styles.btnPressed]}
                onPress={() => {
                  setStatusFilter(draftStatus);
                  setSortBy(draftSort);
                  setFilterSheetOpen(false);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.sheetApplyBtnText}>Apply filters</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.offWhite,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surface.border,
  },
  topSearchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.opt10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surface.border,
    backgroundColor: Colors.offWhite,
  },
  topSearchBackBtn: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topSearchBarActive: {
    borderColor: Colors.brandAccent,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  headerTextGroup: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    color: Colors.navy,
  },
  content: {
    padding: Spacing.base,
    paddingBottom: 40,
    gap: Spacing.base,
  },
  overviewBanner: {
    backgroundColor: Colors.navy,
    borderRadius: Radii.card,
    overflow: 'hidden',
    padding: Spacing.base,
    gap: Spacing.md,
  },
  overviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  overviewCopy: {
    flex: 1,
    gap: Spacing.xs,
  },
  overviewTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 19,
    lineHeight: 24,
    color: Colors.text.onNavy,
  },
  overviewBody: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.offWhite,
  },
  overviewIcon: {
    width: 50,
    height: 50,
    borderRadius: Radii.iconWellLg,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreOffer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.opt6,
    paddingTop: Spacing.opt10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
  },
  scoreOfferText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 16,
    color: Colors.goldWarm,
  },
  progressSummary: {
    gap: Spacing.sm,
  },
  summaryTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: Colors.navy,
  },
  metricRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  metricCard: {
    flex: 1,
    gap: Spacing.opt6,
    paddingHorizontal: Spacing.opt10,
    paddingVertical: Spacing.md,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    backgroundColor: Colors.surface.card,
  },
  metricValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.opt6,
    flexWrap: 'wrap',
  },
  metricIcon: {
    width: 26,
    height: 26,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricValue: {
    flexShrink: 1,
    fontFamily: 'SpaceMono-Bold',
    fontSize: 18,
    lineHeight: 24,
    color: Colors.navy,
  },
  metricLabel: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 16,
    color: Colors.text.muted,
  },
  searchSection: {
    gap: Spacing.sm,
  },
  searchFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.opt10,
    minHeight: 46,
    paddingHorizontal: Spacing.opt14,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    borderRadius: Radii.card,
  },
  searchBarPressed: {
    backgroundColor: Colors.indigoSemantic.bg,
    borderColor: Colors.brandAccent,
  },
  searchPlaceholderText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 18,
    color: Colors.text.muted,
  },
  searchInput: {
    flex: 1,
    height: 44,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    color: Colors.navy,
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  searchResultsHeader: {
    gap: Spacing.sm,
  },
  searchResultsCount: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.text.muted,
  },
  filterBtn: {
    position: 'relative',
    width: 46,
    height: 46,
    borderRadius: Radii.card,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
    backgroundColor: Colors.indigoSemantic.bg,
    borderColor: Colors.brandAccent,
  },
  filterBadgeDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.gold,
    borderWidth: 1.5,
    borderColor: Colors.surface.card,
  },
  activeFiltersRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  activeFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    backgroundColor: Colors.indigoSemantic.bg,
    borderWidth: 1,
    borderColor: '#D8CEF8',
  },
  activeFilterChipText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    color: Colors.brandAccent,
  },
  clearFiltersBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: Radii.pill,
    backgroundColor: Colors.brandAccent,
  },
  clearFiltersBtnText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: Colors.surface.overlay,
  },
  sheetScrim: {
    ...StyleSheet.absoluteFillObject,
  },
  sheetCard: {
    backgroundColor: Colors.offWhite,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
    gap: Spacing.lg,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    color: Colors.navy,
  },
  sheetCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSection: {
    gap: Spacing.opt10,
  },
  sheetSectionLabel: {
    fontFamily: 'SpaceMono-Bold',
    fontSize: 11,
    letterSpacing: 0.8,
    color: Colors.text.muted,
  },
  sheetChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  sheetChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
  },
  sheetChipActive: {
    backgroundColor: Colors.brandAccent,
    borderColor: Colors.brandAccent,
  },
  sheetChipText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: Colors.navy,
  },
  sheetChipTextActive: {
    color: '#FFFFFF',
  },
  sheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingTop: Spacing.xs,
  },
  sheetResetBtn: {
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetResetBtnText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: Colors.navy,
  },
  sheetApplyBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: Radii.pill,
    backgroundColor: Colors.brandAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetApplyBtnText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: '#FFFFFF',
  },
  centerContainer: {
    paddingVertical: 50,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: Colors.text.muted,
  },
  subscriptionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  subscriptionIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  subscriptionTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: Colors.navy,
    textAlign: 'center',
  },
  subscriptionBody: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.text.muted,
    textAlign: 'center',
  },
  subscribeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.brandAccent,
    borderRadius: Radii.pill,
    paddingHorizontal: 20,
    paddingVertical: 12,
    marginTop: 8,
  },
  subscribeBtnText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  errorCard: {
    backgroundColor: Colors.red.bg,
    borderRadius: Radii.card,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: Colors.red.fg,
  },
  retryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: Colors.navy,
    borderRadius: Radii.pill,
  },
  retryBtnText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    color: '#FFFFFF',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.xs,
  },
  emptyTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: Colors.navy,
    marginTop: 6,
  },
  emptyBody: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    color: Colors.text.muted,
    textAlign: 'center',
  },
  courseCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    padding: Spacing.base,
    gap: Spacing.sm,
  },
  cardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  completedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.green.bg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    flexShrink: 0,
  },
  completedPillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    color: Colors.green.fg,
  },
  inProgressPill: {
    backgroundColor: Colors.indigoSemantic.bg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    flexShrink: 0,
  },
  inProgressPillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    color: Colors.indigoSemantic.fg,
  },
  notStartedPill: {
    backgroundColor: Colors.surface.tint,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    flexShrink: 0,
  },
  notStartedPillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    color: Colors.text.muted,
  },
  pricePill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    flexShrink: 0,
  },
  pricePillText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 12,
    color: '#1D4ED8',
  },
  cardTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 17,
    color: Colors.navy,
    lineHeight: 22,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    color: Colors.text.muted,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: Colors.surface.border,
  },
  progressContainer: {
    marginTop: 4,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  progressLabel: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 11,
    color: Colors.brandAccent,
  },
  progressSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    color: Colors.text.muted,
  },
  progressBarTrack: {
    height: 5,
    borderRadius: 2.5,
    backgroundColor: Colors.surface.tint,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: Colors.brandAccent,
    borderRadius: 2.5,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.surface.hairline,
    marginTop: 4,
  },
  ctaText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 13,
    color: Colors.brandAccent,
  },
  btnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
