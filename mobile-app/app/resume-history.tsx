import React, { useEffect, useState } from 'react';
import {
  View,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { BookmarkSimple, ArrowLeft } from 'phosphor-react-native';
import { ZoomableResumePages } from '@/components/resume-builder/ZoomableResumePages';
import { AppAlert } from '@/components/feedback/AppAlert';
import { AppToast } from '@/components/feedback/AppToast';
import { apiRequest } from '@/services/api/client';
import { downloadResumeVersion } from '@/services/api/resume';
import {
  type Checkpoint,
  type HistoryList,
  type Comparison,
  type DocumentView,
  type Advice,
  type RestoreResult,
  versionTitle,
  origin,
  scoreChange,
  recommendation,
  restoreMessage,
} from '@/services/profile/resumeHistory';

const path = '/candidate/resume/history';
const date = (s: string) => new Date(s).toLocaleString('en-IN');
const purple = '#5944AC';
const failed = () =>
  AppToast.error('Could not complete this action. Try again.');
function Button({
  title,
  onPress,
  active = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        s.button,
        active && { backgroundColor: purple },
        disabled && { opacity: 0.5 },
      ]}
    >
      <Text style={{ color: active ? 'white' : purple, fontWeight: '600' }}>
        {title}
      </Text>
    </Pressable>
  );
}
function useLoad<T>(url: string) {
  const [data, set] = useState<T>();
  const [error, fail] = useState(false);
  const [count, retry] = useState(0);
  useEffect(() => {
    let live = true;
    fail(false);
    apiRequest<T>(url)
      .then((value) => {
        if (live) set(value);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [url, count]);
  return {
    data,
    reload: () => retry((c) => c + 1),
    fallback: error ? (
      <Button title="Retry" onPress={() => retry((c) => c + 1)} />
    ) : (
      <ActivityIndicator color={purple} />
    ),
  };
}
function Preview({ item }: { item: Checkpoint }) {
  const { data, fallback } = useLoad<DocumentView>(
    path + '/' + item.id + '/preview',
  );
  if (!data) return fallback;
  return data.pages?.length ? (
    <View style={{ height: 520 }}>
      {data.rendered && <Text>PDF generated from saved details</Text>}
      <ZoomableResumePages pages={data.pages} truncated={data.truncated} />
    </View>
  ) : (
    <View style={{ gap: 12 }}>
      {data.sections?.length ? (
        data.sections.map(({ heading, entries }, i) => (
          <View key={i} style={s.card}>
            <Text
              accessibilityRole="header"
              style={[
                s.heading,
                { borderLeftWidth: 3, borderColor: purple, paddingLeft: 10 },
              ]}
            >
              {heading}
            </Text>
            {entries.map(({ title, meta, paragraphs, bullets, tags }, j) => (
              <View
                key={j}
                style={[
                  { gap: 6 },
                  j > 0 && {
                    borderTopWidth: 1,
                    borderColor: '#EEE7DE',
                    paddingTop: 12,
                  },
                ]}
              >
                {!!title && (
                  <Text selectable style={[s.heading, { fontSize: 15 }]}>
                    {title}
                  </Text>
                )}
                {!!meta.length && (
                  <Text selectable style={s.body}>
                    {meta.join(' · ')}
                  </Text>
                )}
                {paragraphs.map((line, k) => (
                  <Text selectable key={k} style={s.body}>
                    {line}
                  </Text>
                ))}
                {bullets.map((line, k) => (
                  <View key={k} style={{ flexDirection: 'row', gap: 8 }}>
                    <Text style={{ color: purple }}>•</Text>
                    <Text selectable style={[s.body, { flex: 1 }]}>
                      {line}
                    </Text>
                  </View>
                ))}
                {!!tags.length && (
                  <View style={s.row}>
                    {tags.map((tag, k) => (
                      <Text key={k} style={s.tag}>
                        {tag}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            ))}
          </View>
        ))
      ) : (
        <Text selectable style={s.body}>
          {data.text || 'Download to view the original.'}
        </Text>
      )}
      {data.truncated && <Text style={s.body}>Preview shortened.</Text>}
    </View>
  );
}
function score(i: Checkpoint) {
  return i.score == null
    ? 'No recorded score'
    : 'Score ' + i.score + (i.scored_at ? ' · ' + date(i.scored_at) : '');
}
function Entry({
  item,
  open,
  access,
  reload,
}: {
  item: Checkpoint;
  open: () => void;
  access: boolean;
  reload: () => void;
}) {
  const [expanded, expand] = useState(false);
  const [name, edit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function update(fields: { name?: string; bookmarked?: boolean }) {
    setBusy(true);
    try {
      await apiRequest(path + '/' + item.id, { method: 'PATCH', body: fields });
      if (fields.name !== undefined) edit(null);
      reload();
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          {item.current && (
            <Text style={{ color: '#176647' }}>Current resume</Text>
          )}
          <Text style={s.heading}>{versionTitle(item)}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bookmark version"
          accessibilityState={{ selected: item.bookmarked }}
          disabled={busy}
          style={{ padding: 10 }}
          onPress={() => update({ bookmarked: !item.bookmarked })}
        >
          <BookmarkSimple
            size={24}
            weight={item.bookmarked ? 'fill' : 'regular'}
            color={purple}
          />
        </Pressable>
      </View>
      <Text style={s.body}>
        {date(item.saved_at)} · {origin(item)}
        {'\n'}
        {item.filename || item.layout}
      </Text>
      {!!item.changed.length && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => expand(!expanded)}
          style={{ gap: 6, paddingVertical: 6 }}
        >
          <Text style={{ color: purple }}>
            {expanded ? 'Hide' : 'Show'} {item.changed.length} changed{' '}
            {item.changed.length === 1 ? 'section' : 'sections'}
          </Text>
          {expanded && (
            <View style={s.row}>
              {item.changed.map((field) => (
                <Text key={field} style={s.tag}>
                  {field}
                </Text>
              ))}
            </View>
          )}
        </Pressable>
      )}
      {access && <Text style={s.body}>{score(item)}</Text>}
      {item.partial && !item.current && (
        <Text style={{ color: '#895006' }}>Partial profile snapshot</Text>
      )}
      {name !== null ? (
        <>
          <TextInput
            style={s.input}
            accessibilityLabel="Version name"
            value={name}
            placeholder="Version name"
            maxLength={80}
            onChangeText={edit}
          />
          <View style={s.row}>
            <Button
              title="Save"
              disabled={busy}
              active
              onPress={() => update({ name })}
            />
            <Button title="Cancel" onPress={() => edit(null)} />
          </View>
        </>
      ) : (
        <View style={s.row}>
          <Button
            active
            title={item.current ? 'Preview' : 'Compare'}
            onPress={open}
          />
          <Button title="Rename" onPress={() => edit(item.name)} />
          <Button
            title="Download"
            onPress={() => {
              void downloadResumeVersion(item.id).catch(failed);
            }}
          />
        </View>
      )}
    </View>
  );
}
function Diff({ old, current }: { old: Checkpoint; current: Checkpoint }) {
  const { data, fallback } = useLoad<Comparison>(
    path + '/' + old.id + '/compare?current_id=' + current.id,
  );
  const [all, show] = useState(false);
  if (!data) return fallback;
  const rows = data.rows.filter((r) => all || r.status !== 'same');
  return (
    <>
      {!data.structured && (
        <Text>Some details could not be read. Check both documents.</Text>
      )}
      <Button
        title={all ? 'Show changes only' : 'Include unchanged sections'}
        onPress={() => show(!all)}
      />
      {!rows.length && (
        <Text>No differences found in the available details.</Text>
      )}
      {rows.map((row) => (
        <View key={row.section} style={s.card}>
          <Text style={s.heading}>
            {row.section} · {row.status}
          </Text>
          {[old, current].map((item, i) => (
            <View key={item.id}>
              <Text style={{ fontWeight: '600' }}>
                V{item.number} {i ? 'current' : 'previous'}
              </Text>
              <Text style={s.body} selectable>
                {row[i ? 'right' : 'left'].map(([word, changed], n) => (
                  <Text
                    key={n}
                    style={changed ? (i ? s.add : s.remove) : undefined}
                  >
                    {word || '—'}
                  </Text>
                ))}
              </Text>
            </View>
          ))}
        </View>
      ))}
    </>
  );
}
function Compare({
  old,
  current,
  access,
  done,
}: {
  old: Checkpoint;
  current: Checkpoint;
  access: boolean;
  done: () => void;
}) {
  const [doc, select] = useState<Checkpoint>();
  const [advice, set] = useState<Advice>();
  const [pending, wait] = useState('');
  const body = { current_id: current.id };
  async function explain() {
    wait('ai');
    try {
      set(
        await apiRequest<Advice>(path + '/' + old.id + '/explain', {
          method: 'POST',
          body,
        }),
      );
    } catch {
      AppToast.error('AI feedback is unavailable. Try again later.');
    } finally {
      wait('');
    }
  }
  async function restore() {
    wait('restore');
    try {
      const result = await apiRequest<RestoreResult>(
        path + '/' + old.id + '/restore',
        { method: 'POST', body },
      );
      AppToast.success(
        'Restored as V' +
          result.number +
          '.' +
          (result.conflicts.length ? ' Review conflicting draft edits.' : ''),
      );
      done();
    } catch {
      AppToast.error('Could not restore. Refresh history and try again.');
    } finally {
      wait('');
    }
  }
  return (
    <>
      <View style={s.card}>
        {[old, current].map((i) => (
          <View key={i.id}>
            <Text style={s.heading}>
              {versionTitle(i)} · {i.current ? 'Current' : 'Previous'}
            </Text>
            {access && <Text style={s.body}>{score(i)}</Text>}
          </View>
        ))}
        {access && (
          <Text style={{ fontWeight: '600' }}>{scoreChange(old, current)}</Text>
        )}
        <Button
          title={'Restore V' + old.number}
          disabled={!!pending}
          onPress={() =>
            AppAlert.alert('Restore as a new version?', restoreMessage(old), [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Restore', onPress: () => void restore() },
            ])
          }
        />
        {advice ? (
          <>
            <Text style={s.heading}>
              {recommendation(advice, old, current)} · AI review
            </Text>
            <Text style={s.body}>
              {advice.explanation}
              {'\n'}
              {advice.suggestion}
            </Text>
          </>
        ) : (
          <>
            <Button
              title={
                pending === 'ai'
                  ? 'Reading both versions…'
                  : 'Compare writing with AI'
              }
              disabled={!!pending}
              onPress={explain}
            />
            <Text style={s.body}>
              Sends professional text from both versions for feedback. No
              scoring credits used.
            </Text>
          </>
        )}
      </View>
      <View style={s.row}>
        <Button
          title="Changes"
          active={!doc}
          onPress={() => select(undefined)}
        />
        {[old, current].map((i) => (
          <Button
            key={i.id}
            title={'View V' + i.number}
            active={doc?.id === i.id}
            onPress={() => select(i)}
          />
        ))}
      </View>
      {doc ? (
        <Preview item={doc} key={doc.id} />
      ) : (
        <Diff old={old} current={current} />
      )}
    </>
  );
}

export default function ResumeHistory() {
  const router = useRouter();
  const { data, reload, fallback } = useLoad<HistoryList>(path);
  const [id, select] = useState('');
  const item = data?.items.find((i) => i.id === id);
  const current = data?.items[0];
  function back() {
    if (item) {
      select('');
      reload();
    } else if (router.canGoBack()) router.back();
    else router.replace('/resume-details');
  }
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
      <View style={[s.row, { paddingHorizontal: 12 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={back}
          style={{ padding: 12 }}
        >
          <ArrowLeft size={22} />
        </Pressable>
        <Text style={s.heading}>
          {item
            ? item.current
              ? 'Preview resume'
              : 'Compare versions'
            : 'Version history'}
        </Text>
      </View>
      <ScrollView
        key={id}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        {!data ? (
          fallback
        ) : item && current ? (
          item.current ? (
            <Preview item={item} />
          ) : (
            <Compare
              key={item.id + current.id}
              old={item}
              current={current}
              access={data.score_access}
              done={back}
            />
          )
        ) : (
          <>
            <Text style={s.body}>
              Your last 10 saved versions, including your current resume.
              Bookmarks stay within this list.
            </Text>
            {!data.items.length && (
              <Text>Save a resume to start your history.</Text>
            )}
            {data.items.map((i) => (
              <Entry
                key={i.id}
                item={i}
                reload={reload}
                access={data.score_access}
                open={() => select(i.id)}
              />
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  tag: {
    color: purple,
    backgroundColor: '#F3EFFB',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    maxWidth: '100%',
  },
  screen: { flex: 1, backgroundColor: '#FFFCF7' },
  list: { padding: 16, gap: 14, paddingBottom: 60 },
  card: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E8DFD1',
    backgroundColor: 'white',
    gap: 10,
  },
  heading: { fontSize: 17, fontWeight: '600', color: '#0A1931' },
  body: { fontSize: 14, lineHeight: 21, color: '#425570' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  button: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: '#DAD1F6',
  },
  input: {
    fontFamily: 'GeneralSans-Regular',
    padding: 12,
    borderWidth: 1,
    borderColor: '#DAD1F6',
    borderRadius: 12,
    color: '#0A1931',
  },
  add: { backgroundColor: '#D1FAE5', color: '#065F46' },
  remove: {
    backgroundColor: '#FEE2E2',
    color: '#991B1B',
    textDecorationLine: 'line-through',
  },
});
