import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Prohibit } from 'phosphor-react-native';
import { AppAlert } from '@/components/feedback/AppAlert';
import { changeEmployerBlock, employerBlocks, type EmployerBlock } from '@/services/api/support';
import { ReportMessage } from './ReportMessage';

export function EmployerSafety({
  jobId,
  name,
  content,
  onChange,
}: {
  jobId: string;
  name: string;
  content?: string;
  onChange?: (blocked: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [notice, notify] = useState('');

  async function update(existing?: EmployerBlock) {
    setBusy(true);
    try {
      await changeEmployerBlock(existing?.job_id ?? jobId, !existing);
      setBlocked(!existing);
      notify(
        existing ? 'Employer unblocked.' : 'Employer blocked. Manage blocked employers in Support.',
      );
      onChange?.(!existing);
    } catch {
      notify('Could not update this employer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmBlock() {
    setBusy(true);
    notify('');
    try {
      const [existing] = await employerBlocks(jobId);
      setBlocked(!!existing);
      const action = existing ? 'Unblock' : 'Block';
      AppAlert.alert(
        action + ' ' + name + '?',
        existing
          ? 'Messages and invitations from this company will be visible again.'
          : 'This hides messages, invitations and job recommendations from the entire company. Your existing applications stay on your board.',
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
      notify('Could not check this employer. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <ReportMessage source={{ type: 'job', jobId, employer: name, body: content || name }} />
        <Pressable
          accessibilityRole="button"
          style={styles.action}
          disabled={busy}
          onPress={confirmBlock}
        >
          <Prohibit size={15} color="#992C24" />
          <Text style={styles.label}>
            {busy ? 'Checking…' : blocked ? 'Unblock employer' : 'Block employer'}
          </Text>
        </Pressable>
      </View>
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.note}>
          {notice}
        </Text>
      ) : null}
    </View>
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
