import {ProfileInsightsSummary} from "./ProfileInsightsScreen";
/**
 * BharatPath - ProfileScreen ("You" Screen)
 *
 * Shows the candidate's real profile data from the backend:
 *   - Name and location (city, state) from `GET /candidate/profile`
 *   - Score + band from `GET /candidate/score/me` (dash while PENDING)
 *   - Applied count from `GET /candidate/applications`
 *   - Add-ons count (completed courses + completed interview sessions)
 *
 * The profile response carries no phone number, so the subtitle is the
 * location only. The score is never invented - a dash means "still
 * computing" and is the honest state while the scoring worker runs.
 *
 * Sections:
 * - MY INFORMATION (Profile details, Attribute report, Interview report;
 *   Language only when LANGUAGE_CHOICE_ENABLED)
 * - PRIVACY AND DATA (Who has seen me, Download data, Privacy Policy, Logout)
 * - Sticky bottom tab bar with "You" tab active
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  Platform,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  UserCircle,
  LockKey,
  CaretRight,
  FileText,
  Compass,
  MicrophoneStage,
  Translate,
  Eye,
  DownloadSimple,
  SignOut,
  GraduationCap,
  CreditCard,
  BookOpen,
  PencilSimple,
  SlidersHorizontal,
  Lifebuoy,
  BookmarkSimple,
} from 'phosphor-react-native';
import { Colors, Spacing } from '@/theme/tokens';
import { BottomTabBar, TabName } from '@/components/navigation/BottomTabBar';
import { LANGUAGE_CHOICE_ENABLED } from '@/services/storage/locale';

export interface ProfileScreenProps {
  /** Candidate's full name from `candidate_profiles.full_name`. */
  name?: string;
  /** Avatar initials, derived from the name. */
  initials?: string;
  /** Pre-signed or active profile photo URL. */
  photoUrl?: string | null;
  /** Callback when candidate taps avatar or edit photo. */
  onEditPhotoPress?: () => void;
  /** "City, ST" subtitle from `GET /candidate/profile`. No phone number. */
  locationLabel?: string;
  /** Score band label (e.g. "Solid"). Currently unused on this card - the
   *  score card shows only the number, not the band. Kept on the props for
   *  callers that still pass it. */
  bandName?: string;
  /** Real score value. Undefined while PENDING or on error - show a dash. */
  score?: number;
  /** True while the score is still being computed (PENDING) or loading. */
  scorePending?: boolean;
  /** Number of applications. Undefined while loading; 0 is a real zero. */
  appliedCount?: number;
  /** Completed courses + completed interview sessions. Undefined while loading. */
  addonsCount?: number;
  /** Candidate's subscription state ('ACTIVE', 'NONE', etc.) */
  subscriptionState?: string;
  /** True if the candidate has active paid subscription access */
  hasSubscriptionAccess?: boolean;
  activeTab?: TabName;
  onTabPress?: (tab: TabName, href: string) => void;
  onScorePress?: () => void;
  onAppliedPress?: () => void;
  onAddonsPress?: () => void;
  onResumeDetailsPress?: () => void;
  /** Pull-to-refresh (2026-11-23). */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Opens the Job preferences screen (2026-11-23). */
  onJobPreferencesPress?: () => void;
  onResumeReviewPress?: () => void;
  /** The candidate's bookmarked jobs (2026-12-01). */
  onSavedJobsPress?: () => void;
  onSubscriptionPress?: () => void;
  onAttributeReportPress?: () => void;
  onInterviewReportPress?: () => void;
  onCoursesPress?: () => void;
  onCollegePress?: () => void;
  onLanguagePress?: () => void;
  onChangePasswordPress?: () => void;
  onWhoHasSeenMePress?: () => void;
  onSupportPress?: () => void;
  onDownloadDataPress?: () => void;
  onLogoutPress?: () => void;
  onPrivacyPolicyPress?: () => void;
  /** @deprecated Use onLogoutPress */
  onDeleteAccountPress?: () => void;
}

