/** Lightweight SVG vector mascots, ear accents and bone ornament for Pawket's dog themes. */
import React, { memo } from 'react';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

import type { MascotProps } from './types';

interface DogPalette {
  fur: string;
  furDark: string;
  ear: string;
  earInner?: string;
  cream: string;
  mask?: string;
  eye: string;
  nose: string;
  pink: string;
  bow?: string;
  tongue?: boolean;
  wrinkles?: boolean;
  blaze?: boolean;
  fluffy?: boolean;
}

function DogHead({
  mood,
  p,
  earStyle,
}: {
  mood: NonNullable<MascotProps['mood']>;
  p: DogPalette;
  earStyle: 'floppy' | 'pointy' | 'long' | 'bow';
}) {
  const ink = '#231914';
  const eyes =
    mood === 'sleep' ? (
      <G stroke={ink} strokeWidth={2.5} strokeLinecap="round" fill="none">
        <Path d="M41 51 Q46 55 51 51" />
        <Path d="M69 51 Q74 55 79 51" />
      </G>
    ) : mood === 'happy' ? (
      <G stroke={ink} strokeWidth={2.7} strokeLinecap="round" fill="none">
        <Path d="M41 52 Q46 45 51 52" />
        <Path d="M69 52 Q74 45 79 52" />
      </G>
    ) : (
      <G>
        <Ellipse cx={46} cy={50} rx={4.4} ry={5.0} fill={p.eye} />
        <Ellipse cx={74} cy={50} rx={4.4} ry={5.0} fill={p.eye} />
        <Circle cx={47.5} cy={48.2} r={1.6} fill="#FFFFFF" />
        <Circle cx={75.5} cy={48.2} r={1.6} fill="#FFFFFF" />
      </G>
    );

  return (
    <G>
      {/* ears behind head for floppy/long/bow */}
      {earStyle === 'floppy' ? (
        <G>
          <Path d="M32 34 C16 36 14 66 26 70 C33 72 36 58 36 46 Z" fill={p.ear} />
          <Path d="M88 34 C104 36 106 66 94 70 C87 72 84 58 84 46 Z" fill={p.ear} />
        </G>
      ) : earStyle === 'long' ? (
        <G>
          <Path d="M34 32 C12 34 10 78 26 84 C36 86 38 64 38 46 Z" fill={p.ear} />
          <Path d="M86 32 C108 34 110 78 94 84 C84 86 82 64 82 46 Z" fill={p.ear} />
        </G>
      ) : earStyle === 'bow' ? (
        <G>
          <Path d="M33 36 C16 40 14 70 28 74 C36 76 38 60 38 46 Z" fill={p.ear} />
          <Path d="M87 36 C104 40 106 70 92 74 C84 76 82 60 82 46 Z" fill={p.ear} />
        </G>
      ) : (
        <G>
          <Path d="M32 42 L26 10 L54 27 Z" fill={p.ear} stroke={p.ear} strokeWidth={4} strokeLinejoin="round" />
          <Path d="M88 42 L94 10 L66 27 Z" fill={p.ear} stroke={p.ear} strokeWidth={4} strokeLinejoin="round" />
          <Path d="M36 35 L33 19 L47 28 Z" fill={p.earInner ?? p.pink} stroke={p.earInner ?? p.pink} strokeWidth={1.6} strokeLinejoin="round" />
          <Path d="M84 35 L87 19 L73 28 Z" fill={p.earInner ?? p.pink} stroke={p.earInner ?? p.pink} strokeWidth={1.6} strokeLinejoin="round" />
        </G>
      )}

      {/* head shape */}
      {p.fluffy ? (
        <G fill={p.fur}>
          <Circle cx={60} cy={49} r={28} />
          <Circle cx={38} cy={56} r={14} />
          <Circle cx={82} cy={56} r={14} />
          <Circle cx={44} cy={66} r={12} />
          <Circle cx={76} cy={66} r={12} />
        </G>
      ) : (
        <Path d="M60 22 C81 22 93 36 93 52 C93 69 79 80 60 80 C41 80 27 69 27 52 C27 36 39 22 60 22 Z" fill={p.fur} />
      )}

      {/* optional Husky/Beagle white blaze */}
      {p.blaze ? (
        <Path d="M60 24 C72 24 79 34 79 50 C79 65 71 78 60 78 C49 78 41 65 41 50 C41 34 48 24 60 24 Z" fill={p.cream} />
      ) : null}

      {/* optional German Shepherd dark forehead mask */}
      {p.mask && !p.blaze ? (
        <Path d="M60 22 C73 22 83 32 82 47 C72 44 65 39 60 39 C55 39 48 44 38 47 C37 32 47 22 60 22 Z" fill={p.mask} opacity={0.85} />
      ) : null}

      {/* Pug wrinkles */}
      {p.wrinkles ? (
        <G stroke={p.furDark} strokeWidth={1.8} strokeLinecap="round" fill="none" opacity={0.7}>
          <Path d="M46 31 Q60 26 74 31" />
          <Path d="M49 36 Q60 32 71 36" />
        </G>
      ) : null}

      {/* Shih Tzu topknot & bow */}
      {earStyle === 'bow' ? (
        <G>
          <Circle cx={60} cy={22} r={9} fill={p.fur} />
          <Path d="M60 20 L48 13 C46 19 46 21 48 27 Z" fill={p.bow ?? '#C24E6E'} />
          <Path d="M60 20 L72 13 C74 19 74 21 72 27 Z" fill={p.bow ?? '#C24E6E'} />
          <Circle cx={60} cy={20} r={3.6} fill="#FFFFFF" opacity={0.9} />
        </G>
      ) : null}

      {/* snout/muzzle */}
      <Ellipse cx={60} cy={63} rx={p.mask && p.wrinkles ? 17 : 15} ry={p.mask && p.wrinkles ? 12 : 11} fill={p.wrinkles && p.mask ? p.mask : p.cream} />

      {/* rosy cheeks */}
      <Circle cx={36} cy={61} r={4.2} fill={p.pink} opacity={0.35} />
      <Circle cx={84} cy={61} r={4.2} fill={p.pink} opacity={0.35} />

      {eyes}

      {/* nose */}
      <Ellipse cx={60} cy={58} rx={5.8} ry={4.2} fill={p.nose} />
      <Circle cx={58} cy={56.6} r={1.2} fill="#FFFFFF" opacity={0.55} />

      {/* mouth & optional tongue */}
      <G stroke={p.wrinkles ? '#F4E8DC' : ink} strokeWidth={2} strokeLinecap="round" fill="none">
        <Path d="M60 62.2 Q60 67.2 54.5 67.2" />
        <Path d="M60 62.2 Q60 67.2 65.5 67.2" />
      </G>
      {p.tongue && mood !== 'sleep' ? (
        <Path d="M56 66.5 C56 73 64 73 64 66.5 Z" fill={p.pink} />
      ) : null}
    </G>
  );
}

