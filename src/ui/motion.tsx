/**
 * Motion primitives on RN Animated with the native driver (transform and opacity only, so the JS thread
 * stays free while lists scroll). Everything checks Reduce motion through the theme context.
 */
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from './theme';

/** The web has no native animation module; RN-web runs the same animations in JS without a warning. */
export const NATIVE = Platform.OS !== 'web';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type PressableScaleProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  /** style while pressed (e.g. a background tint) */
  pressedStyle?: StyleProp<ViewStyle>;
  /** overrides the theme's press scale */
  scaleTo?: number;
};

/** Pressable that springs down a little while pressed. */
export const PressableScale = memo(function PressableScale({ style, pressedStyle, scaleTo, onPressIn, onPressOut, children, ...rest }: PressableScaleProps) {
  const { motion, reduceMotion } = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  // Animated only reads array/object styles, so track "pressed" in state instead of a style function
  const [pressed, setPressed] = useState(false);
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, useNativeDriver: NATIVE, damping: 20, stiffness: 420, mass: 0.6 }).start();
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        if (pressedStyle) setPressed(true);
        if (!reduceMotion) to(scaleTo ?? motion.pressScale);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (pressedStyle) setPressed(false);
        if (!reduceMotion) to(1);
        onPressOut?.(e);
      }}
      style={[style, pressed && pressedStyle, { transform: [{ scale }] }]}
    >
      {children}
    </AnimatedPressable>
  );
});

/**
 * Fades and slides its child in once, on mount. `index` staggers items of a list; pass `enabled={false}` for
 * rows that mount later while scrolling, so only the first screen animates.
 */
export function EnterView({ index = 0, enabled = true, children, style, from = 14, testID }: { index?: number; enabled?: boolean; children: React.ReactNode; style?: StyleProp<ViewStyle>; from?: number; testID?: string }) {
  const { motion, reduceMotion } = useTheme();
  // Decided once, on mount. Dropping the animated style on a later render would freeze a half-faded row
  // on Android, because the native view keeps the last opacity it was given.
  const animate = useRef(enabled && !reduceMotion).current;
  const v = useRef(new Animated.Value(animate ? 0 : 1)).current;
  useEffect(() => {
    if (!animate) return;
    Animated.timing(v, {
      toValue: 1,
      duration: motion.enterMs,
      delay: Math.min(index, 10) * motion.stagger,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: NATIVE,
    }).start();
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!animate) return <Animated.View style={style} testID={testID}>{children}</Animated.View>;
  return (
    <Animated.View testID={testID} style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Whether a list row should play its entrance: only rows that mount in the first moments after the list
 * mounts, and only the first screenful. Rows mounted later by scrolling appear without animation.
 */
export function useEntranceGate(resetKey?: unknown, windowMs = 700, maxIndex = 12): (index: number) => boolean {
  const ref = useRef({ key: resetKey, at: Date.now() });
  if (ref.current.key !== resetKey) ref.current = { key: resetKey, at: Date.now() };
  const at = ref.current.at;
  return useCallback((index: number) => index < maxIndex && Date.now() - at < windowMs, [at, maxIndex, windowMs]);
}

/** Animated value that springs to `to` whenever it changes. */
export function useSpringValue(to: number, opts: { reduce?: boolean; damping?: number; stiffness?: number } = {}): Animated.Value {
  const v = useRef(new Animated.Value(to)).current;
  useEffect(() => {
    if (opts.reduce) {
      v.setValue(to);
      return;
    }
    Animated.spring(v, { toValue: to, useNativeDriver: NATIVE, damping: opts.damping ?? 20, stiffness: opts.stiffness ?? 240, mass: 1 }).start();
  }, [to, opts.reduce, opts.damping, opts.stiffness, v]);
  return v;
}
