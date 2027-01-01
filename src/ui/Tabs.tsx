import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type LayoutRectangle } from 'react-native';

import { Ionicons, type IconName } from './components';
import { NATIVE } from './motion';
import { useTheme } from './theme';

export interface TabItem {
  key: string;
  label: string;
  badge?: number;
  icon?: IconName;
  color?: string;
  testID?: string;
  accessibilityLabel?: string;
}

const BASE = 100;

/**
 * Tab row with an indicator that slides and stretches to the selected tab. Bar style moves on the native
 * driver (translate + scaleX); the pill style animates its width too, so it runs on the JS driver (one view).
 * Scrollable rows keep the selected tab in view.
 */
export function SlidingTabs({
  items,
  value,
  onChange,
  onLongPress,
  trailing,
  scrollable,
  testID,
}: {
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
  onLongPress?: (key: string) => void;
  trailing?: React.ReactNode;
  scrollable?: boolean;
  testID?: string;
}) {
  const { colors, deco, reduceMotion, fonts } = useTheme();
  const pill = deco.tabIndicator === 'pill';
  const [layouts, setLayouts] = useState<Record<string, LayoutRectangle>>({});
  // fresh values when the indicator style changes: a value moved to the native driver cannot go back to JS
  const { x, w, placed } = useMemo(() => ({ x: new Animated.Value(0), w: new Animated.Value(0), placed: { current: false } }), [pill]);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const driver = pill ? false : NATIVE;

  const target = layouts[value];
  useEffect(() => {
    if (!target) return;
    const tx = target.x + (pill ? 0 : 12);
    const tw = Math.max(8, target.width - (pill ? 0 : 24));
    if (!placed.current || reduceMotion) {
      x.setValue(tx);
      w.setValue(tw);
      placed.current = true;
    } else {
      Animated.parallel([
        Animated.spring(x, { toValue: tx, useNativeDriver: driver, damping: 20, stiffness: 240, mass: 0.9 }),
        Animated.spring(w, { toValue: tw, useNativeDriver: driver, damping: 20, stiffness: 240, mass: 0.9 }),
      ]).start();
    }
    if (scrollable) scroll.current?.scrollTo({ x: Math.max(0, target.x - 48), animated: !reduceMotion });
  }, [target?.x, target?.width, pill, reduceMotion, scrollable, driver, x, w]); // eslint-disable-line react-hooks/exhaustive-deps

  const indicator = target ? (
    pill ? (
      <Animated.View
        pointerEvents="none"
        style={[styles.pill, { backgroundColor: colors.primarySoft, width: w, transform: [{ translateX: x }] }]}
      />
    ) : (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bar,
          {
            backgroundColor: colors.primary,
            width: BASE,
            transform: [{ translateX: Animated.add(x, Animated.multiply(Animated.add(w, -BASE), 0.5)) }, { scaleX: Animated.divide(w, BASE) }],
          },
        ]}
      />
    )
  ) : null;

  const row = (
    <View style={[styles.row, !scrollable && { flex: 1 }]}>
      {indicator}
      {items.map((it) => {
        const active = it.key === value;
        const tint = active ? colors.primary : colors.textMuted;
        return (
          <Pressable
            key={it.key}
            onPress={() => onChange(it.key)}
            onLongPress={onLongPress ? () => onLongPress(it.key) : undefined}
            onLayout={(e) => {
              const l = e.nativeEvent.layout;
              setLayouts((cur) => (cur[it.key]?.x === l.x && cur[it.key]?.width === l.width ? cur : { ...cur, [it.key]: l }));
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={it.accessibilityLabel ?? `${it.label}${it.badge ? `, ${it.badge} unread` : ''}`}
            testID={it.testID}
            style={[styles.tab, !scrollable && { flex: 1, justifyContent: 'center' }, pill && { marginHorizontal: 2 }]}
          >
            {it.icon ? <Ionicons name={it.icon} size={16} color={it.color ?? tint} style={{ marginRight: 6 }} /> : null}
            <Text style={[active ? fonts.heading : { fontWeight: '600' }, { color: active ? colors.text : colors.textMuted, fontSize: 14, letterSpacing: 0 }]} numberOfLines={1}>
              {it.label}
            </Text>
            {it.badge ? (
              <View style={[styles.badge, { backgroundColor: active ? colors.accent : colors.surfaceAlt }]}>
                <Text style={{ color: active ? colors.onAccent : colors.textMuted, fontSize: 11, fontWeight: '800' }}>{it.badge > 99 ? '99+' : it.badge}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {trailing}
    </View>
  );

  return (
    <View style={[styles.wrap, { borderBottomColor: colors.border }]} accessibilityRole="tablist" testID={testID}>
      {scrollable ? (
        <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8 }}>
          {row}
        </ScrollView>
      ) : (
        row
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 50 },
  tab: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 14 },
  bar: { position: 'absolute', left: 0, bottom: 0, height: 3, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  pill: { position: 'absolute', left: 0, top: 7, bottom: 7, borderRadius: 18 },
  badge: { minWidth: 20, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
});
