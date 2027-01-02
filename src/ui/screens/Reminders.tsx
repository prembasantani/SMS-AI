import { useNavigation } from '@react-navigation/native';
import React, { memo, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { smsAvailable } from '../../db/native';
import { listReminders, setReminderNotify, setReminderStatus, type ReminderRow } from '../../db/repo';
import { Empty, IconButton, Ionicons, Notice, TopBar, useCardStyle, type IconName } from '../components';
import { errorText, info, toast } from '../dialogs';
import { dueLabel, formatPaise, masked, REMINDER_COLORS, REMINDER_ICONS, REMINDER_LABELS, stamp, time12, TRAVEL_KINDS } from '../format';
import { EnterView, NATIVE, PressableScale, useEntranceGate } from '../motion';
import { SyncBanner } from '../SyncBanner';
import { SlidingTabs } from '../Tabs';
import { useTheme } from '../theme';
import { onColor } from '../themes';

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

/** Springy list update when a card leaves: the cards below glide up into its place. */
function glide(): void {
  LayoutAnimation.configureNext({
    duration: 260,
    update: { type: LayoutAnimation.Types.spring, springDamping: 0.82 },
    delete: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity, duration: 160 },
  });
}

const ReminderCard = memo(function ReminderCard({ r, onOpen, enter, index }: { r: ReminderRow; onOpen: (r: ReminderRow) => void; enter: boolean; index: number }) {
  const { colors, radii, reduceMotion, fonts } = useTheme();
  const cardStyle = useCardStyle();
  // 0 = idle; Done fills green and pops a check, then the card flies out and the list closes the gap
  const done = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(0)).current;
  const [leaving, setLeaving] = useState<null | 'done' | 'dismissed'>(null);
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

  const finish = (status: 'done' | 'dismissed') => {
    if (leaving) return;
    if (reduceMotion) {
      glide();
      void act(() => setReminderStatus(r.key, status), status === 'done' ? 'Marked done' : 'Dismissed');
      return;
    }
    setLeaving(status);
    const fly = Animated.timing(out, { toValue: 1, duration: 240, easing: Easing.in(Easing.cubic), useNativeDriver: NATIVE });
    const seq =
      status === 'done'
        ? Animated.sequence([Animated.spring(done, { toValue: 1, useNativeDriver: NATIVE, damping: 9, stiffness: 260, mass: 0.7 }), Animated.delay(260), fly])
        : Animated.sequence([Animated.delay(60), fly]);
    seq.start(() => {
      glide();
      setReminderStatus(r.key, status).then(
        () => toast(status === 'done' ? 'Marked done' : 'Dismissed'),
        (e) => {
          // put the card back if the write failed
          out.setValue(0);
          done.setValue(0);
          setLeaving(null);
          info('Could not update reminder', errorText(e));
        },
      );
    });
  };

  const flyX = out.interpolate({ inputRange: [0, 1], outputRange: [0, leaving === 'dismissed' ? -420 : 420] });

  return (
    <EnterView index={index} enabled={enter}>
    <Animated.View
      style={[styles.card, cardStyle, { opacity: out.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ translateX: flyX }, { scale: out.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }) }] }]}
      testID={`reminder-${r.key}`}
    >
      <View style={[styles.stripe, { backgroundColor: tint }]} />
      <Pressable
        onPress={() => onOpen(r)}
        style={styles.cardMain}
        accessibilityRole="button"
        accessibilityLabel={`${REMINDER_LABELS[r.kind]}: ${title}${r.amount_paise != null ? `, ${formatPaise(r.amount_paise)}` : ''}${r.due_at ? `, ${boxHeader(r)} ${dueLabel(r.due_at)}` : ''}. Opens the message.`}
      >
        <View style={[styles.icon, { backgroundColor: `${tint}1F`, borderRadius: radii.avatar === 'circle' ? 20 : 12 }]}>
          <Ionicons name={REMINDER_ICONS[r.kind] as IconName} size={22} color={tint} />
        </View>
        <View style={{ flex: 1, marginHorizontal: 12 }}>
          <View style={[styles.kindChip, { backgroundColor: tint }]}>
            <Text style={[styles.kindText, { color: onColor(tint) }]}>{r.kind === 'other' ? r.title.slice(0, 24) : REMINDER_LABELS[r.kind]}</Text>
          </View>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginTop: 6 }} numberOfLines={2}>{title}</Text>
          {r.amount_paise != null ? <Text style={[fonts.heading, { color: colors.text, marginTop: 3, fontSize: 15, letterSpacing: 0 }]}>{formatPaise(r.amount_paise)}</Text> : null}
        </View>
        <View style={[styles.due, { borderColor: colors.border, borderRadius: Math.min(radii.chip, 10) }]}>
          <Text style={[styles.dueHead, { backgroundColor: r.due_at && r.due_at < Date.now() && !r.status ? colors.danger : tint, color: onColor(r.due_at && r.due_at < Date.now() && !r.status ? colors.danger : tint) }]}>{boxHeader(r)}</Text>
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
            <PressableScale
              onPress={() => finish('dismissed')}
              style={[styles.action, { backgroundColor: colors.surfaceAlt, borderRadius: radii.button }]}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              testID={`reminder-${r.key}-dismiss`}
            >
              <Ionicons name="close" size={17} color={colors.textMuted} />
              <Text style={[styles.actionText, { color: colors.textMuted }]}>Dismiss</Text>
            </PressableScale>
            <PressableScale
              onPress={() => finish('done')}
              style={[styles.action, { backgroundColor: colors.successSoft, borderRadius: radii.button, marginLeft: 8, overflow: 'hidden' }]}
              accessibilityRole="button"
              accessibilityLabel="Mark done"
              testID={`reminder-${r.key}-done`}
            >
              {/* solid green fill that fades in on tap */}
              <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.success, opacity: done }]} />
              <View>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.success} />
                <Animated.View style={[StyleSheet.absoluteFill, { opacity: done, transform: [{ scale: done.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) }] }]}>
                  <Ionicons name="checkmark-circle" size={18} color={colors.onSuccess} />
                </Animated.View>
              </View>
              <Text style={[styles.actionText, { color: leaving === 'done' ? colors.onSuccess : colors.success }]}>Done</Text>
            </PressableScale>
          </>
        )}
      </View>
    </Animated.View>
    </EnterView>
  );
});

