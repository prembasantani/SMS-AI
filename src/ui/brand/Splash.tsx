/**
 * Animated splash. Its first frame is the system splash (same background, the dot-less mark at the same
 * size and place), so hiding the system splash on layout shows no jump. The intro finishes naturally when
 * the springs settle, holds briefly (~300 ms) so the cat visibly rests on the bubble, then fades out
 * (~1.5–1.7 s total). Tap to skip. With Reduce motion the final frame shows at once and fades out.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { NATIVE } from '../motion';
import { useTheme } from '../theme';
import { APP_NAME, BRAND, OPTICAL_OFFSET_UNITS, SPLASH_MARK_DP, TAGLINE } from './logo';
import { Mark, MarkDot } from './Logo';

const LABELS = TAGLINE.split(' · ');
const LIFT = 64;
const MARK_TOP = (SPLASH_MARK_DP / 100) * OPTICAL_OFFSET_UNITS;
const MASCOT = SPLASH_MARK_DP * 0.62;

export function Splash({
  ready,
  start = true,
  onLayout,
  onDone,
}: {
  ready: boolean;
  start?: boolean;
  onLayout?: () => void;
  onDone: () => void;
}) {
  const { reduceMotion, deco, colors, dark, fonts } = useTheme();
  const dot = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const name = useRef(new Animated.Value(0)).current;
  const labels = useRef(LABELS.map(() => new Animated.Value(0))).current;
  const mascot = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(1)).current;
  const introDone = useRef(false);
  const leaving = useRef(false);
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const leave = () => {
    if (leaving.current) return;
    leaving.current = true;
    Animated.timing(out, { toValue: 0, duration: reduceMotion ? 160 : 260, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }).start(() => onDone());
  };

  const finishIntro = () => {
    introDone.current = true;
    if (readyRef.current) leave();
  };

  useEffect(() => {
    if (introDone.current && ready) leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    if (!start) return;
    if (reduceMotion) {
      [dot, lift, name, mascot, ...labels].forEach((v) => v.setValue(1));
      const t = setTimeout(finishIntro, 450);
      return () => clearTimeout(t);
    }
    const spring = (v: Animated.Value, extra: Partial<Animated.SpringAnimationConfig> = {}) =>
      Animated.spring(v, { toValue: 1, useNativeDriver: NATIVE, damping: 14, stiffness: 200, mass: 0.8, restDisplacementThreshold: 0.01, restSpeedThreshold: 0.05, ...extra });
    const fade = (v: Animated.Value, duration: number) => Animated.timing(v, { toValue: 1, duration, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE });
    const at = (ms: number, a: Animated.CompositeAnimation) => Animated.sequence([Animated.delay(ms), a]);
    // 0.08 s dot pops · 0.28 s mark lifts · 0.38 s name · 0.48 s mascot · 0.60–0.82 s labels -> wait for natural finish + 300 ms hold (~1.5–1.7 s total)
    const anim = Animated.parallel([
      at(80, spring(dot, { damping: 11, stiffness: 280 })),
      at(280, spring(lift, { damping: 18, stiffness: 170 })),
      at(380, fade(name, 280)),
      at(480, spring(mascot, { damping: 12, stiffness: 175 })),
      at(600, Animated.stagger(100, labels.map((l) => fade(l, 200)))),
    ]);
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleFinish = (delayMs: number) => {
      if (holdTimer || introDone.current) return;
      holdTimer = setTimeout(finishIntro, delayMs);
    };
    anim.start(({ finished }) => {
      if (finished) scheduleFinish(320);
    });
    // Safety cap only in case a custom OS animation scale stalls spring settlement.
    const cap = setTimeout(() => scheduleFinish(0), 2200);
    return () => {
      anim.stop();
      clearTimeout(cap);
      if (holdTimer) clearTimeout(holdTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const Mascot = deco.Mascot;
  const liftY = lift.interpolate({ inputRange: [0, 1], outputRange: [0, -LIFT] });
  const liftScale = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 0.86] });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: out }]} onLayout={onLayout} testID="splash">
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => {
          introDone.current = true;
          if (readyRef.current) leave();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${APP_NAME}. ${TAGLINE}. Tap to skip`}
        testID="splash-skip"
      >
        <View style={styles.center}>
          <Animated.View style={{ transform: [{ translateY: liftY }, { scale: liftScale }] }}>
            <View style={{ width: SPLASH_MARK_DP, height: SPLASH_MARK_DP, marginTop: MARK_TOP * 2 }}>
              <Mark size={SPLASH_MARK_DP} dot={null} />
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  {
                    opacity: dot.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] }),
                    transform: [{ scale: dot }],
                  },
                ]}
              >
                <MarkDot size={SPLASH_MARK_DP} />
              </Animated.View>
            </View>
            {Mascot ? (
              <Animated.View
                style={[
                  styles.mascot,
                  {
                    opacity: mascot,
                    transform: [{ translateY: mascot.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) }],
                  },
                ]}
              >
                <Mascot size={MASCOT} mood="peek" colors={colors} dark={dark} />
              </Animated.View>
            ) : null}
          </Animated.View>
          <View style={styles.textBlock} pointerEvents="none">
            <Animated.Text
              style={[
                fonts.display,
                styles.name,
                { opacity: name, transform: [{ translateY: name.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] },
              ]}
            >
              {APP_NAME}
            </Animated.Text>
            <View style={styles.labels}>
              {LABELS.map((l, i) => (
                <Animated.View
                  key={l}
                  style={{ flexDirection: 'row', alignItems: 'center', opacity: labels[i], transform: [{ translateY: labels[i].interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}
                >
                  {i > 0 ? <View style={styles.sep} /> : null}
                  <Text style={[fonts.mono, styles.label]}>{l}</Text>
                </Animated.View>
              ))}
            </View>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: BRAND.splashBg, zIndex: 100, elevation: 100 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // paws (at 91.5% of the peek drawing's height) rest on the bubble's top edge (17 units down the mark)
  mascot: { position: 'absolute', alignSelf: 'center', top: MARK_TOP * 2 + SPLASH_MARK_DP * 0.17 - MASCOT * 0.78 * 0.915 },
  // below the lifted, scaled mark: its bubble ends ~37 units under the centre
  textBlock: { position: 'absolute', left: 0, right: 0, top: '50%', marginTop: -LIFT + SPLASH_MARK_DP * 0.86 * 0.4 + 12, alignItems: 'center' },
  name: { color: BRAND.paper, fontSize: 40, letterSpacing: 1 },
  labels: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  label: { color: BRAND.marigold, fontSize: 11, letterSpacing: 1.8 },
  sep: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(247,241,227,0.5)', marginHorizontal: 9 },
});
