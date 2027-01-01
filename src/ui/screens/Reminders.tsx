import { useNavigation } from '@react-navigation/native';
import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { smsAvailable } from '../../db/native';
import { listReminders, setReminderNotify, setReminderStatus, type ReminderRow } from '../../db/repo';
import { Empty, IconButton, Ionicons, Notice, TopBar, type IconName } from '../components';
import { errorText, info, toast } from '../dialogs';
import { dueLabel, formatPaise, masked, REMINDER_COLORS, REMINDER_ICONS, REMINDER_LABELS, stamp, time12, TRAVEL_KINDS } from '../format';
import { SyncBanner } from '../SyncBanner';
import { useTheme } from '../theme';

type Segment = 'upcoming' | 'past' | 'done';
const SEGMENTS: { id: Segment; label: string }[] = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'past', label: 'Past' },
  { id: 'done', label: 'Done' },
];

const RECENT = 30 * 86_400_000;

export function splitReminders(rows: ReminderRow[], now = Date.now()): Record<Segment, ReminderRow[]> {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const out: Record<Segment, ReminderRow[]> = { upcoming: [], past: [], done: [] };
  for (const r of rows) {
    if (r.status) out.done.push(r);
    else if (r.due_at != null ? r.due_at >= today.getTime() : r.created_at >= now - RECENT) out.upcoming.push(r);
    else out.past.push(r);
  }
  out.past.sort((a, b) => (b.due_at ?? b.created_at) - (a.due_at ?? a.created_at));
  out.done.sort((a, b) => (b.due_at ?? b.created_at) - (a.due_at ?? a.created_at));
  return out;
}

function boxHeader(r: ReminderRow): string {
  if (TRAVEL_KINDS.includes(r.kind)) return 'Departure';
  if (r.kind === 'appointment') return 'Scheduled for';
  return 'Due on';
}

function ReminderCard({ r, onOpen }: { r: ReminderRow; onOpen: () => void }) {
  const { colors } = useTheme();
  const tint = REMINDER_COLORS[r.kind] ?? colors.primary;
  const title = r.account_key && r.last ? `${masked(r.last)} ${r.issuer_name ?? ''}`.trim() : r.title;
  const timed = TRAVEL_KINDS.includes(r.kind) || r.kind === 'appointment';
  const notifyOn = r.notify_at != null && r.notify_at > Date.now();

  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      if (msg) toast(msg);
    } catch (e) {
      info('Could not update reminder', errorText(e));
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]} testID={`reminder-${r.key}`}>
      <Pressable
        onPress={onOpen}
        style={styles.cardMain}
        accessibilityRole="button"
        accessibilityLabel={`${REMINDER_LABELS[r.kind]}: ${title}${r.amount_paise != null ? `, ${formatPaise(r.amount_paise)}` : ''}${r.due_at ? `, ${boxHeader(r)} ${dueLabel(r.due_at)}` : ''}. Opens the message.`}
      >
        <View style={[styles.icon, { backgroundColor: `${tint}1F` }]}>
          <Ionicons name={REMINDER_ICONS[r.kind] as IconName} size={22} color={tint} />
        </View>
        <View style={{ flex: 1, marginHorizontal: 12 }}>
          <View style={[styles.kindChip, { backgroundColor: tint }]}>
            <Text style={styles.kindText}>{r.kind === 'other' ? r.title.slice(0, 24) : REMINDER_LABELS[r.kind]}</Text>
          </View>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginTop: 6 }} numberOfLines={2}>{title}</Text>
          {r.amount_paise != null ? <Text style={{ color: colors.textMuted, marginTop: 2 }}>{formatPaise(r.amount_paise)}</Text> : null}
        </View>
        <View style={[styles.due, { borderColor: colors.border }]}>
          <Text style={[styles.dueHead, { backgroundColor: r.due_at && r.due_at < Date.now() && !r.status ? colors.danger : tint }]}>{boxHeader(r)}</Text>
          <Text style={[styles.dueDate, { color: colors.text }]}>{r.due_at ? dueLabel(r.due_at) : 'No date'}</Text>
          {r.due_at && timed ? <Text style={[styles.dueTime, { color: colors.textMuted }]}>{time12(r.due_at).toLowerCase()}</Text> : null}
        </View>
      </Pressable>
      <View style={[styles.actions, { borderTopColor: colors.border }]}>
        {r.status ? (
          <Pressable onPress={() => void act(() => setReminderStatus(r.key, null), 'Moved back')} style={styles.action} accessibilityRole="button" accessibilityLabel="Undo" testID={`reminder-${r.key}-undo`}>
            <Ionicons name="arrow-undo-outline" size={18} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>{r.status === 'done' ? 'Done · Undo' : 'Dismissed · Undo'}</Text>
          </Pressable>
        ) : (
          <>
            {r.due_at && r.due_at > Date.now() ? (
              <IconButton
                icon={notifyOn ? 'notifications' : 'notifications-outline'}
                label={notifyOn ? `Notification set for ${stamp(r.notify_at!)}. Tap to cancel` : 'Notify me before it is due'}
                color={notifyOn ? colors.primary : colors.textMuted}
                testID={`reminder-${r.key}-notify`}
                onPress={() => {
                  if (!smsAvailable()) {
                    info('Android only', 'Notifications are available only in the Android app.');
                    return;
                  }
                  void act(async () => {
                    const at = await setReminderNotify(r, !notifyOn);
                    toast(!notifyOn ? (at ? `Will notify ${stamp(at)}` : 'Too late to notify') : 'Notification cancelled');
                  });
                }}
              />
            ) : null}
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => void act(() => setReminderStatus(r.key, 'dismissed'), 'Dismissed')} style={styles.action} accessibilityRole="button" accessibilityLabel="Dismiss" testID={`reminder-${r.key}-dismiss`}>
              <Text style={[styles.actionText, { color: colors.textMuted }]}>Dismiss</Text>
            </Pressable>
            <Pressable onPress={() => void act(() => setReminderStatus(r.key, 'done'), 'Marked done')} style={styles.action} accessibilityRole="button" accessibilityLabel="Mark done" testID={`reminder-${r.key}-done`}>
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.primary} />
              <Text style={[styles.actionText, { color: colors.primary }]}>Done</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

