import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Flag } from 'phosphor-react-native';
import { ApiError } from '@/services/api/client';
import { reportMessage } from '@/services/api/support';
import { messageReport, reportReasons, type ReportSource } from '@/services/api/messageReport';

export function ReportMessage({
  source,
  onCancel,
}: {
  source: ReportSource;
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const ai = source.type === 'ai';
  const job = source.type === 'job';
  const label = ai ? 'Report AI reply' : job ? 'Report employer or job' : 'Report message';
  const [open, setOpen] = useState(false);
  const [reason, choose] = useState('');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const notice = job
    ? 'Admins will receive the employer name, job ID, job or invitation details and your feedback.'
    : ai
      ? 'This report shares the selected AI reply and your feedback with admins. Long replies are shortened.'
      : 'Admins will receive the message text, employer name, application and message IDs, and your feedback. Long messages are shortened.';
  const confirmation = 'Report sent. Check Support → Your disputes for the reply.';
  const ready = !!reason && (reason !== 'Other' || !!note.trim());
  function cancel() {
    onCancel?.();
    setOpen(false);
    choose('');
    setNote('');
    setError('');
  }
  async function send() {
    if (busy || !ready) return;
    setBusy(true);
    setError('');
    try {
      const description = messageReport(source, reason, note);
      await reportMessage(description);
      setSent(true);
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 429
          ? 'Report limit reached. Please try again later.'
          : 'Could not send the report. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <Text accessibilityLiveRegion="polite" style={styles.note}>
        {confirmation}
      </Text>
    );
  return (
    <View>
      {!onCancel && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open, disabled: busy }}
          style={styles.toggle}
          disabled={busy}
          onPress={() => (open ? cancel() : setOpen(true))}
        >
          <Flag size={15} color="#52617A" />
          <Text style={styles.note}>{label}</Text>
        </Pressable>
      )}
      {(onCancel || open) && (
        <View style={onCancel ? styles.sheetPanel : styles.panel}>
          <Text style={styles.heading}>What’s wrong?</Text>
          {reportReasons.map((option) => (
            <Pressable
              key={option}
              disabled={busy}
              accessibilityRole="radio"
              accessibilityState={{ checked: reason === option }}
              onPress={() => choose(option)}
              style={[styles.option, reason === option && styles.active]}
            >
              <Text style={reason === option ? styles.selected : styles.note}>{option}</Text>
            </Pressable>
          ))}
          <Text style={styles.heading}>
            Details {reason === 'Other' ? '(required)' : '(optional)'}
          </Text>
          <TextInput
            accessibilityLabel="Report details"
            value={note}
            editable={!busy}
            onChangeText={setNote}
            multiline
            maxLength={300}
            style={styles.input}
          />
          <Text style={styles.note}>{notice}</Text>
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={cancel}
              style={styles.cancel}
            >
              <Text style={styles.heading}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!ready || busy}
              onPress={send}
              style={[styles.send, (!ready || busy) && styles.disabled]}
            >
              <Text style={styles.white}>{busy ? 'Sending…' : 'Send report'}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
  },
  note: { color: '#52617A', fontSize: 13, lineHeight: 19 },
  heading: { color: '#0A1931', fontSize: 14, fontWeight: '600' },
  sheetPanel: { gap: 10 },
  panel: {
    gap: 8,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#E4DFEC',
    borderRadius: 16,
    padding: 12,
  },
  option: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: '#F5F6FA',
  },
  active: { backgroundColor: '#EDE7FC' },
  selected: { color: '#503A9B', fontSize: 13, fontWeight: '700' },
  input: {
    minHeight: 65,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: '#DADDE7',
    borderRadius: 10,
    padding: 10,
    color: '#0A1931',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  cancel: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  send: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 22,
    paddingHorizontal: 16,
    backgroundColor: '#5F4DB2',
  },
  white: { color: 'white', fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  error: { color: '#992C24', fontSize: 13 },
});