function makeDogMascot(p: DogPalette, earStyle: 'floppy' | 'pointy' | 'long' | 'bow') {
  return memo(function DogMascot({ size, mood = 'hello' }: MascotProps) {
    if (mood === 'peek') {
      return (
        <Svg width={size} height={size * 0.78} viewBox="0 0 120 94" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <DogHead mood="hello" p={p} earStyle={earStyle} />
          <Ellipse cx={43} cy={86} rx={10.5} ry={6.5} fill={p.fur} />
          <Ellipse cx={77} cy={86} rx={10.5} ry={6.5} fill={p.fur} />
          <G stroke={p.furDark} strokeWidth={1.6} strokeLinecap="round">
            <Path d="M40 83 V88" />
            <Path d="M46 83 V88" />
            <Path d="M74 83 V88" />
            <Path d="M80 83 V88" />
          </G>
        </Svg>
      );
    }
    return (
      <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {/* wagging tail */}
        <Path d="M84 105 C103 104 109 88 102 78" stroke={p.furDark} strokeWidth={8.5} strokeLinecap="round" fill="none" />
        {/* body */}
        <Path d="M34 113 C30 92 38 72 60 72 C82 72 90 92 86 113 Z" fill={p.fur} />
        <Ellipse cx={60} cy={99} rx={13} ry={13} fill={p.cream} />
        <Ellipse cx={49} cy={112} rx={8.5} ry={5.5} fill={p.cream} />
        <Ellipse cx={71} cy={112} rx={8.5} ry={5.5} fill={p.cream} />
        <DogHead mood={mood} p={p} earStyle={earStyle} />
        {mood === 'sleep' ? (
          <G stroke={p.furDark} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none">
            <Path d="M97 14 H105 L97 22 H105" />
            <Path d="M108 4 H113 L108 9 H113" />
          </G>
        ) : null}
      </Svg>
    );
  });
}

