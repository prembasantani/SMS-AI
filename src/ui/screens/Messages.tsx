import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import React, { memo, useCallback, useState } from 'react';
import { BackHandler, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Bucket } from '../../core/types';
import { useLive } from '../../db/events';
import {
  deleteThread,
  hasDemoData,
  listThreads,
  markAllRead,
  markThreadRead,
  setBlocked,
  unreadCounts,
  type ThreadFilter,
  type ThreadRow,
} from '../../db/repo';
import { removeDemoData } from '../../db/sync';
import { Avatar, Badge, Empty, IconButton, Ionicons, Menu, Notice, Sheet, SheetRow, type IconName } from '../components';
import { confirm, errorText, info, toast } from '../dialogs';
import { listTime, splitOtp } from '../format';
import { SyncBanner } from '../SyncBanner';
import { useTheme } from '../theme';

export const FILTERS: { id: ThreadFilter; label: string; icon: IconName }[] = [
  { id: 'all', label: 'All', icon: 'chatbox-outline' },
  { id: 'personal', label: 'Personal', icon: 'person-outline' },
  { id: 'unknown', label: 'Unknown', icon: 'help-circle-outline' },
  { id: 'otp', label: 'OTP', icon: 'keypad-outline' },
  { id: 'delivery', label: 'Delivery', icon: 'cube-outline' },
  { id: 'transaction', label: 'Transaction', icon: 'card-outline' },
  { id: 'spam', label: 'Spam', icon: 'warning-outline' },
  { id: 'unread', label: 'Unread', icon: 'mail-unread-outline' },
];

const ROW_HEIGHT = 76;

