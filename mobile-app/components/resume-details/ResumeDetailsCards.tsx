/**
 * The parts of the resume page around the resume itself, as the website has
 * them: status, actions, a waiting draft, an older resume being viewed, the
 * current version, history and privacy.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ArrowUpRight,
  ArrowsClockwise,
  CaretRight,
  CheckCircle,
  ClockCounterClockwise,
  FileText,
  PencilLine,
  UploadSimple,
  WarningCircle,
} from 'phosphor-react-native';
import { Colors } from '@/theme/tokens';
import type { ResumeFileSummary } from '@/services/api/resume';
import { formatWhen } from '@/services/profile/resumeStatus';

const HISTORY_PREVIEW = 3;

export function ResumeStatusBadge({ confirmed }: { confirmed: boolean }) {
  return (
    <View style={styles.badge}>
      {confirmed ? <CheckCircle size={14} color="#1F6B45" weight="fill" /> : <WarningCircle size={14} color="#85650F" weight="fill" />}
      <Text style={[styles.badgeText, { color: confirmed ? '#1F6B45' : '#85650F' }]}>
        {confirmed ? 'Profile ready' : 'Needs confirmation'}
      </Text>
    </View>
  );
}

export function ResumeActions({ editLabel, onUpload, onEdit, onOpen, opening }: {
  onUpload: () => void;
  editLabel?: string;
  onEdit: () => void;
  onOpen: () => void;
  opening: boolean;
}) {
  const actions = [
    { label: 'Upload new', Icon: UploadSimple, onPress: onUpload, busy: false },
    { label: editLabel ?? 'Edit resume', Icon: PencilLine, onPress: onEdit, busy: false },
    { label: opening ? 'Opening...' : 'Open resume', Icon: ArrowUpRight, onPress: onOpen, busy: opening },
  ];
  return (
    <View style={styles.actions} accessibilityLabel="Resume actions">
      {actions.map(({ label, Icon, onPress, busy }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={onPress}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          {busy ? <ActivityIndicator size="small" color="#5F4DB2" /> : <Icon size={16} color="#5F4DB2" weight="bold" />}
          <Text style={styles.actionText}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The resume page's own rows: score updates left, a waiting draft, past versions. */
export function ResumeShortcuts({ scoreUpdates, onReviewDraft, onHistory }: {
  scoreUpdates?: { title: string; detail: string } | null;
  /** Only when a saved draft is not on the profile yet. */
  onReviewDraft?: () => void;
  onHistory: () => void;
}) {
  const links = [
    ...(onReviewDraft ? [{ title: 'Review draft', detail: 'Draft changes waiting', Icon: PencilLine, onPress: onReviewDraft }] : []),
    { title: 'Version history', detail: '', Icon: ClockCounterClockwise, onPress: onHistory },
  ];
  return (
    <View style={styles.shortcuts}>
      {scoreUpdates ? (
        <View style={styles.shortcut}>
          <ArrowsClockwise size={18} color="#5F4DB2" weight="bold" />
          <View style={styles.grow}>
            <Text style={styles.shortcutTitle}>{scoreUpdates.title}</Text>
            {scoreUpdates.detail ? <Text style={styles.shortcutDetail}>{scoreUpdates.detail}</Text> : null}
          </View>
        </View>
      ) : null}
      {links.map(({ title, detail, Icon, onPress }, index) => (
        <Pressable
          key={title}
          accessibilityRole="button"
          onPress={onPress}
          style={({ pressed }) => [styles.shortcut, (index > 0 || scoreUpdates) && styles.shortcutDivider, pressed && styles.pressed]}
        >
          <Icon size={18} color="#5F4DB2" weight="bold" />
          <View style={styles.grow}>
            <Text style={styles.shortcutTitle}>{title}</Text>
            {detail ? <Text style={styles.shortcutDetail}>{detail}</Text> : null}
          </View>
          <CaretRight size={14} color="#5F6B80" weight="bold" />
        </Pressable>
      ))}
    </View>
  );
}

export function ViewingNotice({ name, createdAt }: { name: string; createdAt?: string }) {
  return (
    <View style={styles.viewing}>
      <ClockCounterClockwise size={17} color="#5F4DB2" weight="bold" />
      <View style={styles.grow}>
        <Text style={styles.viewingTitle}>Viewing: {name}</Text>
        <Text style={styles.viewingText}>
          {createdAt ? `Version from ${formatWhen(createdAt)}. ` : ''}Save this resume to use it for your profile. Its Bharatpath Score updates only when you are eligible.
        </Text>
      </View>
    </View>
  );
}

