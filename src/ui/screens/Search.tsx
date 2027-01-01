import React, { useEffect, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { searchMessages, searchThreads, type SearchHit, type ThreadRow } from '../../db/repo';
import { Avatar, Empty, IconButton, SectionTitle } from '../components';
import { listTime } from '../format';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

type Item = { kind: 'thread'; t: ThreadRow } | { kind: 'msg'; m: SearchHit };

function snippet(body: string, q: string): { pre: string; hit: string; post: string } {
  const flat = body.replace(/\s+/g, ' ');
  const i = flat.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return { pre: flat, hit: '', post: '' };
  const start = Math.max(0, i - 30);
  return { pre: (start > 0 ? '…' : '') + flat.slice(start, i), hit: flat.slice(i, i + q.length), post: flat.slice(i + q.length) };
}

export function SearchScreen({ navigation }: RootProps<'Search'>) {
  const { colors } = useTheme();
  const [q, setQ] = useState('');
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setThreads([]);
      setHits([]);
      setSearched(false);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void Promise.all([searchThreads(query), searchMessages(query)]).then(([t, m]) => {
        if (!live) return;
        setThreads(t);
        setHits(m);
        setSearched(true);
      });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);

  const sections = [
    ...(threads.length ? [{ title: 'Conversations', data: threads.map((t): Item => ({ kind: 'thread', t })) }] : []),
    ...(hits.length ? [{ title: `Messages (${hits.length}${hits.length === 200 ? '+' : ''})`, data: hits.map((m): Item => ({ kind: 'msg', m })) }] : []),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-search">
      <View style={[styles.bar, { paddingTop: insets.top, backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.barInner}>
          <IconButton icon="arrow-back" label="Back" onPress={() => navigation.goBack()} testID="search-back" />
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus
            placeholder="Search messages"
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            style={[styles.input, { color: colors.text }]}
            accessibilityLabel="Search messages"
            testID="search-input"
          />
          {q ? <IconButton icon="close" label="Clear search" onPress={() => setQ('')} testID="search-clear" /> : null}
        </View>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(it) => (it.kind === 'thread' ? `t:${it.t.key}` : `m:${it.m.id}`)}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
        renderItem={({ item }) => {
          if (item.kind === 'thread') {
            const t = item.t;
            return (
              <Pressable
                onPress={() => navigation.navigate('Thread', { key: t.key, name: t.name, address: t.address })}
                accessibilityRole="button"
                accessibilityLabel={`Open ${t.name}`}
                testID={`search-thread-${t.key}`}
                style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
              >
                <Avatar name={t.name} seed={t.key} isPhone={t.is_phone === 1} size={40} />
                <Text style={{ marginLeft: 12, color: colors.text, fontSize: 16, flex: 1 }} numberOfLines={1}>{t.name}</Text>
              </Pressable>
            );
          }
          const m = item.m;
          const s = snippet(m.body, q.trim());
          return (
            <Pressable
              onPress={() => navigation.navigate('Thread', { key: m.thread_key, name: m.name })}
              accessibilityRole="button"
              accessibilityLabel={`${m.name}: ${m.body.slice(0, 80)}`}
              testID={`search-hit-${m.id}`}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
            >
              <Avatar name={m.name} seed={m.thread_key} size={40} />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <View style={{ flexDirection: 'row' }}>
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 }} numberOfLines={1}>{m.name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{listTime(m.date)}</Text>
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 13 }} numberOfLines={2}>
                  {s.pre}
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>{s.hit}</Text>
                  {s.post}
                </Text>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          searched ? <Empty icon="search-outline" title="No results" body={`Nothing matches “${q.trim()}”.`} testID="search-empty" /> : (
            <Empty icon="search-outline" title="Search your messages" body="Type at least two letters: a name, number, amount or word." />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderBottomWidth: StyleSheet.hairlineWidth },
  barInner: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  input: { fontSize: 17, minHeight: 44, flex: 1, marginLeft: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth },
});
