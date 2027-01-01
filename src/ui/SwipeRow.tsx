/**
 * Horizontal swipe actions on a list row, with PanResponder so no gesture library is needed. It only claims
 * a touch that is clearly horizontal (|dx| > 14 and twice |dy|), so vertical scrolling of the list wins
 * otherwise. The row moves with setValue and springs back on the native driver. Screen readers get the
 * same actions through accessibilityActions.
 */
import React, { memo, useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Ionicons, type IconName } from './components';
import type { SwipeAction } from './data';
import { NATIVE } from './motion';
import { useTheme } from './theme';
import { onColor } from './themes';

export const SWIPE_META: Record<SwipeAction, { label: string; icon: IconName }> = {
  delete: { label: 'Delete', icon: 'trash-outline' },
  read: { label: 'Mark as read', icon: 'checkmark-done-outline' },
  archive: { label: 'Archive', icon: 'archive-outline' },
  block: { label: 'Block', icon: 'ban-outline' },
  none: { label: 'None', icon: 'remove-outline' },
};

const THRESHOLD = 84;

export interface SwipeConfig {
  /** action when the row is swiped to the left */
  left: SwipeAction;
  /** action when the row is swiped to the right */
  right: SwipeAction;
}

export const SwipeRow = memo(function SwipeRow({
  config,
  onAction,
  children,
  style,
  radius = 0,
}: {
  config: SwipeConfig;
  onAction: (action: SwipeAction) => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
}) {
  const { colors } = useTheme();
  const tx = useRef(new Animated.Value(0)).current;
  const cfg = useRef(config);
  cfg.current = config;
  const act = useRef(onAction);
  act.current = onAction;

  const colorOf = (a: SwipeAction) => (a === 'delete' || a === 'block' ? colors.danger : a === 'read' ? colors.success : colors.primary);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => {
          if (Math.abs(g.dx) < 14 || Math.abs(g.dx) < Math.abs(g.dy) * 2) return false;
          return g.dx > 0 ? cfg.current.right !== 'none' : cfg.current.left !== 'none';
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => {
          const allowed = g.dx > 0 ? cfg.current.right !== 'none' : cfg.current.left !== 'none';
          if (!allowed) return tx.setValue(0);
          const d = Math.abs(g.dx);
          // rubber band past the threshold
          const eased = d <= THRESHOLD ? d : THRESHOLD + (d - THRESHOLD) * 0.35;
          tx.setValue(Math.sign(g.dx) * eased);
        },
        onPanResponderRelease: (_, g) => {
          const fired = Math.abs(g.dx) >= THRESHOLD || (Math.abs(g.dx) > 40 && Math.abs(g.vx) > 0.9);
          Animated.spring(tx, { toValue: 0, useNativeDriver: NATIVE, damping: 18, stiffness: 260 }).start();
          if (fired) act.current(g.dx > 0 ? cfg.current.right : cfg.current.left);
        },
        onPanResponderTerminate: () => Animated.spring(tx, { toValue: 0, useNativeDriver: NATIVE }).start(),
      }),
    [tx],
  );

  const rightAct = config.right;
  const leftAct = config.left;
  const actions = [rightAct, leftAct]
    .filter((a, i, all) => a !== 'none' && all.indexOf(a) === i)
    .map((a) => ({ name: a, label: SWIPE_META[a].label }));

  return (
    <View style={style}>
      {/* revealed behind the row: right-swipe action on the left edge, left-swipe action on the right edge */}
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
        {rightAct !== 'none' ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.under,
              { backgroundColor: colorOf(rightAct), justifyContent: 'flex-start', opacity: tx.interpolate({ inputRange: [0, 1, 400], outputRange: [0, 1, 1], extrapolate: 'clamp' }) },
            ]}
          >
            <Animated.View style={{ transform: [{ scale: tx.interpolate({ inputRange: [0, THRESHOLD, THRESHOLD + 20], outputRange: [0.6, 1, 1.15], extrapolate: 'clamp' }) }] }}>
              <Ionicons name={SWIPE_META[rightAct].icon} size={24} color={onColor(colorOf(rightAct))} />
            </Animated.View>
          </Animated.View>
        ) : null}
        {leftAct !== 'none' ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.under,
              { backgroundColor: colorOf(leftAct), justifyContent: 'flex-end', opacity: tx.interpolate({ inputRange: [-400, -1, 0], outputRange: [1, 1, 0], extrapolate: 'clamp' }) },
            ]}
          >
            <Animated.View style={{ transform: [{ scale: tx.interpolate({ inputRange: [-THRESHOLD - 20, -THRESHOLD, 0], outputRange: [1.15, 1, 0.6], extrapolate: 'clamp' }) }] }}>
              <Ionicons name={SWIPE_META[leftAct].icon} size={24} color={onColor(colorOf(leftAct))} />
            </Animated.View>
          </Animated.View>
        ) : null}
      </View>
      <Animated.View
        {...pan.panHandlers}
        style={{ transform: [{ translateX: tx }] }}
        accessibilityActions={actions}
        onAccessibilityAction={(e) => act.current(e.nativeEvent.actionName as SwipeAction)}
      >
        {children}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  under: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 26 },
});
