/**
 * BharatPath - SupportScreen (2026-11-26, tickets 2026-11-27)
 *
 * The candidate's tickets with the BharatPath team. A person answers every
 * message from the admin console; replies arrive here, with an in-app
 * notification and an email that says there is one.
 *
 * Three views on one screen:
 * - **Tickets**: the history of every ticket, Active or Closed, each with its
 *   number (`BP-000042`) to quote, status, topic and a new-reply dot. Any
 *   disputes are above them, each with our reply.
 * - **New ticket**: topic, subject, message.
 * - **Conversation**: a chat with support, the ticket's history (opened,
 *   closed, reopened) in line with the messages. It refreshes itself while
 *   open, so a reply appears without leaving the screen, and the candidate
 *   can mark it solved. Writing again reopens a closed ticket.
 *
 * `initialTopic` opens a new ticket on that topic (the "Contact support"
 * button on a held apply passes PROFILE_REVIEW); `initialThreadId` opens one.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from 'expo-router';
import {
  ArrowLeft,
  CaretRight,
  CheckCircle,
  Lifebuoy,
  PaperPlaneRight,
  Plus,
} from 'phosphor-react-native';

import { Colors, Spacing } from '@/theme/tokens';
import { BlockedEmployers } from '@/components/support/EmployerSafety';
import { AppAlert } from '@/components/feedback/AppAlert';
import { AppToast } from '@/components/feedback/AppToast';
import { ApiError } from '@/services/api/client';
import {
  DISPUTE_KIND_LABEL,
  SUPPORT_MAX_BODY,
  SUPPORT_MAX_SUBJECT,
  SUPPORT_TOPIC_LABEL,
  SUPPORT_TOPIC_SUBJECT,
  closeSupportThread,
  getSupportThread,
  listDisputes,
  listSupportThreads,
  postSupportMessage,
  startSupportThread,
  type Dispute,
  type SupportHistoryItem,
  type SupportMessage,
  type SupportThread,
  type SupportThreadState,
  type SupportThreadSummary,
  type SupportTopic,
} from '@/services/api/support';

/** While a conversation is open, how often it asks for new replies. */
const CONVERSATION_REFRESH_MS = 10_000;
/** While the ticket list is open. */
const LIST_REFRESH_MS = 30_000;

const STATE_LABEL: Record<SupportThreadState, string> = {
  OPEN: 'Waiting for support',
  ANSWERED: 'Support replied',
  CLOSED: 'Closed',
};

const STATE_COLORS: Record<SupportThreadState, { bg: string; fg: string }> = {
  OPEN: { bg: '#FFF4E5', fg: '#9A5B00' },
  ANSWERED: { bg: '#E6F1EA', fg: '#1F6B45' },
  CLOSED: { bg: '#F1F1F4', fg: '#5F6B80' },
};

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'rate_limited') return 'You have sent a lot of messages. Please wait a little and try again.';
    if (error.code === 'support_thread_not_found') return 'That ticket could not be found.';
    if (error.code === 'support_thread_already_closed') return 'This ticket is already closed.';
    // The route itself is missing: the server is older than this app.
    if (error.code === 'http_404') return 'Support is not available on this server yet. Please try again later.';
    if (error.status === 0) return 'No connection. Check your internet and try again.';
  }
  return fallback;
}

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Runs `tick` every `ms` while the screen is focused and the app is in the
 * foreground, so a phone in a pocket is not polling.
 */