export function CurrentVersionCard({ confirmed, createdAt, scoreText }: {
  confirmed: boolean;
  createdAt: string;
  /** When the score can next be refreshed. Only shown for a confirmed resume. */
  scoreText?: string;
}) {
  return (
    <View style={[styles.card, styles.cardTinted]}>
      <View style={styles.cardHeading}>
        <ClockCounterClockwise size={16} color="#3A4761" weight="bold" />
        <Text style={styles.eyebrow}>Current version</Text>
      </View>
      <Text style={styles.cardTitle}>{confirmed ? 'Confirmed' : 'Needs confirmation'}</Text>
      <Text style={styles.cardText}>Updated {formatWhen(createdAt)}</Text>
      {confirmed ? (
        <>
          <View style={styles.badge}>
            <CheckCircle size={15} color="#1F6B45" weight="fill" />
            <Text style={[styles.badgeText, { color: '#1F6B45' }]}>Ready for your profile</Text>
          </View>
          {scoreText ? <Text style={styles.cardText}>{scoreText}</Text> : null}
        </>
      ) : null}
    </View>
  );
}

export function ResumeHistoryCard({ files, selectedVersionId, currentVersionId, openingId, onView }: {
  files: ResumeFileSummary[];
  selectedVersionId?: string;
  currentVersionId?: string;
  openingId?: string | null;
  onView: (versionId: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  if (!files.length) return null;
  const rows = showAll ? files : files.slice(0, HISTORY_PREVIEW);
  return (
    <View style={styles.card}>
      <View style={styles.cardHeading}>
        <ClockCounterClockwise size={16} color="#3A4761" weight="bold" />
        <Text style={styles.eyebrow}>Resume history</Text>
      </View>
      {rows.map((file) => {
        const viewing = file.latest_version_id === selectedVersionId || (file.current && selectedVersionId === currentVersionId);
        const versionId = file.latest_version_id;
        return (
          <View key={file.resume_file_id} style={[styles.row, viewing && styles.rowViewing]}>
            <FileText size={17} color="#5F4DB2" />
            <View style={styles.grow}>
              <Text style={styles.rowName} numberOfLines={1}>{file.name}</Text>
              {file.uploaded_at ? <Text style={styles.rowDate}>{formatWhen(file.uploaded_at)}</Text> : null}
            </View>
            {file.current ? <Text style={[styles.pill, styles.pillCurrent]}>Current</Text> : null}
            {viewing ? (
              <Text style={[styles.pill, styles.pillViewing]}>Viewing</Text>
            ) : versionId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View ${file.name}`}
                disabled={Boolean(openingId)}
                onPress={() => onView(versionId)}
                style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
              >
                {openingId === versionId ? <ActivityIndicator size="small" color="#5F4DB2" /> : <Text style={styles.smallButtonText}>View</Text>}
              </Pressable>
            ) : null}
          </View>
        );
      })}
      {files.length > HISTORY_PREVIEW ? (
        <Pressable accessibilityRole="button" onPress={() => setShowAll((value) => !value)} style={({ pressed }) => [styles.smallButton, styles.wide, pressed && styles.pressed]}>
          <Text style={styles.smallButtonText}>{showAll ? 'Show less' : `Show all (${files.length})`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeText: { fontFamily: 'GeneralSans-Medium', fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: {
    flexGrow: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#CFC4EE',
    backgroundColor: '#FFFFFF',
  },
  actionText: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, color: '#5F4DB2' },
  shortcuts: { overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: '#E7E0D4', backgroundColor: '#FFFFFF' },
  shortcut: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  shortcutDivider: { borderTopWidth: 1, borderTopColor: '#EFE9DC' },
  shortcutTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: Colors.navy },
  shortcutDetail: { marginTop: 2, fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#5F6B80' },
  smallButton: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#CFC4EE',
    backgroundColor: '#FFFFFF',
  },
  smallButtonText: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, color: '#5F4DB2' },
  wide: { alignSelf: 'stretch' },
  viewing: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D9D0F5',
    backgroundColor: '#F8F5FF',
  },
  viewingTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, color: Colors.navy },
  viewingText: { marginTop: 3, fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 18, color: '#3A4761' },
  card: { gap: 8, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: '#E7E0D4', backgroundColor: '#FFFFFF' },
  cardTinted: { backgroundColor: '#F7F4EC' },
  cardHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: '#3A4761' },
  cardTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: Colors.navy },
  cardText: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 18, color: '#5F6B80' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: '#F7F4EC',
  },
  rowViewing: { borderColor: '#8D79D8', backgroundColor: '#F1EAF7' },
  rowName: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, color: Colors.navy },
  rowDate: { fontFamily: 'GeneralSans-Regular', fontSize: 11, color: '#5F6B80' },
  pill: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, fontFamily: 'GeneralSans-Semibold', fontSize: 10 },
  pillCurrent: { backgroundColor: '#E8F4EA', color: '#1F6B45' },
  pillViewing: { backgroundColor: '#E8E1FA', color: '#5F4DB2' },
});
