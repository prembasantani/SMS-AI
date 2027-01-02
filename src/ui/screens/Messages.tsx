import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, LayoutAnimation, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { hasDemoData, markAllRead, markThreadRead, markThreadUnread, setBlocked, setMuted, setThreadFolder, type ThreadFolder, type ThreadRow } from '../../db/repo';
import { removeDemoData } from '../../db/sync';
import { Wordmark } from '../brand/Logo';
import { Avatar, Badge, Button, Empty, IconButton, Ionicons, Menu, Notice, Sheet, SheetRow, TopBar, useCardStyle, type IconName } from '../components';
import { BUILTIN_TABS, listAllThreadsByTab, swipePrefs, type InboxTab, type MessageGroup, type SwipeAction } from '../data';
import { confirm, errorText, info, toast } from '../dialogs';
import { listTime, splitOtp } from '../format';
import { GroupSheet } from '../GroupSheet';
import { EnterView, PressableScale, useEntranceGate } from '../motion';
import { SyncBanner } from '../SyncBanner';
import { SwipeRow, type SwipeConfig } from '../SwipeRow';
import { SlidingTabs, type TabItem } from '../Tabs';
import { popInboxTabHistory, pushInboxTabHistory, setInboxTabBackHandler } from '../backControl';
import { useTheme } from '../theme';

const ROW_HEIGHT = 78;
const CARD_GAP = 8;

const TAB_ICONS: Record<string, IconName> = {
  personal: 'person-outline',
  transactions: 'card-outline',
  updates: 'notifications-outline',
  promotions: 'megaphone-outline',
};

const EMPTY: Record<string, { title: string; body?: string; icon: IconName }> = {
  personal: { title: 'No personal messages', body: 'Messages from people show up here.', icon: 'person-outline' },
  transactions: { title: 'No bank messages yet', body: 'Debits, credits and card alerts land here and in Money.', icon: 'card-outline' },
  updates: { title: 'No updates', body: 'OTPs, deliveries, bills and service messages land here.', icon: 'notifications-outline' },
  promotions: { title: 'No offers', body: 'Promotional messages are kept out of your way here.', icon: 'megaphone-outline' },
  spam: { title: 'No spam', body: 'Blocked senders and likely spam show up here.', icon: 'shield-checkmark-outline' },
};

interface RowProps {
  t: ThreadRow;
  enter: boolean;
  index: number;
  card: boolean;
  swipe: SwipeConfig;
  onOpen: (t: ThreadRow) => void;
  onLongPress: (t: ThreadRow) => void;
  onSwipe: (t: ThreadRow, a: SwipeAction) => void;
}