export const GoldenMascot = makeDogMascot(
  { fur: '#E0A342', furDark: '#B0721E', ear: '#C98727', cream: '#FFF4DC', eye: '#2A1D12', nose: '#2B1F19', pink: '#F18B94', tongue: true },
  'floppy',
);

export const HuskyMascot = makeDogMascot(
  { fur: '#5F738A', furDark: '#3A4A5C', ear: '#4A5D73', earInner: '#F0B6BE', cream: '#F5F8FC', blaze: true, eye: '#2E9FE0', nose: '#20262E', pink: '#F19BA6', tongue: true },
  'pointy',
);

export const ShepherdMascot = makeDogMascot(
  { fur: '#C78A4A', furDark: '#7D4A1F', ear: '#2B221D', earInner: '#B98762', cream: '#F6E4CC', mask: '#302620', eye: '#251B14', nose: '#1C1612', pink: '#EB8F96', tongue: true },
  'pointy',
);

export const PugMascot = makeDogMascot(
  { fur: '#D9BA8E', furDark: '#9A784B', ear: '#352C26', cream: '#F5E8D5', mask: '#352C26', wrinkles: true, eye: '#1F1814', nose: '#1C1512', pink: '#EE8F97', tongue: true },
  'floppy',
);

export const BeagleMascot = makeDogMascot(
  { fur: '#C4773B', furDark: '#87481C', ear: '#4E301F', cream: '#FFF7EE', blaze: true, eye: '#2E1E14', nose: '#241A15', pink: '#F1949B', tongue: true },
  'long',
);

export const ShihTzuMascot = makeDogMascot(
  { fur: '#FFF7EE', furDark: '#C89B6E', ear: '#C99563', cream: '#FFFFFF', eye: '#2B1D16', nose: '#231915', pink: '#F19AA8', bow: '#C24E6E', fluffy: true, tongue: true },
  'bow',
);

/** Small bone ornament for dog themes. */
export const Bone = memo(function Bone({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path
        d="M6.5 8.5 A2.5 2.5 0 1 1 8.5 11 H15.5 A2.5 2.5 0 1 1 17.5 13.5 A2.5 2.5 0 1 1 15.5 13 H8.5 A2.5 2.5 0 1 1 6.5 15.5 A2.5 2.5 0 1 1 6.5 8.5 Z"
        fill={color}
      />
    </Svg>
  );
});

/** Pointy dog ears for Husky & German Shepherd titles. */
export const DogEarsPointy = memo(function DogEarsPointy({ color, size }: { color: string; size: number }) {
  const w = size * 1.5;
  const h = size * 0.52;
  return (
    <Svg width={w} height={h} viewBox="0 0 30 11" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M1 11 L4.5 1 L11 8 Z" fill={color} stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M29 11 L25.5 1 L19 8 Z" fill={color} stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
    </Svg>
  );
});

/** Floppy dog ears for Golden Retriever, Pug & Beagle titles. */
export const DogEarsFloppy = memo(function DogEarsFloppy({ color, size }: { color: string; size: number }) {
  const w = size * 1.55;
  const h = size * 0.52;
  return (
    <Svg width={w} height={h} viewBox="0 0 32 11" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M11 3 C5 1 1 5 2 10 C6 10 9 7 11 5 Z" fill={color} />
      <Path d="M21 3 C27 1 31 5 30 10 C26 10 23 7 21 5 Z" fill={color} />
    </Svg>
  );
});

/** Cute topknot bow accent for Shih Tzu titles. */
export const ShihTzuBow = memo(function ShihTzuBow({ color, size }: { color: string; size: number }) {
  const w = size * 1.4;
  const h = size * 0.5;
  return (
    <Svg width={w} height={h} viewBox="0 0 28 10" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M14 5 L4 1 C3 4 3 6 4 9 Z" fill={color} />
      <Path d="M14 5 L24 1 C25 4 25 6 24 9 Z" fill={color} />
      <Circle cx={14} cy={5} r={2.2} fill={color} />
    </Svg>
  );
});
