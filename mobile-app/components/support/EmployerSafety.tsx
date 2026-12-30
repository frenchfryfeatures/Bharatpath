import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { BottomSheet } from '@/components/layout/BottomSheet';
import { Flag, Prohibit, X } from 'phosphor-react-native';
import { AppAlert } from '@/components/feedback/AppAlert';
import { AppToast } from '@/components/feedback/AppToast';
import { changeEmployerBlock, employerBlocks, type EmployerBlock } from '@/services/api/support';
import { ReportMessage } from './ReportMessage';

export function EmployerSafety({
  jobId,
  name,
  content,
  onChange,
  flagOnly = false,
}: {
  flagOnly?: boolean;
  jobId: string;
  name: string;
  content?: string;
  onChange?: (blocked: boolean) => void;
}) {
  const [open, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // Asked once the sheet has gone: an iPhone shows no popup over another one.
  const askAfter = useRef(false);

  async function update(existing?: EmployerBlock) {
    setBusy(true);
    try {
      await changeEmployerBlock(existing?.job_id ?? jobId, !existing);
      setBlocked(!existing);
      // Over the next screen too: what they were looking at may be hidden now.
      AppToast.success(existing ? 'Employer unblocked.' : 'Employer blocked. Unblock it any time in Support.');
      onChange?.(!existing);
    } catch {
      AppToast.error('Could not update this employer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmBlock() {
    setBusy(true);
    try {
      const [existing] = await employerBlocks(jobId);
      setBlocked(!!existing);
      const action = existing ? 'Unblock' : 'Block';
      AppAlert.alert(
        action + ' ' + name + '?',
        existing
          ? 'Messages, invitations, jobs and your applications with this company will be visible again.'
          : 'This hides messages, invitations, jobs and your applications from the entire company, until you unblock it in Support.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: action,
            style: existing ? 'default' : 'destructive',
            onPress: () => void update(existing),
          },
        ],
      );
    } catch {
      AppToast.error('Could not check this employer. Try again.');
    } finally {
      setBusy(false);
    }
  }
  function askOnceClosed() {
    askAfter.current = true;
    show(false);
  }
  function closed() {
    if (!askAfter.current) return;
    askAfter.current = false;
    void confirmBlock();
  }
  const controls = (
    <View style={styles.container}>
      <View style={styles.row}>
        {!flagOnly && (
          <ReportMessage source={{ type: 'job', jobId, employer: name, body: content || name }} />
        )}
        <Pressable
          accessibilityRole="button"
          style={styles.action}
          disabled={busy}
          onPress={flagOnly ? askOnceClosed : () => void confirmBlock()}
        >
          <Prohibit size={15} color="#992C24" />
          <Text style={styles.label}>
            {busy ? 'Checking…' : blocked ? 'Unblock employer' : 'Block employer'}
          </Text>
        </Pressable>
      </View>
    </View>
  );

  if (!flagOnly) return controls;

  const close = () => show(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Report employer or job"
        accessibilityHint="Opens reporting and blocking options"
        style={({ pressed }) => [styles.flag, pressed && { opacity: 0.75 }]}
        onPress={() => show(true)}
      >
        <Flag size={21} weight="bold" color="#0A1931" />
      </Pressable>
      <BottomSheet visible={open} onClose={close} onClosed={closed} typing>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={styles.title}>
              Report employer or job
            </Text>
            <Text style={styles.note} numberOfLines={2}>
              {name}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close report"
            onPress={close}
            style={styles.close}
          >
            <X size={19} color="#0A1931" />
          </Pressable>
        </View>
        <ScrollView
          style={{ flexShrink: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.sheetContent}
        >
          <ReportMessage
            source={{ type: 'job', jobId, employer: name, body: content || name }}
            onCancel={close}
          />
          <View style={styles.blockRow}>{controls}</View>
        </ScrollView>
      </BottomSheet>
    </>
  );
}

export function BlockedEmployers() {
  const [list, show] = useState<EmployerBlock[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState('');
  async function toggle() {
    warn('');
    if (list) return show(null);
    setBusy(true);
    try {
      show(await employerBlocks());
    } catch {
      warn('Could not load blocked employers. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function unblock(jobId: string) {
    setBusy(true);
    warn('');
    try {
      await changeEmployerBlock(jobId, false);
      show((current) => current?.filter((item) => item.job_id !== jobId) ?? null);
    } catch {
      warn('Could not unblock this employer. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !!list }}
        style={styles.action}
        onPress={toggle}
        disabled={busy}
      >
        <Text style={styles.heading}>Blocked employers {list ? '−' : '+'}</Text>
      </Pressable>
      {error ? (
        <Text accessibilityRole="alert" style={styles.label}>
          {error}
        </Text>
      ) : null}
      {list?.length === 0 && <Text style={styles.note}>You haven’t blocked any employers.</Text>}
      {list?.map((item) => (
        <View key={item.job_id} style={styles.row}>
          <Text style={styles.note}>{item.name}</Text>
          <Pressable
            style={styles.action}
            disabled={busy}
            onPress={() => void unblock(item.job_id)}
            accessibilityRole="button"
            accessibilityLabel={'Unblock ' + item.name}
          >
            <Text style={styles.heading}>Unblock</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flag: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
    shadowColor: '#5F4DB2',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { fontWeight: '700', fontSize: 18, color: '#0A1931', marginBottom: 4 },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#F4F1FA',
  },
  sheetContent: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 20, gap: 18 },
  blockRow: { borderTopWidth: 1, borderTopColor: '#E6E1F0', paddingTop: 6 },
  container: { alignSelf: 'stretch' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  label: { fontSize: 13, color: '#992C24', fontWeight: '600' },
  heading: { fontSize: 14, color: '#5F4DB2', fontWeight: '600' },
  note: { fontSize: 13, color: '#52617A', flexShrink: 1 },
});