const ThreadItem = memo(
  function ThreadItem({ t, enter, index, card, swipe, onOpen, onLongPress, onSwipe }: RowProps) {
    const { colors, radii, fonts } = useTheme();
    const cardStyle = useCardStyle();
    const unread = t.unread > 0;
    const otp = splitOtp(t.last_body, t.last_otp);
    const preview = t.last_body.replace(/\s+/g, ' ');
    const radius = card ? radii.card : 0;
    return (
      <EnterView index={index} enabled={enter} style={card ? styles.cardWrap : undefined}>
        <SwipeRow config={swipe} onAction={(a) => onSwipe(t, a)} radius={radius} unread={unread}>
          <PressableScale
            onPress={() => onOpen(t)}
            onLongPress={() => onLongPress(t)}
            delayLongPress={350}
            accessibilityRole="button"
            accessibilityLabel={`${t.name}${unread ? `, ${t.unread} unread` : ''}, ${listTime(t.last_date)}: ${preview.slice(0, 80)}`}
            accessibilityHint="Opens the conversation. Long press for more actions."
            testID={`thread-${t.key}`}
            scaleTo={card ? undefined : 1}
            pressedStyle={{ backgroundColor: colors.surfaceAlt }}
            style={[
              styles.row,
              card ? [cardStyle, { paddingHorizontal: 12 }] : { backgroundColor: colors.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingHorizontal: 16 },
              unread && card ? { borderLeftWidth: 3, borderLeftColor: colors.accent } : null,
            ]}
          >
            <Avatar name={t.name} seed={t.key} isPhone={t.is_phone === 1} size={46} />
            <View style={styles.rowBody}>
              <View style={styles.rowTop}>
                <Text style={[styles.name, unread ? fonts.heading : { fontWeight: '600' }, { color: colors.text, letterSpacing: 0 }]} numberOfLines={1}>
                  {t.name}
                </Text>
                <Text style={{ fontSize: 12, color: unread ? colors.primary : colors.textMuted, fontWeight: unread ? '800' : '400' }}>{listTime(t.last_date)}</Text>
              </View>
              <View style={styles.rowTop}>
                <Text style={[styles.preview, { color: unread ? colors.text : colors.textMuted }]} numberOfLines={1}>
                  {otp ? (
                    <>
                      {otp.before.replace(/\s+/g, ' ')}
                      <Text style={[fonts.mono, { color: colors.primary, letterSpacing: 1 }]}>{otp.code}</Text>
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
                    style={{ width: 36, height: 36 }}
                  />
                ) : null}
                {t.muted ? <Ionicons name="notifications-off-outline" size={15} color={colors.textMuted} style={{ marginRight: 4 }} /> : null}
                <Badge count={t.unread} />
              </View>
            </View>
          </PressableScale>
        </SwipeRow>
      </EnterView>
    );
  },
  // `enter` only matters on mount; ignore it afterwards so rows do not re-render when the entrance window ends
  (a, b) => a.t === b.t && a.card === b.card && a.swipe === b.swipe && a.onOpen === b.onOpen && a.onLongPress === b.onLongPress && a.onSwipe === b.onSwipe,
);