export function RemindersScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const [segment, setSegment] = useState<Segment>('upcoming');
  const { data: rows } = useLive(listReminders, [], ['reminders', 'money']);
  const split = useMemo(() => splitReminders(rows ?? []), [rows]);
  const list = split[segment];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-reminders">
      <TopBar title="Reminders" />
      <View style={[styles.segments, { backgroundColor: colors.surface, borderBottomColor: colors.border }]} accessibilityRole="tablist">
        {SEGMENTS.map((s) => {
          const active = s.id === segment;
          return (
            <Pressable
              key={s.id}
              onPress={() => setSegment(s.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${s.label}, ${split[s.id].length}`}
              testID={`reminders-${s.id}`}
              style={styles.segment}
            >
              <Text style={{ color: active ? colors.primary : colors.textMuted, fontWeight: '700' }}>
                {s.label} {split[s.id].length ? `(${split[s.id].length})` : ''}
              </Text>
              <View style={[styles.segLine, { backgroundColor: active ? colors.primary : 'transparent' }]} />
            </Pressable>
          );
        })}
      </View>
      <SyncBanner />
      {!smsAvailable() ? <Notice icon="logo-android" text="Reminder notifications are available only in the Android app." testID="reminders-android-only" /> : null}
      <FlatList
        data={list}
        keyExtractor={(r) => r.key}
        renderItem={({ item }) => (
          <ReminderCard r={item} onOpen={() => item.thread_key && nav.navigate('Thread', { key: item.thread_key })} />
        )}
        contentContainerStyle={{ padding: 12, paddingBottom: 32, flexGrow: 1 }}
        ListEmptyComponent={
          <Empty
            icon="notifications-outline"
            title={segment === 'upcoming' ? 'Nothing coming up' : segment === 'past' ? 'No past reminders' : 'Nothing done yet'}
            body={segment === 'upcoming' ? 'Bills, EMIs, recharges and trips found in your messages show up here.' : undefined}
            testID="reminders-empty"
          />
        }
        testID="reminder-list"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  segments: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  segment: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'flex-end' },
  segLine: { height: 3, alignSelf: 'stretch', marginHorizontal: 16, marginTop: 10, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  card: { borderRadius: 8, marginBottom: 12, elevation: 2, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  cardMain: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  kindChip: { alignSelf: 'flex-start', borderRadius: 3, paddingHorizontal: 6, paddingVertical: 2 },
  kindText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  due: { borderWidth: 1, borderRadius: 4, minWidth: 96, alignItems: 'center', overflow: 'hidden', paddingBottom: 6 },
  dueHead: { color: '#fff', fontSize: 11, alignSelf: 'stretch', textAlign: 'center', paddingVertical: 2, marginBottom: 4 },
  dueDate: { fontSize: 13, fontWeight: '600', paddingHorizontal: 6 },
  dueTime: { fontSize: 12, marginTop: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 6 },
  action: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12 },
  actionText: { fontWeight: '700', marginLeft: 4 },
});