export function RemindersScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const [segment, setSegment] = useState<Segment>('upcoming');
  const { data: rows } = useLive(listReminders, [], ['reminders', 'money']);
  const split = useMemo(() => splitReminders(rows ?? []), [rows]);
  const list = split[segment];
  const gate = useEntranceGate(segment);
  const onOpen = React.useCallback(
    (r: ReminderRow) =>
      r.thread_key &&
      nav.navigate('Thread', {
        key: r.thread_key,
        highlightMessageId: r.message_id ?? undefined,
      }),
    [nav],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-reminders">
      <TopBar title="Reminders" />
      <View style={{ backgroundColor: colors.header }}>
        <SlidingTabs
          items={SEGMENTS.map((x) => ({ key: x.id, label: x.label, badge: x.id === 'upcoming' ? split[x.id].length : 0, testID: `reminders-${x.id}`, accessibilityLabel: `${x.label}, ${split[x.id].length}` }))}
          value={segment}
          onChange={(k) => setSegment(k as Segment)}
          testID="reminder-segments"
        />
      </View>
      <SyncBanner />
      {!smsAvailable() ? <Notice icon="logo-android" text="Reminder notifications are available only in the Android app." testID="reminders-android-only" /> : null}
      <FlatList
        data={list}
        keyExtractor={(r) => r.key}
        renderItem={({ item, index }) => <ReminderCard r={item} onOpen={onOpen} enter={gate(index)} index={index} />}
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
  card: { marginBottom: 12, overflow: 'hidden' },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  cardMain: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  kindChip: { alignSelf: 'flex-start', borderRadius: 3, paddingHorizontal: 6, paddingVertical: 2 },
  kindText: { fontSize: 11, fontWeight: '700' },
  due: { borderWidth: 1, borderRadius: 4, minWidth: 96, alignItems: 'center', overflow: 'hidden', paddingBottom: 6 },
  dueHead: { fontSize: 11, alignSelf: 'stretch', textAlign: 'center', paddingVertical: 2, marginBottom: 4 },
  dueDate: { fontSize: 13, fontWeight: '600', paddingHorizontal: 6 },
  dueTime: { fontSize: 12, marginTop: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, paddingVertical: 8 },
  action: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 14 },
  actionText: { fontWeight: '700', marginLeft: 4 },
});