export function ProfileScreen({
  name,
  initials,
  photoUrl,
  onEditPhotoPress,
  locationLabel,
  bandName,
  score,
  scorePending = true,
  appliedCount,
  addonsCount,
  subscriptionState,
  hasSubscriptionAccess,
  activeTab = 'you',
  onTabPress,
  onScorePress,
  onAppliedPress,
  onAddonsPress,
  onResumeDetailsPress,
  onResumeReviewPress,
  onSavedJobsPress,
  onSubscriptionPress,
  onAttributeReportPress,
  onInterviewReportPress,
  onCoursesPress,
  onCollegePress,
  onLanguagePress,
  onChangePasswordPress,
  onWhoHasSeenMePress,
  onSupportPress,
  onDownloadDataPress,
  onLogoutPress,
  onPrivacyPolicyPress,
  onDeleteAccountPress,
  onJobPreferencesPress,
  refreshing = false,
  onRefresh,
}: ProfileScreenProps) {
  const handleLogout = onLogoutPress || onDeleteAccountPress;
  const insets = useSafeAreaInsets();
  const displayName = name?.trim() || 'Candidate';
  const displayInitials = initials?.trim() || '?';
  const scoreDisplay = score != null ? String(score) : '-';
  const appliedDisplay = appliedCount != null ? String(appliedCount) : '-';
  const addonsDisplay = addonsCount != null ? String(addonsCount) : '-';
  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 130 + Math.max(insets.bottom, 24) },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#5F4DB2" colors={['#5F4DB2']} />
            ) : undefined
          }
        >
          {/* Header with avatar badge and candidate info */}
          <View style={styles.header}>
            <Pressable
              style={({ pressed }) => [
                styles.avatarWrapper,
                pressed && Boolean(onEditPhotoPress) && styles.cardPressed,
              ]}
              onPress={onEditPhotoPress}
              disabled={!onEditPhotoPress}
              accessibilityRole="button"
              accessibilityLabel={photoUrl ? 'Change profile photo' : 'Upload profile photo'}
            >
              <View style={styles.avatarBadge}>
                {photoUrl ? (
                  <Image source={{ uri: photoUrl }} style={styles.avatarImage} />
                ) : (
                  <Text style={styles.avatarText}>{displayInitials}</Text>
                )}
              </View>
              {onEditPhotoPress ? (
                <View style={styles.avatarPencilBadge}>
                  <PencilSimple size={12} color="#5F4DB2" weight="bold" />
                </View>
              ) : null}
            </Pressable>

            <View style={styles.userInfo}>
              <Text style={styles.userName}>{displayName}</Text>
              {locationLabel ? (
                <Text style={styles.userSub}>{locationLabel}</Text>
              ) : null}
              {onEditPhotoPress ? (
                <Pressable
                  onPress={onEditPhotoPress}
                  hitSlop={6}
                  style={styles.editPhotoLinkTouch}
                >
                  <Text style={styles.editPhotoLink}>
                    {photoUrl ? 'Change photo' : 'Upload photo'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.scoreSection}>
            <Pressable
              style={({ pressed }) => [
                styles.statCardDark,
                pressed && styles.cardPressed,
              ]}
              onPress={onScorePress}
              accessibilityRole="button"
              accessibilityLabel={`Bharatpath Score: ${scorePending && score == null ? 'being prepared' : scoreDisplay}. View your Bharatpath Score.`}
            >
              <View style={styles.statCardHeader}>
                <Text style={styles.statLabelDark}>Bharatpath Score</Text>
                <CaretRight size={18} color="#F1EAF7" weight="bold" />
              </View>
              {scorePending && score == null ? (
                <ActivityIndicator
                  size="small"
                  color="#F1EAF7"
                  style={styles.statSpinner}
                />
              ) : (
                <View style={styles.scoreValueRow}>
                  <Text style={styles.statValueDark}>{scoreDisplay}</Text>
                  {score != null && <Text style={styles.scoreMax}>/ 1000</Text>}
                </View>
              )}
              <Text style={styles.scoreCaption}>{score == null ? scorePending ? 'Your Bharatpath Score is being prepared' : 'Your Bharatpath Score is not available yet' : 'Explore your readiness band'}</Text>
            </Pressable>
          </View>
          <View style={styles.statsRow}>
            {/* Applied Card */}
            <Pressable
              style={({ pressed }) => [
                styles.statCardLight,
                pressed && styles.cardPressed,
              ]}
              onPress={onAppliedPress}
              accessibilityRole="button"
            >
              <View style={styles.statCardHeader}>
                <Text style={styles.statLabelLight}>Applied</Text>
                <CaretRight size={11} color="#6E7889" weight="bold" />
              </View>
              <Text style={styles.statValueLight}>{appliedDisplay}</Text>
            </Pressable>

            {/* Add-ons Card */}
            <Pressable
              style={({ pressed }) => [
                styles.statCardLight,
                pressed && styles.cardPressed,
              ]}
              onPress={onAddonsPress}
              accessibilityRole="button"
            >
              <View style={styles.statCardHeader}>
                <Text style={styles.statLabelLight}>Add-ons</Text>
                <CaretRight size={11} color="#6E7889" weight="bold" />
              </View>
              <Text style={styles.statValueLight}>{addonsDisplay}</Text>
            </Pressable>
          </View>

          <ProfileInsightsSummary/>
          {/* Section: MY INFORMATION */}
          <View style={styles.sectionContainer}>
            <View style={styles.sectionEyebrow}>
              <UserCircle size={12} color="#A87C17" weight="bold" />
              <Text style={styles.sectionEyebrowText}>MY INFORMATION</Text>
            </View>

            {/* Profile details */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onResumeDetailsPress}
              accessibilityRole="button"
            >
              <UserCircle size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Profile details</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Job preferences (2026-11-23) */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onJobPreferencesPress}
              accessibilityRole="button"
            >
              <SlidersHorizontal size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Job preferences</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Bharatpath Builder */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onResumeReviewPress}
              accessibilityRole="button"
            >
              <FileText size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Bharatpath Builder</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Saved jobs (2026-12-01) */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onSavedJobsPress}
              accessibilityRole="button"
            >
              <BookmarkSimple size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Saved jobs</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Subscription */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onSubscriptionPress}
              accessibilityRole="button"
            >
              <CreditCard size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Subscription</Text>
              {subscriptionState ? (
                <View
                  style={[
                    styles.subBadgePill,
                    hasSubscriptionAccess
                      ? styles.subBadgePillActive
                      : styles.subBadgePillDefault,
                  ]}
                >
                  <Text
                    style={[
                      styles.subBadgePillText,
                      hasSubscriptionAccess
                        ? styles.subBadgePillActiveText
                        : styles.subBadgePillDefaultText,
                    ]}
                  >
                    {subscriptionState}
                  </Text>
                </View>
              ) : null}
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Attribute report (commented out as requested) */}
            {/*
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onAttributeReportPress}
              accessibilityRole="button"
            >
              <Compass size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Attribute report</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>
            */}

            {/* College */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onCollegePress}
              accessibilityRole="button"
            >
              <GraduationCap size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>College</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Certified skill courses */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onCoursesPress}
              accessibilityRole="button"
            >
              <BookOpen size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Certified skill courses</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Interview report */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onInterviewReportPress}
              accessibilityRole="button"
            >
              <MicrophoneStage size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Interview report</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Language: hidden while the app is English only */}
            {LANGUAGE_CHOICE_ENABLED ? (
              <Pressable
                style={({ pressed }) => [
                  styles.menuItem,
                  pressed && styles.cardPressed,
                ]}
                onPress={onLanguagePress}
                accessibilityRole="button"
              >
                <Translate size={20} color={Colors.navy} weight="duotone" />
                <Text style={styles.menuItemTitle}>Language</Text>
                <Text style={styles.menuItemSubText}>English</Text>
                <CaretRight size={16} color="#5F6B80" weight="bold" />
              </Pressable>
            ) : null}
          </View>

          {/* Section: PRIVACY AND DATA */}
          <View style={styles.sectionContainer}>
            <View style={styles.sectionEyebrow}>
              <LockKey size={12} color="#A87C17" weight="bold" />
              <Text style={styles.sectionEyebrowText}>PRIVACY AND DATA</Text>
            </View>

            {/* Change password */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onChangePasswordPress}
              accessibilityRole="button"
              accessibilityLabel="Change password"
            >
              <LockKey size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Change password</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Who has seen me */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={onWhoHasSeenMePress}
              accessibilityRole="button"
            >
              <Eye size={20} color={Colors.indigo} weight="duotone" />
              <Text style={styles.menuItemTitle}>Profile views</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Contact support (2026-11-26) */}
            <Pressable
              style={({ pressed }) => [styles.menuItem, pressed && styles.cardPressed]}
              onPress={onSupportPress}
              accessibilityRole="button"
              accessibilityLabel="Contact support"
            >
              <Lifebuoy size={20} color={Colors.indigo} weight="duotone" />
              <Text style={styles.menuItemTitle}>Contact support</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            <Pressable style={({ pressed }) => [styles.menuItem, pressed && styles.cardPressed]} onPress={onPrivacyPolicyPress} accessibilityRole="button" accessibilityLabel="Privacy Policy">
              <LockKey size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.menuItemTitle}>Privacy Policy</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>

            {/* Logout -- last in the list */}
            <Pressable
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.cardPressed,
              ]}
              onPress={handleLogout}
              accessibilityRole="button"
            >
              <SignOut size={20} color="#D9383A" weight="bold" />
              <Text style={[styles.menuItemTitle, styles.logoutText]}>Logout</Text>
              <CaretRight size={16} color="#5F6B80" weight="bold" />
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>

      {/* Floating Bottom Tab Bar */}
      {onTabPress && (
        <BottomTabBar activeTab={activeTab} onTabPress={onTabPress} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFCF7', // Matches brand offWhite canvas
  },
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: Spacing.xl,
    paddingBottom: 154, // Space for floating bottom tab bar so logout button is never cut
    gap: 20,
  },
  header: {
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatarBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#F1EAF7',
    borderWidth: 2,
    borderColor: '#5F4DB2',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 30,
  },
  avatarPencilBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#E7E0D4',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
    elevation: 2,
  },
  avatarText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 20,
    lineHeight: 24,
    color: '#4A3E8F',
  },
  editPhotoLinkTouch: {
    marginTop: 2,
  },
  editPhotoLink: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 12,
    lineHeight: 16,
    color: '#5F4DB2',
    fontWeight: '600',
  },
  userInfo: {
    flex: 1,
    gap: 4,
  },
  userName: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 21,
    lineHeight: 24,
    letterSpacing: -0.5,
    color: Colors.navy,
  },
  userSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 16,
    color: '#5F6B80',
  },
  statsRow: {
    paddingHorizontal: 20,
    flexDirection: 'row',
    gap: 8,
  },
  scoreSection: { paddingHorizontal: 20 },
  scoreValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  scoreMax: { fontFamily: 'GeneralSans-Medium', fontSize: 16, lineHeight: 22, color: '#E0DBF4' },
  scoreCaption: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#F1EAF7' },
  statCardDark: {
    backgroundColor: '#5F4DB2',
    borderWidth: 1,
    borderColor: '#5F4DB2',
    borderRadius: 20,
    padding: 20,
    gap: 10,
    minHeight: 156,
  },
  statCardLight: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 16,
    padding: 12,
    gap: 4,
    minHeight: 70,
  },
  statCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  statLabelDark: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    lineHeight: 24,
    color: '#F1EAF7',
  },
  statValueDark: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1,
    color: '#FFFFFF',
  },
  statSpinner: {
    height: 50,
    alignSelf: 'flex-start',
  },
  statLabelLight: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 11,
    lineHeight: 16,
    color: '#5F6B80',
  },
  statValueLight: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 20,
    lineHeight: 24,
    color: Colors.navy,
  },
  sectionContainer: {
    paddingHorizontal: 20,
    gap: 8,
  },
  sectionEyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingBottom: 4,
  },
  sectionEyebrowText: {
    fontFamily: Platform.select({
      ios: 'SpaceMono-Bold',
      android: 'SpaceMono-Bold',
      default: 'monospace',
    }),
    fontSize: 11,
    lineHeight: 12,
    letterSpacing: 1.2,
    fontWeight: '700',
    color: '#5F6B80',
  },
  menuItem: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  menuItemTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    lineHeight: 20,
    color: Colors.navy,
  },
  menuItemSubText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 16,
    color: '#5F6B80',
    marginRight: 4,
  },
  menuItemColumn: {
    flex: 1,
    gap: 2,
  },
  menuItemDate: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#5F6B80',
  },
  badgePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD6C7',
  },
  badgePillText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 16,
    color: Colors.navy,
  },
  subBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginRight: 4,
  },
  subBadgePillActive: {
    backgroundColor: '#E6F1EA',
  },
  subBadgePillDefault: {
    backgroundColor: '#F3EFE9',
  },
  subBadgePillText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 11,
    lineHeight: 14,
    textTransform: 'uppercase',
  },
  subBadgePillActiveText: {
    color: '#23805D',
  },
  subBadgePillDefaultText: {
    color: '#5F6B80',
  },
  cardPressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },
  logoutText: {
    color: '#D9383A',
  },
});
