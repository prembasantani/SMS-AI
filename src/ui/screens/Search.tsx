import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { searchMessagesPaged, searchThreads, type SearchHit, type ThreadRow } from '../../db/repo';
import { Avatar, Button, Empty, IconButton, Ionicons, SectionTitle } from '../components';
import { listTime } from '../format';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

type Item = { kind: 'thread'; t: ThreadRow } | { kind: 'msg'; m: SearchHit };
type DatePreset = 'all' | '7d' | '30d' | '90d';

const PAGE_SIZE = 50;
const DAY_MS = 86_400_000;
const DATE_PRESETS: Array<{ id: DatePreset; label: string; days: number }> = [
  { id: 'all', label: 'Any time', days: 0 },
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
];

function snippet(body: string, q: string): { pre: string; hit: string; post: string } {
  const flat = body.replace(/\s+/g, ' ');
  if (!q) return { pre: flat, hit: '', post: '' };
  const i = flat.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return { pre: flat, hit: '', post: '' };
  const start = Math.max(0, i - 30);
  return { pre: (start > 0 ? '…' : '') + flat.slice(start, i), hit: flat.slice(i, i + q.length), post: flat.slice(i + q.length) };
}

export function SearchScreen({ navigation, route }: RootProps<'Search'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [scopeThread, setScopeThread] = useState<{ key: string; name: string } | null>(
    route.params?.threadKey ? { key: route.params.threadKey, name: route.params.threadName ?? route.params.threadKey } : null,
  );
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searched, setSearched] = useState(false);

  const fromDate = (() => {
    const p = DATE_PRESETS.find((x) => x.id === datePreset);
    return p && p.days > 0 ? Date.now() - p.days * DAY_MS : null;
  })();

  const hasFilters = unreadOnly || datePreset !== 'all' || !!scopeThread;
  const trimmed = q.trim();
  const canSearch = trimmed.length >= 2 || hasFilters;

  const runSearch = useCallback(
    async (offset: number, append: boolean) => {
      if (!canSearch) {
        setThreads([]);
        setHits([]);
        setTotal(0);
        setHasMore(false);
        setSearched(false);
        return;
      }
      const query = trimmed.length >= 2 ? trimmed : '';
      const [t, page] = await Promise.all([
        !append && query && !scopeThread ? searchThreads(query) : Promise.resolve<ThreadRow[] | null>(null),
        searchMessagesPaged(query, {
          unreadOnly,
          threadKey: scopeThread?.key ?? null,
          fromDate,
          limit: PAGE_SIZE,
          offset,
        }),
      ]);
      if (t !== null) setThreads(t);
      setHits((cur) => (append ? [...cur, ...page.items] : page.items));
      setTotal(page.total);
      setHasMore(page.hasMore);
      setSearched(true);
    },
    [canSearch, trimmed, scopeThread, unreadOnly, fromDate],
  );

  useEffect(() => {
    if (!canSearch) {
      setThreads([]);
      setHits([]);
      setTotal(0);
      setHasMore(false);
      setSearched(false);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      if (alive) void runSearch(0, false);
    }, trimmed.length >= 2 ? 220 : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [canSearch, trimmed, runSearch]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      await runSearch(hits.length, true);
    } finally {
      setLoadingMore(false);
    }
  };

  const clearAll = () => {
    setQ('');
    setUnreadOnly(false);
    setDatePreset('all');
    setScopeThread(null);
  };

  const sections = [
    ...(threads.length && !scopeThread ? [{ title: 'Conversations', data: threads.map((t): Item => ({ kind: 'thread', t })) }] : []),
    ...(hits.length ? [{ title: `Messages (${hits.length} of ${total})`, data: hits.map((m): Item => ({ kind: 'msg', m })) }] : []),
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
            placeholder={scopeThread ? `Search in ${scopeThread.name}` : 'Search messages'}
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            style={[styles.input, { color: colors.text }]}
            accessibilityLabel="Search messages"
            testID="search-input"
          />
          {q ? <IconButton icon="close" label="Clear search" onPress={() => setQ('')} testID="search-clear" /> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {scopeThread ? (
            <Pressable
              onPress={() => setScopeThread(null)}
              accessibilityRole="button"
              accessibilityLabel={`Remove filter for ${scopeThread.name}`}
              testID="search-filter-thread"
              style={[styles.fChip, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}
            >
              <Ionicons name="chatbubble-outline" size={14} color={colors.onPrimarySoft} style={{ marginRight: 5 }} />
              <Text style={{ color: colors.onPrimarySoft, fontSize: 12, fontWeight: '700', flexShrink: 1 }} numberOfLines={1}>
                {scopeThread.name}
              </Text>
              <Ionicons name="close" size={14} color={colors.onPrimarySoft} style={{ marginLeft: 4 }} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setUnreadOnly((v) => !v)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: unreadOnly }}
            testID="search-filter-unread"
            style={[
              styles.fChip,
              {
                backgroundColor: unreadOnly ? colors.primarySoft : colors.surfaceAlt,
                borderColor: unreadOnly ? colors.primary : colors.border,
              },
            ]}
          >
            <Ionicons name={unreadOnly ? 'checkbox' : 'square-outline'} size={14} color={unreadOnly ? colors.onPrimarySoft : colors.textMuted} style={{ marginRight: 5 }} />
            <Text style={{ color: unreadOnly ? colors.onPrimarySoft : colors.text, fontSize: 12, fontWeight: '600' }}>Unread</Text>
          </Pressable>
          {DATE_PRESETS.map((p) => {
            const sel = p.id === datePreset;
            return (
              <Pressable
                key={p.id}
                onPress={() => setDatePreset(p.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
                testID={`search-date-${p.id}`}
                style={[
                  styles.fChip,
                  {
                    backgroundColor: sel ? colors.primarySoft : colors.surfaceAlt,
                    borderColor: sel ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={{ color: sel ? colors.onPrimarySoft : colors.text, fontSize: 12, fontWeight: sel ? '700' : '600' }}>{p.label}</Text>
              </Pressable>
            );
          })}
          {hasFilters || q ? (
            <Pressable onPress={clearAll} accessibilityRole="button" testID="search-clear-all" style={styles.clearAll}>
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Clear all</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(it) => (it.kind === 'thread' ? `t:${it.t.key}` : `m:${it.m.id}`)}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 0) + 24 }}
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
                <Text style={{ marginLeft: 12, color: colors.text, fontSize: 16, flex: 1 }} numberOfLines={1}>
                  {t.name}
                </Text>
              </Pressable>
            );
          }
          const m = item.m;
          const s = snippet(m.body, trimmed.length >= 2 ? trimmed : '');
          return (
            <Pressable
              onPress={() =>
                navigation.navigate('Thread', {
                  key: m.thread_key,
                  name: m.name,
                  highlightMessageId: m.id,
                  searchQuery: trimmed.length >= 2 ? trimmed : undefined,
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`${m.name}: ${m.body.slice(0, 80)}`}
              testID={`search-hit-${m.id}`}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
            >
              <Avatar name={m.name} seed={m.thread_key} size={40} />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <View style={{ flexDirection: 'row' }}>
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: m.read === 0 ? '800' : '600', flex: 1 }} numberOfLines={1}>
                    {m.name}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{listTime(m.date)}</Text>
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 13 }} numberOfLines={2}>
                  {s.pre}
                  {s.hit ? <Text style={{ color: colors.primary, fontWeight: '700' }}>{s.hit}</Text> : null}
                  {s.post}
                </Text>
              </View>
            </Pressable>
          );
        }}
        ListFooterComponent={
          hasMore ? (
            <View style={{ padding: 14, paddingBottom: 28 }}>
              <Button
                title={`Load more (${hits.length} of ${total})`}
                variant="tonal"
                busy={loadingMore}
                onPress={() => void loadMore()}
                testID="search-load-more"
              />
            </View>
          ) : (
            <View style={{ height: 24 }} />
          )
        }
        ListEmptyComponent={
          searched ? (
            <Empty icon="search-outline" title="No results" body={trimmed ? `Nothing matches “${trimmed}” with these filters.` : 'No messages match these filters.'} testID="search-empty" />
          ) : (
            <Empty icon="search-outline" title="Search your messages" body="Type at least two letters, or filter by unread, sender, or date." />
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
  filterRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 10, gap: 6 },
  fChip: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 1, paddingHorizontal: 11, minHeight: 32, maxWidth: 180 },
  clearAll: { justifyContent: 'center', paddingHorizontal: 8, minHeight: 32 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth },
});