function useLiveRefresh(tick: () => void, ms: number) {
  const tickRef = useRef(tick);
  tickRef.current = tick;
  useFocusEffect(
    useCallback(() => {
      let active = AppState.currentState === 'active';
      const timer = setInterval(() => {
        if (active) tickRef.current();
      }, ms);
      const sub = AppState.addEventListener('change', (state) => {
        const wasActive = active;
        active = state === 'active';
        if (active && !wasActive) tickRef.current();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [ms]),
  );
}

type View_ = { kind: 'list' } | { kind: 'new'; topic: SupportTopic } | { kind: 'thread'; id: string };

export interface SupportScreenProps {
  onBack: () => void;
  initialTopic?: SupportTopic;
  initialThreadId?: string;
}

export function SupportScreen({ onBack, initialTopic, initialThreadId }: SupportScreenProps) {
  const [view, setView] = useState<View_>(
    initialThreadId
      ? { kind: 'thread', id: initialThreadId }
      : initialTopic
        ? { kind: 'new', topic: initialTopic }
        : { kind: 'list' },
  );

  // BP-15: Android's back button walks back through this screen's own views
  // (thread/new ticket -> list -> out) instead of leaving the screen, and a
  // typed message is never thrown away without asking.
  const draftRef = useRef(false);
  const setDirty = useCallback((dirty: boolean) => { draftRef.current = dirty; }, []);
  const back = useCallback(() => {
    const leave = () => {
      draftRef.current = false;
      if (view.kind === 'list') onBack();
      else setView({ kind: 'list' });
    };
    if (view.kind !== 'list' && draftRef.current) {
      AppAlert.alert('Discard your message?', 'What you typed has not been sent.', [
        { text: 'Keep writing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: leave },
      ]);
      return;
    }
    leave();
  }, [onBack, view.kind]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [back]);

  // SystemNavigationFrame already reserves the bottom system area.
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Back" style={styles.backBtn} hitSlop={8}>
          <ArrowLeft size={20} color={Colors.navy} weight="bold" />
        </Pressable>
        <Text style={styles.headerTitle}>
          {view.kind === 'new' ? 'New ticket' : view.kind === 'thread' ? 'Ticket' : 'Help & support'}
        </Text>
        <View style={styles.backBtn} />
      </View>
      {view.kind === 'list' ? (
        <TicketList
          onOpen={(id) => setView({ kind: 'thread', id })}
          onNew={() => setView({ kind: 'new', topic: 'OTHER' })}
        />
      ) : view.kind === 'new' ? (
        <NewTicket
          onDirtyChange={setDirty}
          initialTopic={view.topic}
          onCancel={back}
          onStarted={(id) => setView({ kind: 'thread', id })}
        />
      ) : (
        <Conversation id={view.id} onDirtyChange={setDirty} />
      )}
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Ticket history
// ---------------------------------------------------------------------------
type Filter = 'ACTIVE' | 'CLOSED' | 'ALL';
const FILTERS: [Filter, string][] = [
  ['ACTIVE', 'Active'],
  ['CLOSED', 'Closed'],
  ['ALL', 'All'],
];

function TicketList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [items, setItems] = useState<SupportThreadSummary[] | null>(null);
  const [error, setError] = useState('');
  // Null until they are read. After that a failed refresh leaves them on screen.
  const [disputes, setDisputes] = useState<Dispute[] | null>(null);
  const [disputesFailed, setDisputesFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('ACTIVE');

  const loadTickets = useCallback(async () => {
    try {
      const data = await listSupportThreads();
      setItems(data.items);
      setError('');
    } catch (failure) {
      setError(errorText(failure, 'We could not load your tickets.'));
    }
  }, []);
  const loadDisputes = useCallback(async () => {
    try {
      setDisputes(await listDisputes());
    } catch {
      setDisputesFailed(true);
    }
  }, []);
  const load = useCallback(() => Promise.all([loadTickets(), loadDisputes()]), [loadTickets, loadDisputes]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load(), LIST_REFRESH_MS);

  const counts = useMemo(() => {
    const all = items ?? [];
    const closed = all.filter((t) => t.state === 'CLOSED').length;
    return { ACTIVE: all.length - closed, CLOSED: closed, ALL: all.length };
  }, [items]);

  const shown = useMemo(
    () =>
      (items ?? []).filter((t) =>
        filter === 'ALL' ? true : filter === 'CLOSED' ? t.state === 'CLOSED' : t.state !== 'CLOSED',
      ),
    [items, filter],
  );

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <View style={styles.intro}>
        <Lifebuoy size={26} color={Colors.purple} weight="duotone" />
        <Text style={styles.introText}>
          Raise a ticket with the BharatPath team. A person reads every message and replies here, and we email you
          when we do. Quote your ticket number if you contact us another way.
        </Text>
      </View>
      <Pressable onPress={onNew} accessibilityRole="button" style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
        <Plus size={16} color="#FFFFFF" weight="bold" />
        <Text style={styles.primaryBtnText}>New ticket</Text>
      </Pressable>

      <BlockedEmployers />
      {disputes?.length ? <Text style={styles.threadTitle}>Your disputes</Text> : null}
      {!disputes && disputesFailed ? (
        <Pressable onPress={() => void load()} style={styles.errorBox} accessibilityRole="button">
          <Text style={styles.errorText}>
            We could not load your disputes. <Text style={styles.bold}>Try again</Text>
          </Text>
        </Pressable>
      ) : null}
      {disputes?.map((dispute) => (
        <DisputeCard key={dispute.id} dispute={dispute} />
      ))}

      {items && items.length > 0 ? (
        <View style={styles.filters} accessibilityRole="tablist">
          {FILTERS.map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => setFilter(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === key }}
              style={[styles.filter, filter === key && styles.filterActive]}
            >
              <Text style={[styles.filterText, filter === key && styles.filterTextActive]}>
                {label} ({counts[key]})
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {items === null && !error ? <ActivityIndicator style={{ marginTop: 32 }} color={Colors.purple} /> : null}
      {error ? (
        <Pressable onPress={() => void load()} style={styles.errorBox} accessibilityRole="button">
          <Text style={styles.errorText}>{error} Tap to try again.</Text>
        </Pressable>
      ) : null}
      {items && items.length === 0 ? (
        <Text style={styles.empty}>No tickets yet. Questions about your profile, a job or a payment? Write to us.</Text>
      ) : null}
      {items && items.length > 0 && shown.length === 0 ? (
        <Text style={styles.empty}>{filter === 'CLOSED' ? 'No closed tickets.' : 'Nothing open right now.'}</Text>
      ) : null}
      {shown.map((thread) => (
        <Pressable
          key={thread.id}
          onPress={() => onOpen(thread.id)}
          accessibilityRole="button"
          accessibilityLabel={`Ticket ${thread.reference}, ${thread.subject}, ${STATE_LABEL[thread.state]}${thread.unread ? ', new reply' : ''}`}
          style={({ pressed }) => [styles.threadRow, pressed && styles.pressed]}
        >
          <View style={{ flex: 1, gap: 6 }}>
            <View style={styles.rowTop}>
              <Text style={styles.reference}>{thread.reference}</Text>
              <Text style={styles.meta}>· {SUPPORT_TOPIC_LABEL[thread.topic]}</Text>
            </View>
            <View style={styles.rowTop}>
              {thread.unread ? <View style={styles.unreadDot} /> : null}
              <Text style={[styles.threadSubject, thread.unread && styles.bold]} numberOfLines={1}>
                {thread.subject}
              </Text>
            </View>
            <View style={styles.rowTop}>
              <StateChip state={thread.state} />
              <Text style={styles.meta}>Updated {when(thread.last_message_at)}</Text>
            </View>
          </View>
          <CaretRight size={16} color="#5F6B80" weight="bold" />
        </Pressable>
      ))}
    </ScrollView>
  );
}

function DisputeCard({ dispute }: { dispute: Dispute }) {
  const report = dispute.kind === 'OTHER'
    ? dispute.description.match(/^(Employer message|Employer or job|AI reply) report\n/)?.[0]
    : undefined;
  return (
    <View style={[styles.threadRow, styles.dispute]}>
      <Text style={styles.label}>{report?.trim() ?? DISPUTE_KIND_LABEL[dispute.kind]}</Text>
      <Text style={styles.meta}>{day(dispute.created_at)}</Text>
      <Text style={styles.bubbleText}>
        {/* The server's own text for one of these is written for our staff. */}
        {dispute.source === 'HIRE_DISPUTE' ? 'You told us this hire did not happen.' : dispute.description.slice(report?.length)}
      </Text>
      {dispute.resolved_at ? (
        <View style={[styles.bubble, styles.theirs]}>
          <Text style={styles.bubbleAuthor}>Our reply</Text>
          <Text style={styles.bubbleText} selectable>{dispute.resolution}</Text>
          <Text style={styles.bubbleTime}>{day(dispute.resolved_at)}</Text>
        </View>
      ) : (
        <Text style={styles.meta}>We are looking into it. We will tell you when we have an answer.</Text>
      )}
    </View>
  );
}

function StateChip({ state }: { state: SupportThreadState }) {
  return (
    <View style={[styles.chip, { backgroundColor: STATE_COLORS[state].bg }]}>
      <Text style={[styles.chipText, { color: STATE_COLORS[state].fg }]}>{STATE_LABEL[state]}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// New ticket
// ---------------------------------------------------------------------------
function NewTicket({
  initialTopic,
  onCancel,
  onStarted,
  onDirtyChange,
}: {
  onDirtyChange: (dirty: boolean) => void;
  initialTopic: SupportTopic;
  onCancel: () => void;
  onStarted: (id: string) => void;
}) {
  const [topic, setTopic] = useState<SupportTopic>(initialTopic);
  const [subject, setSubject] = useState(SUPPORT_TOPIC_SUBJECT[initialTopic]);
  const [body, setBody] = useState('');
  useEffect(() => {
    onDirtyChange(body.trim().length > 0);
    return () => onDirtyChange(false);
  }, [body, onDirtyChange]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const changeTopic = (next: SupportTopic) => {
    // Keep a subject they typed; replace only one we suggested.
    if (!subject.trim() || subject === SUPPORT_TOPIC_SUBJECT[topic]) setSubject(SUPPORT_TOPIC_SUBJECT[next]);
    setTopic(next);
  };

  const send = async () => {
    setError('');
    if (!subject.trim()) return setError('Add a subject.');
    if (!body.trim()) return setError('Write your message.');
    setSending(true);
    try {
      const thread = await startSupportThread({ topic, subject: subject.trim(), body: body.trim() });
      AppToast.success(`Ticket ${thread.reference} raised. We'll reply here.`);
      onStarted(thread.id);
    } catch (failure) {
      setError(errorText(failure, 'We could not send your message. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>What is it about?</Text>
        <View style={styles.topics}>
          {(Object.keys(SUPPORT_TOPIC_LABEL) as SupportTopic[]).map((key) => (
            <Pressable
              key={key}
              onPress={() => changeTopic(key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: topic === key }}
              style={[styles.topic, topic === key && styles.topicActive]}
            >
              <Text style={[styles.topicText, topic === key && styles.topicTextActive]}>{SUPPORT_TOPIC_LABEL[key]}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.label}>Subject</Text>
        <TextInput
          value={subject}
          onChangeText={setSubject}
          maxLength={SUPPORT_MAX_SUBJECT}
          style={styles.input}
          placeholder="A few words"
          placeholderTextColor="#6B7385"
          accessibilityLabel="Subject"
        />
        <Text style={styles.label}>Message</Text>
        <TextInput
          value={body}
          onChangeText={setBody}
          maxLength={SUPPORT_MAX_BODY}
          multiline
          textAlignVertical="top"
          style={[styles.input, styles.multiline]}
          placeholder="Tell us what happened and we'll help."
          placeholderTextColor="#6B7385"
          accessibilityLabel="Message"
        />
        <Text style={styles.counter}>
          {body.length}/{SUPPORT_MAX_BODY}
        </Text>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <View style={styles.actions}>
          <Pressable onPress={onCancel} style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.secondaryBtnText}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => void send()}
            disabled={sending}
            style={({ pressed }) => [styles.primaryBtn, styles.flex1, (pressed || sending) && styles.pressed]}
            accessibilityRole="button"
          >
            {sending ? <ActivityIndicator color="#FFFFFF" /> : <PaperPlaneRight size={16} color="#FFFFFF" weight="fill" />}
            <Text style={styles.primaryBtnText}>{sending ? 'Sending…' : 'Raise ticket'}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// One ticket: the conversation and its history
// ---------------------------------------------------------------------------
type TimelineEntry =
  | { type: 'message'; at: string; message: SupportMessage }
  | { type: 'event'; at: string; event: SupportHistoryItem };

function eventText(event: SupportHistoryItem, reference: string): string {
  switch (event.kind) {
    case 'CREATED':
      return `Ticket ${reference} opened`;
    case 'CLOSED':
      return event.by === 'YOU' ? 'You marked this ticket solved' : 'Support closed this ticket';
    case 'REOPENED':
      return event.by === 'YOU' ? 'You reopened this ticket' : 'Support reopened this ticket';
  }
}

function timeline(thread: SupportThread): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...thread.messages.map((message) => ({ type: 'message' as const, at: message.created_at, message })),
    ...thread.history.map((event) => ({ type: 'event' as const, at: event.at, event })),
  ];
  // Stable: a ticket's "opened" line comes before its first message, which
  // was written in the same instant.
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const diff = new Date(a.entry.at).getTime() - new Date(b.entry.at).getTime();
      if (diff !== 0) return diff;
      if (a.entry.type !== b.entry.type) return a.entry.type === 'event' ? -1 : 1;
      return a.index - b.index;
    })
    .map(({ entry }) => entry);
}

function Conversation({ id, onDirtyChange }: { id: string; onDirtyChange: (dirty: boolean) => void }) {
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  useEffect(() => {
    onDirtyChange(reply.trim().length > 0);
    return () => onDirtyChange(false);
  }, [reply, onDirtyChange]);
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    try {
      const next = await getSupportThread(id);
      setThread(next);
      setError('');
    } catch (failure) {
      setError(errorText(failure, 'We could not open this ticket.'));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);
  // A live channel: support's reply shows up while the ticket is open.
  useLiveRefresh(() => {
    if (!sending) void load();
  }, CONVERSATION_REFRESH_MS);

  const entries = useMemo(() => (thread ? timeline(thread) : []), [thread]);

  const send = async () => {
    if (!reply.trim() || sending) return;
    setSending(true);
    try {
      setThread(await postSupportMessage(id, reply.trim()));
      setReply('');
    } catch (failure) {
      AppToast.error(errorText(failure, 'We could not send your message. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  const markSolved = () => {
    const title = 'Mark this ticket solved?';
    const message = 'It will move to Closed. If you write again, it reopens.';
    const buttons = [
      { text: 'Not yet', style: 'cancel' as const },
      {
        text: 'Mark solved',
        onPress: async () => {
          setClosing(true);
          try {
            setThread(await closeSupportThread(id));
            AppToast.success('Ticket closed. Glad we could help.');
          } catch (failure) {
            AppToast.error(errorText(failure, 'We could not close this ticket. Please try again.'));
            void load();
          } finally {
            setClosing(false);
          }
        },
      },
    ];

    if (Platform.OS === 'android') {
      AppAlert.alert(title, message, buttons, { cancelable: false });
    } else {
      Alert.alert(title, message, buttons);
    }
  };

  if (!thread) {
    return error ? (
      <Pressable onPress={() => void load()} style={[styles.errorBox, { margin: Spacing.base }]} accessibilityRole="button">
        <Text style={styles.errorText}>{error} Tap to try again.</Text>
      </Pressable>
    ) : (
      <ActivityIndicator style={{ marginTop: 32 }} color={Colors.purple} />
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
    >
      <View style={styles.threadHeader}>
        <View style={styles.rowTop}>
          {/* Selectable, so it can be long-pressed and copied to quote elsewhere. */}
          <View style={styles.refPill} accessibilityLabel={`Ticket number ${thread.reference}`}>
            <Text style={styles.reference} selectable>
              Ticket {thread.reference}
            </Text>
          </View>
          <StateChip state={thread.state} />
        </View>
        <Text style={styles.threadTitle} numberOfLines={2}>
          {thread.subject}
        </Text>
        <Text style={styles.meta}>
          {SUPPORT_TOPIC_LABEL[thread.topic]} · Opened {when(thread.created_at)}
        </Text>
        {thread.state !== 'CLOSED' ? (
          <Pressable
            onPress={markSolved}
            disabled={closing}
            accessibilityRole="button"
            style={({ pressed }) => [styles.solvedBtn, (pressed || closing) && styles.pressed]}
          >
            {closing ? (
              <ActivityIndicator size="small" color="#1F6B45" />
            ) : (
              <CheckCircle size={16} color="#1F6B45" weight="bold" />
            )}
            <Text style={styles.solvedBtnText}>My issue is solved</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.messages}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          // Follow new messages, but do not yank the view on a refresh that
          // brought nothing new.
          if (entries.length !== lastCount.current) {
            lastCount.current = entries.length;
            scroll.current?.scrollToEnd({ animated: false });
          }
        }}
      >
        {entries.map((entry) => {
          if (entry.type === 'event') {
            return (
              <View key={`e-${entry.event.kind}-${entry.at}`} style={styles.eventRow} accessibilityRole="text">
                <Text style={styles.eventText}>
                  {eventText(entry.event, thread.reference)} · {when(entry.at)}
                </Text>
              </View>
            );
          }
          const message = entry.message;
          const mine = message.author === 'USER';
          return (
            <View key={message.id} style={[styles.bubbleRow, mine ? styles.right : styles.left]}>
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                {!mine ? <Text style={styles.bubbleAuthor}>BharatPath support</Text> : null}
                <Text style={[styles.bubbleText, mine && styles.mineText]} selectable>
                  {message.body}
                </Text>
                <Text style={[styles.bubbleTime, mine && styles.mineTime]}>{when(message.created_at)}</Text>
              </View>
            </View>
          );
        })}
        {thread.state === 'OPEN' ? (
          <Text style={styles.waiting}>A member of our team will reply here. You can leave this screen; we{"'"}ll email you.</Text>
        ) : null}
      </ScrollView>
      <View style={styles.composer}>
        {thread.state === 'CLOSED' ? (
          <Text style={styles.closedNote}>This ticket is closed. Writing again reopens it.</Text>
        ) : null}
        <View style={styles.composerRow}>
          <TextInput
            value={reply}
            onChangeText={setReply}
            maxLength={SUPPORT_MAX_BODY}
            multiline
            style={[styles.input, styles.composerInput]}
            placeholder={thread.state === 'CLOSED' ? 'Write to reopen…' : 'Write a reply…'}
            placeholderTextColor="#6B7385"
            accessibilityLabel="Your reply"
          />
          <Pressable
            onPress={() => void send()}
            disabled={sending || !reply.trim()}
            accessibilityRole="button"
            accessibilityLabel="Send"
            style={({ pressed }) => [styles.sendBtn, (pressed || sending || !reply.trim()) && styles.pressed]}
          >
            {sending ? <ActivityIndicator color="#FFFFFF" /> : <PaperPlaneRight size={18} color="#FFFFFF" weight="fill" />}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.offWhite },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.sm,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  headerTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, color: Colors.navy },
  content: { padding: Spacing.base, gap: Spacing.md, paddingBottom: 48 },
  intro: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  introText: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: '#5F6B80' },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.purple,
    borderRadius: 999,
    paddingVertical: 13,
    paddingHorizontal: 20,
  },
  primaryBtnText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, color: '#FFFFFF' },
  secondaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingVertical: 13,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: '#D9D2E6',
    backgroundColor: '#FFFFFF',
  },
  secondaryBtnText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, color: Colors.navy },
  pressed: { opacity: 0.7 },
  flex1: { flex: 1 },
  errorBox: { backgroundColor: '#FDF0F0', borderRadius: 14, padding: 14 },
  errorText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, color: '#B42318' },
  empty: { fontFamily: 'GeneralSans-Regular', fontSize: 14, color: '#5F6B80', textAlign: 'center', marginTop: 24 },
  filters: { flexDirection: 'row', gap: 8 },
  filter: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#D9D2E6',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterActive: { borderColor: Colors.purple, backgroundColor: '#F1EAF7' },
  filterText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, color: '#5F6B80' },
  filterTextActive: { color: Colors.purple, fontFamily: 'GeneralSans-Semibold' },
  threadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EEE9F5',
  },
  dispute: { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  reference: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, color: Colors.purple, letterSpacing: 0.3 },
  refPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1EAF7',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.purple },
  threadSubject: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 15, color: Colors.navy },
  bold: { fontFamily: 'GeneralSans-Semibold' },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontFamily: 'GeneralSans-Semibold', fontSize: 11 },
  meta: { fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#5F6B80' },
  label: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, color: Colors.navy, marginTop: 4 },
  counter: { fontFamily: 'GeneralSans-Regular', fontSize: 11, color: '#6B7385', textAlign: 'right', marginTop: -6 },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  topic: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#D9D2E6',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  topicActive: { borderColor: Colors.purple, backgroundColor: '#F1EAF7' },
  topicText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, color: '#5F6B80' },
  topicTextActive: { color: Colors.purple },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D9D2E6',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    color: Colors.navy,
  },
  multiline: { minHeight: 140 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  threadHeader: {
    paddingHorizontal: Spacing.base,
    paddingBottom: Spacing.sm,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE9F5',
  },
  threadTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, color: Colors.navy },
  solvedBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#BFE0CC',
    backgroundColor: '#F2FAF5',
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 2,
  },
  solvedBtnText: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, color: '#1F6B45' },
  messages: { flexGrow: 1, justifyContent: 'flex-end', padding: Spacing.base, gap: 10 },
  eventRow: { alignItems: 'center', marginVertical: 2 },
  eventText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 11,
    color: '#5F6B80',
    backgroundColor: '#F1F1F4',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
    textAlign: 'center',
  },
  waiting: { fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#6B7385', textAlign: 'center', marginTop: 4 },
  bubbleRow: { flexDirection: 'row' },
  left: { justifyContent: 'flex-start' },
  right: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '85%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { backgroundColor: Colors.purple, borderBottomRightRadius: 4 },
  theirs: { backgroundColor: '#F1EAF7', borderBottomLeftRadius: 4 },
  bubbleAuthor: { fontFamily: 'GeneralSans-Semibold', fontSize: 11, color: Colors.purple, marginBottom: 2 },
  bubbleText: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 21, color: Colors.navy },
  mineText: { color: '#FFFFFF' },
  bubbleTime: { fontFamily: 'GeneralSans-Regular', fontSize: 10, color: '#5F6B80', marginTop: 4, textAlign: 'right' },
  mineTime: { color: 'rgba(255,255,255,0.75)' },
  composer: { borderTopWidth: 1, borderTopColor: '#EEE9F5', padding: Spacing.md, gap: 6, backgroundColor: Colors.offWhite },
  closedNote: { fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#5F6B80' },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  composerInput: { flex: 1, maxHeight: 140, paddingVertical: 10 },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.purple,
  },
});
