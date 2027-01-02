/** Vector art for themes, drawn with react-native-svg. No bitmap or downloaded art. */
import React, { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

import type { MascotProps } from './types';

const CAT = {
  fur: '#E58B47',
  furDark: '#B9632B',
  cream: '#FFF1DF',
  pink: '#F19C98',
  ink: '#2B1D14',
};

function CatHead({ mood }: { mood: NonNullable<MascotProps['mood']> }) {
  const eyes =
    mood === 'sleep' ? (
      <G stroke={CAT.ink} strokeWidth={2.6} strokeLinecap="round" fill="none">
        <Path d="M42 52 Q47 56 52 52" />
        <Path d="M68 52 Q73 56 78 52" />
      </G>
    ) : mood === 'happy' ? (
      <G stroke={CAT.ink} strokeWidth={2.8} strokeLinecap="round" fill="none">
        <Path d="M42 53 Q47 46 52 53" />
        <Path d="M68 53 Q73 46 78 53" />
      </G>
    ) : (
      <G>
        <Ellipse cx={47} cy={51} rx={4.2} ry={5.4} fill={CAT.ink} />
        <Ellipse cx={73} cy={51} rx={4.2} ry={5.4} fill={CAT.ink} />
        <Circle cx={48.6} cy={49} r={1.4} fill="#FFFFFF" />
        <Circle cx={74.6} cy={49} r={1.4} fill="#FFFFFF" />
      </G>
    );
  return (
    <G>
      {/* ears */}
      <Path d="M33 42 L31 12 L55 27 Z" fill={CAT.fur} stroke={CAT.fur} strokeWidth={4} strokeLinejoin="round" />
      <Path d="M87 42 L89 12 L65 27 Z" fill={CAT.fur} stroke={CAT.fur} strokeWidth={4} strokeLinejoin="round" />
      <Path d="M36.5 34 L35.5 20 L48 28 Z" fill={CAT.pink} stroke={CAT.pink} strokeWidth={2} strokeLinejoin="round" />
      <Path d="M83.5 34 L84.5 20 L72 28 Z" fill={CAT.pink} stroke={CAT.pink} strokeWidth={2} strokeLinejoin="round" />
      {/* head */}
      <Path d="M60 23 C81 23 93 36 93 52 C93 68 79 79 60 79 C41 79 27 68 27 52 C27 36 39 23 60 23 Z" fill={CAT.fur} />
      {/* tabby stripes */}
      <G stroke={CAT.furDark} strokeWidth={3.2} strokeLinecap="round">
        <Path d="M60 27 V36" />
        <Path d="M52 29 L54 36" />
        <Path d="M68 29 L66 36" />
        <Path d="M28.5 50 H35" />
        <Path d="M91.5 50 H85" />
      </G>
      {/* muzzle, cheeks */}
      <Ellipse cx={60} cy={63} rx={15} ry={10} fill={CAT.cream} />
      <Circle cx={39} cy={62} r={4.5} fill={CAT.pink} opacity={0.45} />
      <Circle cx={81} cy={62} r={4.5} fill={CAT.pink} opacity={0.45} />
      {eyes}
      {/* nose and mouth */}
      <Path d="M56 58.5 H64 L60 62.5 Z" fill={CAT.pink} stroke={CAT.pink} strokeWidth={1.5} strokeLinejoin="round" />
      <G stroke={CAT.ink} strokeWidth={2} strokeLinecap="round" fill="none">
        <Path d="M60 62.5 Q60 67 55.5 67" />
        <Path d="M60 62.5 Q60 67 64.5 67" />
      </G>
      {/* whiskers */}
      <G stroke={CAT.ink} strokeWidth={1.4} strokeLinecap="round" opacity={0.55}>
        <Path d="M45 62 L28 59" />
        <Path d="M45 65.5 L29 67.5" />
        <Path d="M75 62 L92 59" />
        <Path d="M75 65.5 L91 67.5" />
      </G>
    </G>
  );
}

/** A ginger tabby. 'peek' shows the head and paws over an edge (splash/header); 'head' shows the cropped head (small titles); others show the whole cat. */
export const CatMascot = memo(function CatMascot({ size, mood = 'hello' }: MascotProps) {
  if (mood === 'head') {
    return (
      <Svg width={size} height={size * 0.94} viewBox="22 8 76 72" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <CatHead mood="hello" />
      </Svg>
    );
  }
  if (mood === 'peek') {
    return (
      <Svg width={size} height={size * 0.78} viewBox="0 0 120 94" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <CatHead mood="hello" />
        <Ellipse cx={44} cy={86} rx={10} ry={6.5} fill={CAT.fur} />
        <Ellipse cx={76} cy={86} rx={10} ry={6.5} fill={CAT.fur} />
        <G stroke={CAT.furDark} strokeWidth={1.6} strokeLinecap="round">
          <Path d="M41 83 V88" />
          <Path d="M47 83 V88" />
          <Path d="M73 83 V88" />
          <Path d="M79 83 V88" />
        </G>
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* tail */}
      <Path d="M84 106 C104 106 111 90 103 78 C99 72 92 73 94 80" stroke={CAT.fur} strokeWidth={9} strokeLinecap="round" fill="none" />
      <Path d="M101 88 L108 86" stroke={CAT.furDark} strokeWidth={3} strokeLinecap="round" />
      {/* body */}
      <Path d="M34 113 C30 92 38 71 60 71 C82 71 90 92 86 113 Z" fill={CAT.fur} />
      <Ellipse cx={60} cy={99} rx={13} ry={13} fill={CAT.cream} />
      <Ellipse cx={49} cy={112} rx={8.5} ry={5.5} fill={CAT.cream} />
      <Ellipse cx={71} cy={112} rx={8.5} ry={5.5} fill={CAT.cream} />
      <CatHead mood={mood} />
      {mood === 'sleep' ? (
        <G stroke={CAT.furDark} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <Path d="M97 14 H105 L97 22 H105" />
          <Path d="M108 4 H113 L108 9 H113" />
        </G>
      ) : null}
    </Svg>
  );
});

export const Paw = memo(function Paw({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M12 11.5 C15.6 11.5 18.5 14.6 18.5 17.4 C18.5 19.6 16.6 20.6 14.8 20.1 C13.6 19.8 12.8 19.4 12 19.4 C11.2 19.4 10.4 19.8 9.2 20.1 C7.4 20.6 5.5 19.6 5.5 17.4 C5.5 14.6 8.4 11.5 12 11.5 Z" fill={color} />
      <Ellipse cx={4.6} cy={10.4} rx={2.2} ry={2.7} fill={color} />
      <Ellipse cx={9} cy={6.2} rx={2.3} ry={2.9} fill={color} />
      <Ellipse cx={15} cy={6.2} rx={2.3} ry={2.9} fill={color} />
      <Ellipse cx={19.4} cy={10.4} rx={2.2} ry={2.7} fill={color} />
    </Svg>
  );
});

/** Two small ears that sit on the first letters of a title. `size` is the title font size. */
export const CatEars = memo(function CatEars({ color, size }: { color: string; size: number }) {
  const w = size * 1.5;
  const h = size * 0.5;
  return (
    <Svg width={w} height={h} viewBox="0 0 30 10" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M2 10 L4.5 1 L11 7 Z" fill={color} stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
      <Path d="M28 10 L25.5 1 L19 7 Z" fill={color} stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
    </Svg>
  );
});

/** Wavy bottom edge for the top bar, drawn in the 8 px strip under it with the header colour, so the header looks wavy. */
export const WaveEdge = memo(function WaveEdge({ color, width }: { color: string; width: number }) {
  const wl = 28;
  const n = Math.ceil(width / wl) + 1;
  let d = `M0 0 H${n * wl} V3`;
  for (let i = 0; i < n; i++) d += ` q-${wl / 4} 5 -${wl / 2} 0 t-${wl / 2} 0`;
  d += ' Z';
  return (
    <Svg width={width} height={8} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={d} fill={color} />
    </Svg>
  );
});

/** Newspaper masthead rule: a thick and a thin line. */
export const DoubleRule = memo(function DoubleRule({ color, width }: { color: string; width: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width }}>
      <View style={{ height: 2, backgroundColor: color }} />
      <View style={{ height: 1, marginTop: 2, backgroundColor: color, opacity: 0.6 }} />
    </View>
  );
});

/** Small wave ornament for the Ocean theme. */
export const WaveOrnament = memo(function WaveOrnament({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M2 14 q2.5 -4 5 0 t5 0 t5 0 t5 0" stroke={color} strokeWidth={2.2} strokeLinecap="round" fill="none" />
      <Path d="M2 19 q2.5 -4 5 0 t5 0 t5 0 t5 0" stroke={color} strokeWidth={2.2} strokeLinecap="round" fill="none" opacity={0.5} />
    </Svg>
  );
});
