import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, IconButton, Sheet } from './components';
import { useTheme } from './theme';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function startOfDay(ms: number): Date {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Pure offline calendar date picker (disables future dates). Preserves the entry's current time
 * when picking a new date, clamping to `now` if the chosen day is today.
 */
export function CalendarPickerSheet({
  visible,
  value,
  maxDate,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: number;
  maxDate?: number;
  onSelect: (nextMs: number) => void;
  onClose: () => void;
}) {
  const { colors, fonts, radii } = useTheme();
  const cap = maxDate ?? Date.now();
  const cur = new Date(value);
  const [viewYear, setViewYear] = useState(cur.getFullYear());
  const [viewMonth, setViewMonth] = useState(cur.getMonth());

  // Sync month header when opening on a different value
  React.useEffect(() => {
    if (!visible) return;
    const d = new Date(value);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  }, [visible, value]);

  const todayStart = startOfDay(cap).getTime();
  const selectedStart = startOfDay(value).getTime();

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startPad = first.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: Array<{ day: number | null; ms: number }> = [];
    for (let i = 0; i < startPad; i++) list.push({ day: null, ms: 0 });
    for (let d = 1; d <= daysInMonth; d++) {
      const ms = new Date(viewYear, viewMonth, d, 0, 0, 0, 0).getTime();
      list.push({ day: d, ms });
    }
    return list;
  }, [viewYear, viewMonth]);

  const canNextMonth = new Date(viewYear, viewMonth + 1, 1).getTime() <= todayStart;

  const pickDay = (dayMs: number) => {
    const base = new Date(value);
    const picked = new Date(dayMs);
    picked.setHours(base.getHours(), base.getMinutes(), 0, 0);
    onSelect(Math.min(cap, picked.getTime()));
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Pick date" testID="calendar-picker">
      <View style={styles.wrap}>
        <View style={styles.monthBar}>
          <IconButton
            icon="chevron-back"
            label="Previous month"
            testID="calendar-prev"
            onPress={() => {
              if (viewMonth === 0) {
                setViewYear((y) => y - 1);
                setViewMonth(11);
              } else setViewMonth((m) => m - 1);
            }}
          />
          <Text style={[fonts.heading, { color: colors.text, fontSize: 16, letterSpacing: 0 }]}>
            {MONTHS[viewMonth]} {viewYear}
          </Text>
          <IconButton
            icon="chevron-forward"
            label="Next month"
            testID="calendar-next"
            disabled={!canNextMonth}
            onPress={() => {
              if (!canNextMonth) return;
              if (viewMonth === 11) {
                setViewYear((y) => y + 1);
                setViewMonth(0);
              } else setViewMonth((m) => m + 1);
            }}
          />
        </View>
        <View style={styles.grid}>
          {WEEKDAYS.map((w) => (
            <View key={w} style={styles.cell}>
              <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>{w}</Text>
            </View>
          ))}
          {cells.map((c, i) => {
            if (c.day == null) return <View key={`e-${i}`} style={styles.cell} />;
            const isFuture = c.ms > todayStart;
            const isSelected = c.ms === selectedStart;
            const isToday = c.ms === todayStart;
            return (
              <View key={c.ms} style={styles.cell}>
                <Pressable
                  disabled={isFuture}
                  onPress={() => pickDay(c.ms)}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.day} ${MONTHS[viewMonth]} ${viewYear}${isFuture ? ', future date disabled' : ''}`}
                  accessibilityState={{ selected: isSelected, disabled: isFuture }}
                  testID={`cal-day-${c.day}`}
                  style={[
                    styles.dayBtn,
                    { borderRadius: Math.min(radii.chip, 18) },
                    isSelected && { backgroundColor: colors.primary },
                    !isSelected && isToday && { borderWidth: 1.5, borderColor: colors.primary },
                  ]}
                >
                  <Text
                    style={{
                      color: isSelected ? colors.onPrimary : isFuture ? colors.border : colors.text,
                      fontWeight: isSelected || isToday ? '800' : '500',
                      fontSize: 14,
                    }}
                  >
                    {c.day}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>
        <View style={styles.quickRow}>
          <Button
            title="Today"
            variant="tonal"
            compact
            onPress={() => pickDay(todayStart)}
            style={{ flex: 1 }}
            testID="calendar-today"
          />
          <Button
            title="Yesterday"
            variant="outline"
            compact
            onPress={() => pickDay(todayStart - 86_400_000)}
            style={{ flex: 1 }}
            testID="calendar-yesterday"
          />
        </View>
      </View>
    </Sheet>
  );
}

/**
 * Pure offline 12-hour time picker (disables future times when the selected date is today).
 */
export function TimePickerSheet({
  visible,
  value,
  maxDate,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: number;
  maxDate?: number;
  onSelect: (nextMs: number) => void;
  onClose: () => void;
}) {
  const { colors, fonts, radii } = useTheme();
  const cap = maxDate ?? Date.now();
  const [hour12, setHour12] = useState(12);
  const [minute, setMinute] = useState(0);
  const [pm, setPm] = useState(false);

  React.useEffect(() => {
    if (!visible) return;
    const d = new Date(value);
    const h24 = d.getHours();
    setPm(h24 >= 12);
    setHour12(h24 % 12 === 0 ? 12 : h24 % 12);
    setMinute(d.getMinutes());
  }, [visible, value]);

  const candidateMs = useMemo(() => {
    const d = new Date(value);
    const h24 = pm ? (hour12 === 12 ? 12 : hour12 + 12) : hour12 === 12 ? 0 : hour12;
    d.setHours(h24, minute, 0, 0);
    return d.getTime();
  }, [value, hour12, minute, pm]);

  const isFuture = candidateMs > cap + 59_000;
  const pad2 = (n: number) => String(n).padStart(2, '0');

  return (
    <Sheet visible={visible} onClose={onClose} title="Pick time" testID="time-picker">
      <View style={styles.wrap}>
        <View style={[styles.timeDisplay, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          <View style={styles.stepper}>
            <IconButton icon="chevron-up" label="Next hour" onPress={() => setHour12((h) => (h === 12 ? 1 : h + 1))} testID="time-hour-up" />
            <Text style={[fonts.display, { color: colors.text, fontSize: 32, minWidth: 52, textAlign: 'center' }]}>{pad2(hour12)}</Text>
            <IconButton icon="chevron-down" label="Previous hour" onPress={() => setHour12((h) => (h === 1 ? 12 : h - 1))} testID="time-hour-down" />
          </View>
          <Text style={[fonts.display, { color: colors.textMuted, fontSize: 30, marginHorizontal: 4 }]}>:</Text>
          <View style={styles.stepper}>
            <IconButton icon="chevron-up" label="Next minute" onPress={() => setMinute((m) => (m + 1) % 60)} testID="time-min-up" />
            <Text style={[fonts.display, { color: colors.text, fontSize: 32, minWidth: 52, textAlign: 'center' }]}>{pad2(minute)}</Text>
            <IconButton icon="chevron-down" label="Previous minute" onPress={() => setMinute((m) => (m + 59) % 60)} testID="time-min-down" />
          </View>
          <View style={{ marginLeft: 12, gap: 6 }}>
            <Pressable
              onPress={() => setPm(false)}
              accessibilityRole="radio"
              accessibilityState={{ selected: !pm }}
              testID="time-am"
              style={[styles.ampm, { borderRadius: radii.chip, backgroundColor: !pm ? colors.primary : colors.surface, borderColor: !pm ? colors.primary : colors.border }]}
            >
              <Text style={{ color: !pm ? colors.onPrimary : colors.text, fontWeight: '800', fontSize: 13 }}>AM</Text>
            </Pressable>
            <Pressable
              onPress={() => setPm(true)}
              accessibilityRole="radio"
              accessibilityState={{ selected: pm }}
              testID="time-pm"
              style={[styles.ampm, { borderRadius: radii.chip, backgroundColor: pm ? colors.primary : colors.surface, borderColor: pm ? colors.primary : colors.border }]}
            >
              <Text style={{ color: pm ? colors.onPrimary : colors.text, fontWeight: '800', fontSize: 13 }}>PM</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.quickRow}>
          {[0, 15, 30, 45].map((m) => (
            <Button
              key={m}
              title={`:${pad2(m)}`}
              variant={minute === m ? 'tonal' : 'outline'}
              compact
              onPress={() => setMinute(m)}
              style={{ flex: 1 }}
              testID={`time-quick-${m}`}
            />
          ))}
        </View>
        {isFuture ? (
          <Text style={{ color: colors.danger, fontSize: 12, marginTop: 10, textAlign: 'center' }}>
            Future time is not allowed. Choose an earlier time or date.
          </Text>
        ) : null}
        <Button
          title="Set time"
          icon="checkmark"
          disabled={isFuture}
          style={{ marginTop: 14 }}
          testID="time-save"
          onPress={() => {
            onSelect(Math.min(cap, candidateMs));
            onClose();
          }}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingBottom: 8 },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', alignItems: 'center', justifyContent: 'center', paddingVertical: 3 },
  dayBtn: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  quickRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  timeDisplay: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingHorizontal: 14 },
  stepper: { alignItems: 'center' },
  ampm: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, alignItems: 'center' },
});
