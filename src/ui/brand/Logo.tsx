import React, { memo } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { useTheme } from '../theme';
import { APP_LABEL, APP_NAME, BRAND, BUBBLE_PATH, DOT, resolveMarkColors, RUPEE_BARS, RUPEE_BOWL, RUPEE_STROKE } from './logo';

export interface MarkProps {
  size: number;
  bubble?: string;
  glyph?: string;
  dot?: string | null;
  /** colour behind the mark, used for the ring that separates the dot */
  ring?: string;
}

/** The Pawket mark: a message bubble whose ruled lines form ₹, with a marigold signal dot. */
export const Mark = memo(function Mark({ size, bubble = BRAND.paper, glyph = BRAND.ink, dot = BRAND.marigold, ring = BRAND.ink }: MarkProps) {
  const safe = resolveMarkColors({ bubble, glyph, dot: dot ?? BRAND.marigold, ring });
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={BUBBLE_PATH} fill={safe.bubble} />
      <G stroke={safe.glyph} strokeWidth={RUPEE_STROKE} strokeLinecap="round" strokeLinejoin="round" fill="none">
        {RUPEE_BARS.map((d) => (
          <Path key={d} d={d} />
        ))}
        <Path d={RUPEE_BOWL} />
      </G>
      {dot ? (
        <>
          <Circle cx={DOT.cx} cy={DOT.cy} r={DOT.r + DOT.ring} fill={safe.ring} />
          <Circle cx={DOT.cx} cy={DOT.cy} r={DOT.r} fill={dot} />
        </>
      ) : null}
    </Svg>
  );
});

/** Just the dot, drawn on the same 100-unit grid so it can be layered and animated over a dot-less Mark. */
export const MarkDot = memo(function MarkDot({ size, dot = BRAND.marigold, ring = BRAND.ink }: { size: number; dot?: string; ring?: string }) {
  const safe = resolveMarkColors({ bubble: BRAND.paper, glyph: BRAND.ink, dot, ring });
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={DOT.cx} cy={DOT.cy} r={DOT.r + DOT.ring} fill={safe.ring} />
      <Circle cx={DOT.cx} cy={DOT.cy} r={DOT.r} fill={safe.dot} />
    </Svg>
  );
});

/** Small in-app lockup for the inbox header: the mark on an accent tile, and the name. */
export function Wordmark({ size = 22, testID }: { size?: number; testID?: string }) {
  const { colors, fonts, radii, deco } = useTheme();
  const tile = size * 1.5;
  const Accent = deco.TitleAccent;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} testID={testID} accessible accessibilityRole="header" accessibilityLabel={`${APP_NAME}, ${APP_LABEL}`}>
      {/* animal themes: the tile wears the ears, so the logo becomes the mascot's head */}
      {Accent ? (
        <View style={{ position: 'absolute', left: tile * 0.04, top: -tile * 0.3 }} pointerEvents="none">
          <Accent color={colors.accent} size={tile * 0.62} />
        </View>
      ) : null}
      <View style={{ width: tile, height: tile, borderRadius: Math.min(radii.button, tile * 0.3), backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Mark size={tile * 0.92} bubble={colors.onAccent} glyph={colors.accent} ring={colors.accent} />
      </View>
      <Text style={[fonts.display, { color: colors.onHeader, fontSize: size, marginLeft: 10, letterSpacing: 0.2 }]}>{APP_NAME}</Text>
      <View style={{ width: 1, height: size * 0.8, backgroundColor: colors.onHeader, opacity: 0.35, marginHorizontal: 8 }} />
      <Text style={{ color: colors.onHeader, opacity: 0.75, fontSize: size * 0.5, fontWeight: '700', letterSpacing: 0.3, flexShrink: 1 }} numberOfLines={1}>
        {APP_LABEL}
      </Text>
    </View>
  );
}