export function MessagesScreen() {
  const nav = useNavigation();
  const { colors, deco } = useTheme();
  const card = deco.rowStyle === 'card';
  const [tab, setTabState] = useState<InboxTab>('personal');
  const [inboxHistory, setInboxHistory] = useState<string[]>(['personal']);
  const inboxHistRef = useRef<string[]>(['personal']);
  inboxHistRef.current = inboxHistory;

  const setTab = useCallback((next: InboxTab) => {
    setTabState(next);
    setInboxHistory((cur) => pushInboxTabHistory(cur, next));
  }, []);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [action, setAction] = useState<ThreadRow | null>(null);
  const [groupEdit, setGroupEdit] = useState<{ group: MessageGroup | null } | null>(null);
  // Gate entrance animation once on mount so switching tabs is instantaneous.
  const gate = useEntranceGate('inbox', 500, 10);
  const listRef = useRef<FlatList<ThreadRow>>(null);

  // Single-query snapshot cached in memory: tab switches & Unread filter run in O(1)/O(n) memory with zero SQL flash.
  const { data: snapshot, loading } = useLive(listAllThreadsByTab, [], ['messages', 'blocked', 'settings']);
  const { data: demo } = useLive(hasDemoData, [], ['messages', 'settings', 'sync']);
  const { data: prefs } = useLive(swipePrefs, [], ['settings']);
  const tabThreads = snapshot?.byTab[tab];
  const tabUnreadCount = useMemo(() => (tabThreads ?? []).reduce((n, t) => n + (t.unread > 0 ? 1 : 0), 0), [tabThreads]);
  const threads = useMemo(() => (unreadOnly ? (tabThreads ?? []).filter((t) => t.unread > 0) : tabThreads), [tabThreads, unreadOnly]);
  const tabs = snapshot?.tabs;
  const groups = snapshot?.groups;
  const spamUnread = snapshot?.spamUnread ?? 0;
  const swipe = useMemo<SwipeConfig>(() => prefs ?? { left: 'delete', right: 'read' }, [prefs]);

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [tab, unreadOnly]);

  useFocusEffect(
    useCallback(() => {
      setInboxTabBackHandler(() => {
        if (inboxHistRef.current.length <= 1 && inboxHistRef.current[0] === 'personal') return false;
        const popped = popInboxTabHistory(inboxHistRef.current);
        inboxHistRef.current = popped.history;
        setInboxHistory(popped.history);
        setTabState(popped.tab as InboxTab);
        return true;
      });
      return () => setInboxTabBackHandler(null);
    }, []),
  );

  const [undo, setUndo] = useState<{ key: string; label: string } | null>(null);
  useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => setUndo(null), 5000);
    return () => clearTimeout(timer);
  }, [undo]);

  const open = useCallback((t: ThreadRow) => nav.navigate('Thread', { key: t.key, address: t.address, name: t.name }), [nav]);
  const onLongPress = useCallback((t: ThreadRow) => setAction(t), []);

  const runAction = useCallback(async (t: ThreadRow, kind: SwipeAction) => {
    try {
      if (kind === 'read') {
        if (t.unread > 0) await markThreadRead(t.key);
        else await markThreadUnread(t.key);
        toast(t.unread > 0 ? 'Marked as read' : 'Marked as unread');
      }
      if (kind === 'mute') {
        await setMuted(t.key, !t.muted);
        toast(t.muted ? `${t.name} unmuted` : `${t.name} muted`);
      }
      if (kind === 'block') {
        await setBlocked(t.key, !t.blocked);
        toast(t.blocked ? `${t.name} unblocked` : `${t.name} blocked`);
      }
      if (kind === 'archive' || kind === 'delete') {
        const folder: ThreadFolder = kind === 'archive' ? 'archived' : 'deleted';
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        await setThreadFolder(t.key, folder);
        setUndo({ key: t.key, label: folder === 'archived' ? 'Archived' : 'Moved to Deleted' });
      }
    } catch (e) {
      info('Could not complete', errorText(e));
    }
  }, []);

  const onSwipe = useCallback((t: ThreadRow, a: SwipeAction) => void runAction(t, a), [runAction]);

  const tabItems: TabItem[] = useMemo(() => {
    const byTab = new Map((tabs ?? []).map((t) => [t.tab, t]));
    const builtins = BUILTIN_TABS.map((b) => ({
      key: b.tab,
      label: b.label,
      badge: byTab.get(b.tab)?.unread ?? 0,
      icon: TAB_ICONS[b.tab],
      testID: `tab-${b.tab}`,
    }));
    const custom = (groups ?? []).map((g) => ({
      key: `group:${g.id}`,
      label: g.name,
      badge: byTab.get(`group:${g.id}`)?.unread ?? 0,
      icon: g.icon as IconName,
      color: g.color,
      testID: `tab-group-${g.id}`,
      accessibilityLabel: `${g.name} group. Long press to edit`,
    }));
    return [...builtins, ...custom];
  }, [tabs, groups]);

  const isSpam = tab === 'spam';
  const empty = EMPTY[tab] ?? { title: 'Nothing here yet', body: 'Messages that match this group’s rules show up here.', icon: 'folder-open-outline' as IconName };
  const itemH = ROW_HEIGHT + (card ? CARD_GAP : 0);

  const renderItem = useCallback(
    ({ item, index }: { item: ThreadRow; index: number }) => (
      <ThreadItem t={item} index={index} enter={gate(index)} card={card} swipe={swipe} onOpen={open} onLongPress={onLongPress} onSwipe={onSwipe} />
    ),
    [gate, card, swipe, open, onLongPress, onSwipe],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-messages">
      <TopBar
        title=""
        left={
          <View style={{ paddingLeft: 12, flex: 1 }}>
            <Wordmark testID="inbox-wordmark" />
          </View>
        }
        right={
          <>
            <IconButton icon="search" label="Search messages" onPress={() => nav.navigate('Search')} testID="open-search" />
            <IconButton icon="ellipsis-vertical" label="More options" onPress={() => setMenuOpen(true)} testID="open-menu" />
          </>
        }
      >
        {isSpam ? (
          <View style={[styles.filterBar, { borderBottomColor: colors.border }]}>
            <Ionicons name="warning-outline" size={18} color={colors.danger} />
            <Text style={{ color: colors.text, fontWeight: '800', marginLeft: 8, flex: 1 }} accessibilityRole="header">
              Spam {threads ? `· ${threads.length}` : ''}
            </Text>
            <IconButton icon="close" label="Close spam" onPress={() => setTab('personal')} testID="close-spam" />
          </View>
        ) : (
          <SlidingTabs
            items={tabItems}
            value={tab}
            onChange={(k) => setTab(k as InboxTab)}
            onLongPress={(k) => {
              if (!k.startsWith('group:')) return;
              const g = groups?.find((x) => `group:${x.id}` === k);
              if (g) setGroupEdit({ group: g });
            }}
            scrollable
            testID="inbox-tabs"
            trailing={<IconButton icon="add" label="New group" onPress={() => setGroupEdit({ group: null })} testID="tab-add-group" size={22} color={colors.primary} />}
          />
        )}
      </TopBar>
      <SyncBanner />
      <View style={[styles.unreadBar, { backgroundColor: colors.bg, borderBottomColor: colors.border }]}>
        <PressableScale
          onPress={() => setUnreadOnly((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: unreadOnly }}
          accessibilityLabel={`Unread only${tabUnreadCount ? `, ${tabUnreadCount} unread` : ''}`}
          testID="filter-unread"
          scaleTo={0.95}
          style={[
            styles.unreadChip,
            {
              backgroundColor: unreadOnly ? colors.primarySoft : colors.surface,
              borderColor: unreadOnly ? colors.primary : colors.border,
            },
          ]}
        >
          <Ionicons
            name={unreadOnly ? 'checkbox' : 'square-outline'}
            size={16}
            color={unreadOnly ? colors.onPrimarySoft : colors.textMuted}
            style={{ marginRight: 6 }}
          />
          <Text style={{ color: unreadOnly ? colors.onPrimarySoft : colors.text, fontSize: 13, fontWeight: unreadOnly ? '700' : '600' }}>
            Unread{tabUnreadCount > 0 ? ` · ${tabUnreadCount}` : ''}
          </Text>
        </PressableScale>
      </View>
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
        ref={listRef}
        data={threads ?? []}
        keyExtractor={(t) => t.key}
        renderItem={renderItem}
        getItemLayout={(_, index) => ({ length: itemH, offset: (card ? 10 : 0) + itemH * index, index })}
        initialNumToRender={14}
        maxToRenderPerBatch={18}
        windowSize={7}
        removeClippedSubviews
        testID="thread-list"
        contentContainerStyle={{ paddingTop: card ? 10 : 0, paddingBottom: 110, flexGrow: 1 }}
        ListEmptyComponent={
          loading && !snapshot ? undefined : unreadOnly ? (
            <Empty icon="checkmark-done-outline" title="All caught up" body="No unread conversations in this tab." testID="thread-list-empty">
              <Button title="Show all" variant="tonal" compact onPress={() => setUnreadOnly(false)} style={{ marginTop: 14 }} testID="filter-unread-clear" />
            </Empty>
          ) : (
            <Empty icon={empty.icon} title={empty.title} body={empty.body} testID="thread-list-empty" />
          )
        }
      />
      <PressableScale
        onPress={() => nav.navigate('Compose')}
        accessibilityRole="button"
        accessibilityLabel="New message"
        testID="fab-compose"
        scaleTo={0.9}
        style={[styles.fab, { backgroundColor: colors.accent, borderRadius: deco.tabIndicator === 'pill' ? 22 : 18, shadowColor: colors.shadow }]}
      >
        <Ionicons name="create-outline" size={24} color={colors.onAccent} />
      </PressableScale>

      {undo ? (
        <View style={[styles.undo, { backgroundColor: colors.text }]} testID="undo-bar" accessibilityLiveRegion="polite">
          <Text style={{ color: colors.bg, flex: 1, fontWeight: '600' }}>{undo.label}</Text>
          <Button title="Undo" variant="tonal" compact testID="undo-action" onPress={() => { const u = undo; setUndo(null); void setThreadFolder(u.key, null); }} />
        </View>
      ) : null}

      <Menu
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        testID="messages-menu"
        items={[
          { label: spamUnread ? `Spam · ${spamUnread} unread` : 'Spam', icon: 'warning-outline', onPress: () => setTab('spam'), testID: 'menu-spam' },
          { label: 'New group', icon: 'add-circle-outline', onPress: () => setGroupEdit({ group: null }), testID: 'menu-new-group' },
          { label: 'Mark all as read', icon: 'checkmark-done-outline', onPress: () => void markAllRead(), testID: 'menu-mark-all-read' },
          { label: 'Archived', icon: 'archive-outline', onPress: () => nav.navigate('Folder', { folder: 'archived' }), testID: 'menu-archived' },
          { label: 'Deleted', icon: 'trash-outline', onPress: () => nav.navigate('Folder', { folder: 'deleted' }), testID: 'menu-deleted' },
          { label: 'Blocked senders', icon: 'ban-outline', onPress: () => nav.navigate('Blocked'), testID: 'menu-blocked' },
          { label: 'Settings', icon: 'settings-outline', onPress: () => nav.navigate('Settings'), testID: 'menu-settings' },
        ]}
      />

      <Sheet visible={!!action} onClose={() => setAction(null)} title={action?.name} testID="thread-actions">
        <SheetRow icon={action?.unread ? 'checkmark-done-outline' : 'mail-unread-outline'} label={action?.unread ? 'Mark as read' : 'Mark as unread'} onPress={() => { const t = action!; setAction(null); void runAction(t, 'read'); }} testID="action-read" />
        <SheetRow icon="archive-outline" label="Archive" onPress={() => { const t = action!; setAction(null); void runAction(t, 'archive'); }} testID="action-archive" />
        <SheetRow icon={action?.muted ? 'notifications-outline' : 'notifications-off-outline'} label={action?.muted ? 'Unmute' : 'Mute notifications'} onPress={() => { const t = action!; setAction(null); void runAction(t, 'mute'); }} testID="action-mute" />
        <SheetRow
          icon={action?.blocked ? 'checkmark-circle-outline' : 'ban-outline'}
          label={action?.blocked ? 'Unblock sender' : 'Block sender'}
          onPress={() => { const t = action!; setAction(null); void runAction(t, 'block'); }}
          testID="action-block"
        />
        <SheetRow icon="trash-outline" label="Delete conversation" destructive onPress={() => { const t = action!; setAction(null); void runAction(t, 'delete'); }} testID="action-delete" />
      </Sheet>

      <GroupSheet
        visible={!!groupEdit}
        group={groupEdit?.group ?? null}
        order={(groups?.length ?? 0) + 1}
        onClose={() => setGroupEdit(null)}
        onSaved={(id) => {
          setGroupEdit(null);
          setTab(id ? (`group:${id}` as InboxTab) : 'personal');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  filterBar: { flexDirection: 'row', alignItems: 'center', minHeight: 50, borderBottomWidth: StyleSheet.hairlineWidth, paddingLeft: 16 },
  unreadBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  unreadChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 34, borderRadius: 17, borderWidth: 1 },
  cardWrap: { marginHorizontal: 12, marginBottom: CARD_GAP },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center' },
  rowBody: { flex: 1, marginLeft: 12, justifyContent: 'center' },
  rowTop: { flexDirection: 'row', alignItems: 'center', minHeight: 24 },
  name: { flex: 1, fontSize: 16, marginRight: 8 },
  preview: { flex: 1, fontSize: 14, marginRight: 6 },
  undo: { position: 'absolute', left: 12, right: 92, bottom: 22, borderRadius: 14, paddingLeft: 16, paddingRight: 8, minHeight: 52, flexDirection: 'row', alignItems: 'center' },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
});
