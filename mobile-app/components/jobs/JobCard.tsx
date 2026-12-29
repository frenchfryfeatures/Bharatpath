import { matchReasonText } from '@/utils/matchReasons';
import React, { useRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import {
  ArrowRight,
  Briefcase,
  ChatCircleText,
  CheckCircle,
  Clock,
  Info,
  MapPin,
  Sparkle,
  SpinnerGap,
  Wallet,
  XCircle,
} from 'phosphor-react-native';
import { Colors, Typography } from '@/theme/tokens';
import type { ApplicationStage } from '@/types/application';
import type { BoardJobSummary, ExternalJobSummary } from '@/types/job';
import {
  formatClosing,
  formatExperienceMonths,
  formatPostedAgo,
  formatSalaryRangePaise,
  getInitials,
  pickFromString,
  workModeLabel,
} from '@/utils/helpers';
import { jobApplicationStatus } from '@/utils/jobApplicationStatus';
import type { JobCarouselLayout } from '@/utils/jobCarouselLayout';

interface JobCardProps {
  job: BoardJobSummary;
  onPress: () => void;
  applicationStage?: ApplicationStage | null;
  statusLoading?: boolean;
  statusError?: boolean;
  style?: StyleProp<ViewStyle>;
  carouselLayout?: JobCarouselLayout;
  onContentHeightChange?: (height: number) => void;
  matchReason?: string | null;
}

const MONOGRAM_BG = ['#F1EAF7', '#F7EFD6', '#E6F1EA', '#FBE7DF', '#E7E0D4'];
const MONOGRAM_FG = ['#4A3E8F', '#7A5C0E', '#1F6B45', '#993A22', '#5F6B80'];
const MUTED = '#5F6B80';
const PURPLE = '#4B2AC4';
const CARD_BORDER = 1;
const CARD_PADDING = 17;
const CARD_GAP = 12;
const COMPACT_PADDING = 12;
const COMPACT_GAP = 8;

export function JobCard({ job, onPress, applicationStage, statusLoading, statusError, style, carouselLayout, onContentHeightChange, matchReason }: JobCardProps) {
  const contentHeights = useRef({ body: 0, footer: 0 });
  const stage = applicationStage ?? job.application_stage;
  const status = jobApplicationStatus(
    job.eligibility,
    stage ?? (job.application_id ? 'SUBMITTED' : null),
    statusLoading,
    statusError,
    job.experience_met,
  );
  const canApply = status.kind === 'eligibility' && job.eligibility === 'ELIGIBLE' && job.experience_met !== false;
  const positive = canApply || stage === 'HIRED';
  const statusIcons = {
    application: CheckCircle,
    unknown: statusLoading ? SpinnerGap : Info,
    eligibility: canApply ? CheckCircle : job.eligibility === 'SCORE_PENDING' ? Info : XCircle,
  };
  const StatusIcon = statusIcons[status.kind];
  const statusColor = positive ? Colors.green.fg : status.kind === 'application' ? PURPLE : MUTED;
  const employer = job.employer_name || 'Employer';
  const workMode = workModeLabel(job.work_mode);
  const experience = job.experience_min_months === 0
    ? 'Freshers welcome'
    : formatExperienceMonths(job.experience_min_months);
  const compact = carouselLayout !== undefined;
  const experienceLabel = experience && job.experience_min_months !== 0
    ? compact ? `Min ${experience}` : `${experience} minimum`
    : experience;
  const salaryDisclosed = job.salary_disclosed !== false;
  const payUnit=job.pay_kind==="INCENTIVE_ONLY"?"":({DAILY:" / day",ANNUAL:" / year",HOURLY:" / hour"} as Record<string,string>)[job.pay_period||""]||" / mo";
  const badges=[job.match_band&&job.match_band+" match",job.walk_in_date&&"Walk-in · "+job.walk_in_date,matchReason].filter(Boolean).join(" · ");
  const salary = salaryDisclosed&&job.pay_kind==="INCENTIVE_ONLY"?"Incentive only":salaryDisclosed
    ? formatSalaryRangePaise(job.salary_min_minor, job.salary_max_minor)
    : 'Salary not disclosed';
  const posted = formatPostedAgo(job.published_at);
  const closing = formatClosing(job.deadline);
  const action = canApply ? 'Apply now' : 'View details';
  // Shorter beside the status in a carousel, so neither is cut off.
  const actionText = compact ? (canApply ? 'Apply' : 'View') : action;
  const visibleSkills = job.skills.slice(0, compact ? 2 : 4);
  const remainingSkills = job.skills.length - visibleSkills.length;
  // In a carousel the work mode shares the location line, so the title gets the width.
  const locationLabel = compact ? [job.location, workMode].filter(Boolean).join(' · ') : job.location;
  const postedLine = (
    <View style={[styles.fact, compact && styles.fullRow]}>
      <Clock size={13} color={MUTED} />
      <Text style={styles.footerText} numberOfLines={compact ? 1 : undefined}>
        {posted}
        {closing ? <Text style={closing.soon ? styles.closingSoon : undefined}>{' · ' + closing.label}</Text> : null}
      </Text>
    </View>
  );

  function measureContent(part: 'body' | 'footer', event: LayoutChangeEvent) {
    contentHeights.current[part] = event.nativeEvent.layout.height;
    const { body, footer } = contentHeights.current;
    if (!body || !footer) return;

    // Measure the contents independently of the shared outer minimum height.
    const padding = compact ? COMPACT_PADDING : CARD_PADDING;
    const gap = compact ? COMPACT_GAP : CARD_GAP;
    onContentHeightChange?.(Math.ceil(body + footer + gap + 2 * (padding + CARD_BORDER)));
  }

  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        compact && styles.compactCard,
        carouselLayout && { width: carouselLayout.width },
        style,
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[
        `${job.title} at ${employer}`,
        workMode,
        salaryDisclosed ? `${salary}${payUnit}` : salary,
        job.location,
        experienceLabel,
        job.ai_interview && 'Includes an AI Interview',
        matchReason,
        ...visibleSkills,
        remainingSkills > 0 && `${remainingSkills} more skills`,
        posted,
        status.label,
        action,
      ].filter(Boolean).join('. ')}
      accessibilityHint={canApply ? 'Opens job details to review before applying' : 'Opens job details'}
    >
      <View
        style={[styles.body, compact && styles.compactBody]}
        onLayout={onContentHeightChange ? (event) => measureContent('body', event) : undefined}
      >
        <View style={styles.header}>
          <View style={[
            styles.monogram,
            compact && styles.compactMonogram,
            { backgroundColor: pickFromString(employer, MONOGRAM_BG) },
          ]}>
            {job.employer_logo_url ? (
              <Image source={{ uri: job.employer_logo_url }} style={styles.logo} resizeMode="cover" />
            ) : (
              <Text style={[styles.initials, { color: pickFromString(employer, MONOGRAM_FG) }]}>
                {getInitials(employer)}
              </Text>
            )}
          </View>
          <View style={styles.heading}>
            <Text style={[styles.title, compact && styles.compactTitle]} numberOfLines={2}>
              {job.title}
            </Text>
            <Text style={styles.company} numberOfLines={1}>{employer}</Text>
          </View>
          {workMode && !compact ? (
            <View style={styles.modePill}>
              <Text style={styles.modeText}>{workMode}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.facts}>
          <View style={styles.fact}>
            <Wallet size={16} color={MUTED} weight="fill" />
            <Text style={[styles.factText, salaryDisclosed && styles.salary]}>
              {salary}
              {salaryDisclosed ? <Text style={styles.factText}>{payUnit}</Text> : null}
            </Text>
          </View>
          {locationLabel ? (
            <View style={styles.fact}>
              <MapPin size={16} color={MUTED} weight="fill" />
              <Text style={styles.factText}>{locationLabel}</Text>
            </View>
          ) : null}
          {experienceLabel ? (
            <View style={styles.fact}>
              <Briefcase size={16} color={MUTED} weight="fill" />
              <Text style={styles.factText}>{experienceLabel}</Text>
            </View>
          ) : null}
          {job.ai_interview ? (
            <View style={styles.fact}>
              <ChatCircleText size={16} color={PURPLE} weight="fill" />
              <Text style={[styles.factText, styles.match]}>AI Interview</Text>
            </View>
          ) : null}
        </View>

        {badges ? (
          <View style={styles.fact}>
            <Sparkle size={15} color={PURPLE} weight="fill" />
            <Text style={[styles.factText, styles.match]} numberOfLines={compact ? 1 : undefined}>{badges}</Text>
          </View>
        ) : null}

        {visibleSkills.length > 0 ? (
          <View style={[styles.skills, compact && styles.compactSkills]}>
            {visibleSkills.map((skill) => (
              <View key={skill} style={[styles.skillPill, compact && styles.compactSkillPill]}>
                <Text style={styles.skillText} numberOfLines={1}>{skill}</Text>
              </View>
            ))}
            {remainingSkills > 0 ? (
              <View style={styles.skillPill}>
                <Text style={styles.skillText}>+{remainingSkills}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View
        style={[styles.footer, compact && styles.compactFooter]}
        onLayout={onContentHeightChange ? (event) => measureContent('footer', event) : undefined}
      >
        {compact ? postedLine : null}
        <View style={[styles.footerInfo, compact && styles.compactFooterInfo]}>
          <View style={styles.fact}>
            <StatusIcon size={14} color={statusColor} weight="fill" />
            <Text style={[styles.footerText, styles.statusText, { color: statusColor }]} numberOfLines={compact ? 1 : undefined}>
              {status.label}
            </Text>
          </View>
          {compact ? null : postedLine}
        </View>
        <View style={[styles.action, compact && styles.compactAction, !canApply && styles.detailAction]}>
          <Text style={[styles.actionText, !canApply && styles.detailActionText]}>{actionText}</Text>
          <ArrowRight size={14} color={canApply ? '#FFFFFF' : PURPLE} weight="bold" />
        </View>
      </View>
    </Pressable>
  );
}

/** In the website's words (`external-job-summary.ts`). */
export function externalSalaryLabel(job: ExternalJobSummary) {
  const pay = job.compensation;
  const money = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN');
  const min = pay?.minimum_minor;
  const max = pay?.maximum_minor;
  if (min == null && max == null) return 'Salary not disclosed';
  const salary = min != null && max != null
    ? min === max ? money(min) : money(min) + '–' + money(max)
    : min != null ? 'From ' + money(min) : 'Up to ' + money(max!);
  const period = ({ annual: 'year', monthly: 'month', daily: 'day', hourly: 'hour' } as Record<string, string>)[pay?.period ?? ''];
  return period ? salary + ' / ' + period : salary;
}

export function ExternalJobCard({ job, onPress, style, carouselLayout, onContentHeightChange }: { job: ExternalJobSummary; onPress: () => void; style?: StyleProp<ViewStyle>; carouselLayout?: JobCarouselLayout; onContentHeightChange?: (height: number) => void }) {
  // In a row it is drawn and measured as a BharatPath card is, so they line up.
  const compact = carouselLayout !== undefined;
  const contentHeights = useRef({ body: 0, footer: 0 });
  function measureContent(part: 'body' | 'footer', event: LayoutChangeEvent) {
    contentHeights.current[part] = event.nativeEvent.layout.height;
    const { body, footer } = contentHeights.current;
    if (!body || !footer) return;
    const padding = compact ? COMPACT_PADDING : CARD_PADDING;
    const gap = compact ? COMPACT_GAP : CARD_GAP;
    onContentHeightChange?.(Math.ceil(body + footer + gap + 2 * (padding + CARD_BORDER)));
  }
  const date = job.posted_at ? formatPostedAgo(job.posted_at) : job.posted_label;
  const closing = formatClosing(job.valid_through);
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.card, compact && styles.compactCard, carouselLayout && { width: carouselLayout.width }, style, pressed && styles.pressed]}>
      <View style={[styles.body, compact && styles.compactBody]} onLayout={onContentHeightChange ? (event) => measureContent('body', event) : undefined}>
        <View style={styles.header}>
          <View style={[styles.monogram, compact && styles.compactMonogram, { backgroundColor: pickFromString(job.company, MONOGRAM_BG) }]}>
            <Text style={[styles.initials, { color: pickFromString(job.company, MONOGRAM_FG) }]}>
              {getInitials(job.company)}
            </Text>
          </View>
          <View style={styles.heading}>
            <Text style={[styles.title, compact && styles.compactTitle]} numberOfLines={2}>{job.title}</Text>
            <Text style={styles.company} numberOfLines={1}>{job.company}</Text>
          </View>
        </View>
        {job.match_band && <Text style={[styles.factText,styles.match]} numberOfLines={compact ? 1 : undefined}>{[job.match_band+' match',matchReasonText(job.fit_reasons)].filter(Boolean).join(' / ')}</Text>}
        <View style={styles.facts}>
          <View style={styles.fact}>
            <Wallet size={16} color={MUTED} weight="fill" />
            <Text style={styles.factText}>{externalSalaryLabel(job)}</Text>
          </View>
          {job.locations.length > 0 && <View style={styles.fact}>
            <MapPin size={16} color={MUTED} weight="fill" />
            <Text style={styles.factText} numberOfLines={compact ? 1 : undefined}>{job.locations.join(' · ')}</Text>
          </View>}
        </View>
      </View>
      <View style={styles.footer} onLayout={onContentHeightChange ? (event) => measureContent('footer', event) : undefined}>
        <View style={styles.footerInfo}>
          <View style={styles.fact}><Briefcase size={14} color={MUTED} />
            <Text style={styles.footerText}>Company site</Text>
          </View>
          {date && <View style={styles.fact}><Clock size={13} color={MUTED} />
            <Text style={styles.footerText}>
              {date}
              {closing ? <Text style={closing.soon ? styles.closingSoon : undefined}>{' · ' + closing.label}</Text> : null}
            </Text>
          </View>}
        </View>
        <View style={[styles.action, styles.detailAction]}>
          <Text style={[styles.actionText, styles.detailActionText]}>View details</Text>
          <ArrowRight size={14} color={PURPLE} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: CARD_BORDER,
    borderColor: '#E2DCF6',
    borderRadius: 22,
    padding: CARD_PADDING,
    gap: CARD_GAP,
  },
  compactCard: { padding: COMPACT_PADDING, gap: COMPACT_GAP },
  body: { gap: CARD_GAP },
  compactBody: { gap: COMPACT_GAP },
  pressed: { borderColor: '#B8A9EE', backgroundColor: '#FBF9FF' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  monogram: {
    width: 46,
    height: 46,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  compactMonogram: { width: 37, height: 37, borderRadius: 11 },
  logo: { width: '100%', height: '100%' },
  initials: { fontFamily: 'GeneralSans-Bold', fontSize: 15, lineHeight: 18 },
  heading: { flex: 1, minWidth: 0, gap: 2 },
  title: {
    ...Typography.cardTitle,
    lineHeight: 22,
    color: Colors.navy,
  },
  compactTitle: { fontSize: 15, lineHeight: 20 },
  company: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 17, color: MUTED },
  modePill: {
    flexShrink: 1,
    maxWidth: '30%',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: '#F0EBFF',
    borderWidth: 1,
    borderColor: '#E9E1FC',
  },
  modeText: { fontFamily: 'GeneralSans-Semibold', fontSize: 11, lineHeight: 15, color: PURPLE },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 5 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' },
  factText: { flexShrink: 1, fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: MUTED },
  salary: { fontFamily: 'GeneralSans-Semibold', color: Colors.navy },
  match: { color: '#4A3E8F' },
  skills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  skillPill: {
    maxWidth: '100%',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#F0ECFC',
    borderWidth: 1,
    borderColor: '#EAE4FA',
  },
  skillText: { fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 16, color: '#3E3269' },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginTop: 'auto',
  },
  footerInfo: { flexGrow: 1, flexShrink: 1, gap: 4 },
  compactSkills: { flexWrap: 'nowrap' },
  compactSkillPill: { flexShrink: 1, paddingVertical: 2 },
  compactFooter: { rowGap: 6 },
  compactFooterInfo: { flexBasis: 0 },
  fullRow: { width: '100%' },
  footerText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 16, color: MUTED },
  // Fills its row: Android can measure a label narrower than it draws it, and a
  // label that only hugs its words then loses the last one.
  statusText: { flexGrow: 1 },
  closingSoon: { fontFamily: 'GeneralSans-Semibold', color: '#9A4B12' },
  action: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 36,
    maxWidth: '100%',
    borderRadius: 999,
    backgroundColor: PURPLE,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  compactAction: { minHeight: 32, paddingVertical: 5 },
  detailAction: { backgroundColor: '#F0EBFF' },
  actionText: { flexShrink: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 16, color: '#FFFFFF' },
  detailActionText: { color: PURPLE },
});