const ThreadItem = memo(function ThreadItem({
  t,
  onOpen,
  onLongPress,
}: {
  t: ThreadRow;
  onOpen: (t: ThreadRow) => void;
  onLongPress: (t: ThreadRow) => void;
}) {
  const { colors } = useTheme();
  const unread = t.unread > 0;
  const otp = splitOtp(t.last_body, t.last_otp);
  const preview = t.last_body.replace(/\s+/g, ' ');
  return (
    <Pressable
      onPress={() => onOpen(t)}
      onLongPress={() => onLongPress(t)}
      accessibilityRole="button"
      accessibilityLabel={`${t.name}${unread ? `, ${t.unread} unread` : ''}, ${listTime(t.last_date)}: ${preview.slice(0, 80)}`}
      accessibilityHint="Opens the conversation. Long press for more actions."
      testID={`thread-${t.key}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
    >
      <Avatar name={t.name} seed={t.key} isPhone={t.is_phone === 1} />
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <Text style={[styles.name, { color: colors.text, fontWeight: unread ? '700' : '500' }]} numberOfLines={1}>
            {t.name}
            {t.total > 1 ? <Text style={{ color: colors.textMuted, fontWeight: '400', fontSize: 13 }}>{`  ${t.total}`}</Text> : null}
          </Text>
          <Text style={{ fontSize: 12, color: unread ? colors.primary : colors.textMuted, fontWeight: unread ? '700' : '400' }}>{listTime(t.last_date)}</Text>
        </View>
        <View style={styles.rowTop}>
          <Text style={[styles.preview, { color: unread ? colors.text : colors.textMuted }]} numberOfLines={1}>
            {otp ? (
              <>
                {otp.before.replace(/\s+/g, ' ')}
                <Text style={{ color: colors.primary, fontWeight: '800', letterSpacing: 1 }}>{otp.code}</Text>
                {otp.after.replace(/\s+/g, ' ')}
              </>
            ) : (
              preview
            )}
          </Text>
          {t.last_otp ? (
            <IconButton
              icon="copy-outline"
              size={18}
              label={`Copy OTP ${t.last_otp}`}
              color={colors.primary}
              testID={`thread-${t.key}-copy-otp`}
              onPress={() => {
                void Clipboard.setStringAsync(t.last_otp!).then(() => toast(`OTP ${t.last_otp} copied`));
              }}
              style={{ width: 40, height: 40 }}
            />
          ) : null}
          <Badge count={t.unread} />
        </View>
      </View>
    </Pressable>
  );
});

export function MessagesScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const [tab, setTab] = useState<Bucket>('important');
  const [filter, setFilter] = useState<ThreadFilter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [action, setAction] = useState<ThreadRow | null>(null);

  const { data: threads, loading } = useLive(() => listThreads(tab, filter), [tab, filter], ['messages', 'blocked']);
  const { data: unread } = useLive(unreadCounts, [], ['messages', 'blocked']);
  const { data: demo } = useLive(hasDemoData, [], ['messages', 'settings', 'sync']);

  useFocusEffect(
    useCallback(() => {
      if (filter === 'all') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setFilter('all');
        return true;
      });
      return () => sub.remove();
    }, [filter]),
  );

  const open = useCallback(
    (t: ThreadRow) => nav.navigate('Thread', { key: t.key, address: t.address, name: t.name }),
    [nav],
  );
  const onLongPress = useCallback((t: ThreadRow) => setAction(t), []);

  const activeFilter = FILTERS.find((f) => f.id === filter)!;

  const runAction = async (kind: 'read' | 'block' | 'delete') => {
    const t = action;
    setAction(null);
    if (!t) return;
    try {
      if (kind === 'read') await markThreadRead(t.key);
      if (kind === 'block') {
        await setBlocked(t.key, !t.blocked);
        toast(t.blocked ? `${t.name} unblocked` : `${t.name} blocked`);
      }
      if (kind === 'delete') {
        const ok = await confirm('Delete conversation?', `All ${t.total} messages from ${t.name} will be deleted, with any transactions read from them.`, 'Delete', true);
        if (ok) await deleteThread(t.key);
      }
    } catch (e) {
      info('Could not complete', errorText(e));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-messages">
      <View style={{ backgroundColor: colors.surface }}>
        <TopBarMessages
          onMenu={() => nav.navigate('Settings')}
          onSearch={() => nav.navigate('Search')}
          onOverflow={() => setMenuOpen(true)}
        />
        {filter === 'all' ? (
          <View style={[styles.tabs, { borderBottomColor: colors.border }]} accessibilityRole="tablist">
            {(['important', 'promotional'] as Bucket[]).map((b) => {
              const active = tab === b;
              return (
                <Pressable
                  key={b}
                  onPress={() => setTab(b)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${b === 'important' ? 'Important' : 'Promotional'}${unread?.[b] ? `, ${unread[b]} unread` : ''}`}
                  testID={`tab-${b}`}
                  style={styles.tab}
                >
                  <View style={styles.tabInner}>
                    <Ionicons
                      name={b === 'important' ? (active ? 'checkbox' : 'checkbox-outline') : active ? 'megaphone' : 'megaphone-outline'}
                      size={18}
                      color={active ? colors.primary : colors.textMuted}
                    />
                    <Text style={[styles.tabText, { color: active ? colors.primary : colors.textMuted }]}>
                      {b === 'important' ? 'Important' : 'Promotional'}
                    </Text>
                    {unread?.[b] ? <Badge count={unread[b]} /> : null}
                  </View>
                  <View style={[styles.tabLine, { backgroundColor: active ? colors.primary : 'transparent' }]} />
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={[styles.filterBar, { borderBottomColor: colors.border }]}>
            <Pressable
              onPress={() => setFilterOpen(true)}
              style={styles.filterLabel}
              accessibilityRole="button"
              accessibilityLabel={`Filter: ${activeFilter.label}. Change filter`}
              testID="active-filter"
            >
              <Ionicons name={activeFilter.icon} size={18} color={colors.primary} />
              <Text style={[styles.tabText, { color: colors.primary }]}>{activeFilter.label}</Text>
              <Text style={{ color: colors.textMuted, marginLeft: 8 }}>{threads ? `${threads.length}` : ''}</Text>
            </Pressable>
            <IconButton icon="close" label="Clear filter" onPress={() => setFilter('all')} testID="clear-filter" />
          </View>
        )}
      </View>
      <SyncBanner />
      {demo ? (
        <Notice
          icon="flask-outline"
          text="Showing sample data"
          action="Remove"
          testID="demo-notice"
          onAction={async () => {
            if (await confirm('Remove sample data?', 'All sample messages, accounts and reminders will be removed. Your device messages are not touched.', 'Remove', true)) {
              await removeDemoData();
            }
          }}
        />
      ) : null}
      <FlatList
        data={threads ?? []}
        keyExtractor={(t) => t.key}
        renderItem={({ item }) => <ThreadItem t={item} onOpen={open} onLongPress={onLongPress} />}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        initialNumToRender={14}
        maxToRenderPerBatch={20}
        windowSize={11}
        removeClippedSubviews
        testID="thread-list"
        contentContainerStyle={{ paddingBottom: 96, flexGrow: 1 }}
        ListEmptyComponent={
          loading ? undefined : (
            <Empty
              icon={filter === 'all' ? 'chatbubbles-outline' : activeFilter.icon}
              title={filter === 'all' ? (tab === 'important' ? 'No messages yet' : 'No promotional messages') : `No ${activeFilter.label.toLowerCase()} messages`}
              body={filter === 'all' && tab === 'important' ? 'Messages appear here once they are imported.' : undefined}
              testID="thread-list-empty"
            />
          )
        }
      />
      <Pressable
        onPress={() => nav.navigate('Compose')}
        accessibilityRole="button"
        accessibilityLabel="New message"
        testID="fab-compose"
        style={({ pressed }) => [styles.fab, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
      >
        <Ionicons name="chatbubble-ellipses" size={26} color={colors.onPrimary} />
      </Pressable>

      <Sheet visible={filterOpen} onClose={() => setFilterOpen(false)} testID="filter-sheet">
        {FILTERS.map((f) => (
          <SheetRow
            key={f.id}
            icon={f.icon}
            label={f.label}
            selected={filter === f.id}
            testID={`filter-${f.id}`}
            onPress={() => {
              setFilter(f.id);
              setFilterOpen(false);
            }}
          />
        ))}
      </Sheet>

      <Menu
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        testID="messages-menu"
        items={[
          { label: 'Filter', icon: 'funnel-outline', onPress: () => setFilterOpen(true), testID: 'menu-filter' },
          { label: 'Mark all as read', icon: 'checkmark-done-outline', onPress: () => void markAllRead(), testID: 'menu-mark-all-read' },
          { label: 'Blocked senders', icon: 'ban-outline', onPress: () => nav.navigate('Blocked'), testID: 'menu-blocked' },
          { label: 'Settings', icon: 'settings-outline', onPress: () => nav.navigate('Settings'), testID: 'menu-settings' },
        ]}
      />

      <Sheet visible={!!action} onClose={() => setAction(null)} title={action?.name} testID="thread-actions">
        {action && action.unread > 0 ? <SheetRow icon="checkmark-done-outline" label="Mark as read" onPress={() => void runAction('read')} testID="action-read" /> : null}
        <SheetRow
          icon={action?.blocked ? 'checkmark-circle-outline' : 'ban-outline'}
          label={action?.blocked ? 'Unblock sender' : 'Block sender'}
          onPress={() => void runAction('block')}
          testID="action-block"
        />
        <SheetRow icon="trash-outline" label="Delete conversation" destructive onPress={() => void runAction('delete')} testID="action-delete" />
      </Sheet>
    </View>
  );
}

function TopBarMessages({ onMenu, onSearch, onOverflow }: { onMenu: () => void; onSearch: () => void; onOverflow: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top }}>
      <View style={styles.topBar}>
        <IconButton icon="menu" label="Open settings" onPress={onMenu} testID="open-settings" />
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          Khata
        </Text>
        <IconButton icon="search" label="Search messages" onPress={onSearch} testID="open-search" />
        <IconButton icon="ellipsis-vertical" label="More options" onPress={onOverflow} testID="open-menu" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  title: { flex: 1, fontSize: 19, fontWeight: '600', marginLeft: 12 },
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 48, justifyContent: 'flex-end' },
  tabInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flex: 1, gap: 6 },
  tabText: { fontSize: 15, fontWeight: '600', marginLeft: 6 },
  tabLine: { height: 3, marginHorizontal: 24, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  filterBar: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, paddingLeft: 12 },
  filterLabel: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  rowBody: { flex: 1, marginLeft: 14, justifyContent: 'center' },
  rowTop: { flexDirection: 'row', alignItems: 'center', minHeight: 24 },
  name: { flex: 1, fontSize: 16, marginRight: 8 },
  preview: { flex: 1, fontSize: 14, marginRight: 8 },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
});
