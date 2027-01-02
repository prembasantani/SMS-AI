/** Lightweight SVG vector mascots, ear accents and bone ornament for Pawket's dog themes. */
import React, { memo } from 'react';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

import type { MascotProps } from './types';

type DogBreed = 'golden' | 'husky' | 'shepherd' | 'pug' | 'beagle' | 'shihtzu';

interface DogPalette {
  breed: DogBreed;
  fur: string;
  furLight: string;
  furDark: string;
  ear: string;
  earInner?: string;
  cream: string;
  mask?: string;
  eye: string;
  nose: string;
  pink: string;
  bow?: string;
  bowDark?: string;
  pawFill: string;
  pawLine: string;
}

const INK = '#241812';

function DogEyes({ mood, eyeColor, bigRound }: { mood: NonNullable<MascotProps['mood']>; eyeColor: string; bigRound?: boolean }) {
  if (mood === 'sleep') {
    return (
      <G stroke={INK} strokeWidth={2.6} strokeLinecap="round" fill="none">
        <Path d="M41 51 Q46 55.5 51 51" />
        <Path d="M69 51 Q74 55.5 79 51" />
      </G>
    );
  }
  if (mood === 'happy') {
    return (
      <G stroke={INK} strokeWidth={2.8} strokeLinecap="round" fill="none">
        <Path d="M41 52 Q46 45 51 52" />
        <Path d="M69 52 Q74 45 79 52" />
      </G>
    );
  }
  const rx = bigRound ? 5.6 : 4.5;
  const ry = bigRound ? 5.8 : 5.2;
  return (
    <G>
      <Ellipse cx={46} cy={50} rx={rx} ry={ry} fill={eyeColor} />
      <Ellipse cx={74} cy={50} rx={rx} ry={ry} fill={eyeColor} />
      {eyeColor === '#36B2F0' ? (
        <>
          <Circle cx={46} cy={50} r={2.3} fill="#14232E" />
          <Circle cx={74} cy={50} r={2.3} fill="#14232E" />
        </>
      ) : null}
      <Circle cx={47.7} cy={48.0} r={bigRound ? 1.9 : 1.5} fill="#FFFFFF" />
      <Circle cx={75.7} cy={48.0} r={bigRound ? 1.9 : 1.5} fill="#FFFFFF" />
      {bigRound ? (
        <>
          <Circle cx={44.2} cy={52.2} r={0.9} fill="#FFFFFF" opacity={0.65} />
          <Circle cx={72.2} cy={52.2} r={0.9} fill="#FFFFFF" opacity={0.65} />
        </>
      ) : null}
    </G>
  );
}

function DogMouth({ nose, pink, ink = INK, tongue = true }: { nose: string; pink: string; ink?: string; tongue?: boolean }) {
  return (
    <G>
      <Ellipse cx={60} cy={58.2} rx={5.6} ry={4.0} fill={nose} />
      <Ellipse cx={58.1} cy={56.7} rx={1.6} ry={0.9} fill="#FFFFFF" opacity={0.48} />
      {tongue ? <Path d="M55.5 66.2 C55.5 73.2 64.5 73.2 64.5 66.2 Z" fill={pink} /> : null}
      <G stroke={ink} strokeWidth={2.0} strokeLinecap="round" fill="none">
        <Path d="M60 62.0 Q60 66.8 54.4 66.8" />
        <Path d="M60 62.0 Q60 66.8 65.6 66.8" />
      </G>
    </G>
  );
}

function DogHead({ mood, p }: { mood: NonNullable<MascotProps['mood']>; p: DogPalette }) {
  const faceMood: NonNullable<MascotProps['mood']> = mood === 'peek' || mood === 'head' ? 'hello' : mood;
  const showTongue = faceMood !== 'sleep';

  if (p.breed === 'husky') {
    return (
      <G>
        {/* tall triangular upright husky ears */}
        <Path d="M32 42 L26 9 L55 27 Z" fill={p.ear} stroke={p.ear} strokeWidth={3.5} strokeLinejoin="round" />
        <Path d="M88 42 L94 9 L65 27 Z" fill={p.ear} stroke={p.ear} strokeWidth={3.5} strokeLinejoin="round" />
        <Path d="M36 35 L33 17 L48 28 Z" fill={p.earInner ?? p.pink} stroke={p.earInner ?? p.pink} strokeWidth={1.6} strokeLinejoin="round" />
        <Path d="M84 35 L87 17 L72 28 Z" fill={p.earInner ?? p.pink} stroke={p.earInner ?? p.pink} strokeWidth={1.6} strokeLinejoin="round" />
        {/* rounded fluffy cheek head silhouette */}
        <Path d="M60 22 C82 22 94 35 94 52 C94 69 80 80 60 80 C40 80 26 69 26 52 C26 35 38 22 60 22 Z" fill={p.fur} />
        {/* cheek fur tufts */}
        <Path d="M27 53 L21 56 L27 60 L23 64 L31 67" fill={p.cream} />
        <Path d="M93 53 L99 56 L93 60 L97 64 L89 67" fill={p.cream} />
        {/* iconic husky white widow's-peak face mask */}
        <Path
          d="M60 33 C55 28 45 28 40 36 C34 45 31 53 31 60 C31 71 43 79 60 79 C77 79 89 71 89 60 C89 53 86 45 80 36 C75 28 65 28 60 33 Z"
          fill={p.cream}
        />
        {/* white forehead flame & eyebrow pips */}
        <Path d="M60 33 L56 26 L60 22 L64 26 Z" fill={p.cream} />
        <Ellipse cx={47} cy={38} rx={3.6} ry={2.0} fill={p.cream} />
        <Ellipse cx={73} cy={38} rx={3.6} ry={2.0} fill={p.cream} />
        {/* dark eye mask arcs */}
        <Path d="M35 45 Q46 39 56 46 Q48 41 37 47 Z" fill={p.furDark} opacity={0.35} />
        <Path d="M85 45 Q74 39 64 46 Q72 41 83 47 Z" fill={p.furDark} opacity={0.35} />
        {/* rosy cheeks */}
        <Circle cx={38} cy={62} r={4.2} fill={p.pink} opacity={0.38} />
        <Circle cx={82} cy={62} r={4.2} fill={p.pink} opacity={0.38} />
        <DogEyes mood={faceMood} eyeColor={p.eye} />
        <DogMouth nose={p.nose} pink={p.pink} tongue={showTongue} />
      </G>
    );
  }

  if (p.breed === 'shepherd') {
    return (
      <G>
        {/* tall wide-set black-rimmed German Shepherd ears */}
        <Path d="M31 44 L23 8 L54 27 Z" fill={p.ear} stroke={p.ear} strokeWidth={3.5} strokeLinejoin="round" />
        <Path d="M89 44 L97 8 L66 27 Z" fill={p.ear} stroke={p.ear} strokeWidth={3.5} strokeLinejoin="round" />
        <Path d="M36 37 L30 16 L47 28 Z" fill={p.earInner ?? '#C9966E'} stroke={p.earInner ?? '#C9966E'} strokeWidth={1.6} strokeLinejoin="round" />
        <Path d="M84 37 L90 16 L73 28 Z" fill={p.earInner ?? '#C9966E'} stroke={p.earInner ?? '#C9966E'} strokeWidth={1.6} strokeLinejoin="round" />
        {/* saddle-tan head */}
        <Path d="M60 22 C81 22 93 36 93 52 C93 69 79 80 60 80 C41 80 27 69 27 52 C27 36 39 22 60 22 Z" fill={p.fur} />
        {/* black saddle forehead peak */}
        <Path d="M60 22 C74 22 86 33 88 47 C78 44 68 38 60 40 C52 38 42 44 32 47 C34 33 46 22 60 22 Z" fill={p.mask ?? '#2B211B'} />
        {/* tan eyebrow pips */}
        <Ellipse cx={46} cy={38} rx={4.2} ry={2.4} fill={p.furLight} />
        <Ellipse cx={74} cy={38} rx={4.2} ry={2.4} fill={p.furLight} />
        {/* iconic black muzzle mask */}
        <Path d="M60 44 C70 44 77 52 78 63 C78 73 70 78 60 78 C50 78 42 73 42 63 C42 52 50 44 60 44 Z" fill={p.mask ?? '#2B211B'} />
        {/* subtle tan lower cheek rim */}
        <Circle cx={35} cy={61} r={4.2} fill={p.pink} opacity={0.32} />
        <Circle cx={85} cy={61} r={4.2} fill={p.pink} opacity={0.32} />
        {/* soft dark eye sockets */}
        <Ellipse cx={46} cy={50} rx={6.4} ry={6.0} fill={p.furLight} opacity={0.45} />
        <Ellipse cx={74} cy={50} rx={6.4} ry={6.0} fill={p.furLight} opacity={0.45} />
        <DogEyes mood={faceMood} eyeColor={p.eye} />
        <DogMouth nose={p.nose} pink={p.pink} ink="#F4E3CC" tongue={showTongue} />
      </G>
    );
  }

  if (p.breed === 'pug') {
    return (
      <G>
        {/* velvety dark folded pug ears close to the round head */}
        <Path d="M36 28 C19 25 14 48 22 60 C27 65 34 55 37 42 Z" fill={p.ear} />
        <Path d="M84 28 C101 25 106 48 98 60 C93 65 86 55 83 42 Z" fill={p.ear} />
        {/* wide squished fawn head */}
        <Ellipse cx={60} cy={52} rx={34} ry={29} fill={p.fur} />
        {/* lighter forehead sheen */}
        <Ellipse cx={60} cy={32} rx={16} ry={6} fill={p.furLight} opacity={0.45} />
        {/* classic pug forehead frown wrinkles */}
        <G stroke={p.furDark} strokeWidth={2.0} strokeLinecap="round" fill="none" opacity={0.78}>
          <Path d="M44 33 Q60 27 76 33" />
          <Path d="M47 38.5 Q60 33.5 73 38.5" />
          <Path d="M53 43 Q60 40 67 43" />
        </G>
        {/* flat velvety dark muzzle mask */}
        <Ellipse cx={60} cy={63.5} rx={18.5} ry={13.5} fill={p.mask ?? '#302620'} />
        {/* cheek beauty marks */}
        <Circle cx={38} cy={63} r={2.2} fill={p.furDark} opacity={0.55} />
        <Circle cx={82} cy={63} r={2.2} fill={p.furDark} opacity={0.55} />
        {/* big soulful round pug eyes */}
        <DogEyes mood={faceMood} eyeColor={p.eye} bigRound />
        <DogMouth nose={p.nose} pink={p.pink} ink="#F4E5D2" tongue={showTongue} />
      </G>
    );
  }

  if (p.breed === 'beagle') {
    return (
      <G>
        {/* long velvety dark-brown drop ears */}
        <Path d="M35 30 C13 33 10 75 24 81 C35 84 40 64 38 45 Z" fill={p.ear} />
        <Path d="M85 30 C107 33 110 75 96 81 C85 84 80 64 82 45 Z" fill={p.ear} />
        {/* warm chestnut-tan crown & cheeks */}
        <Path d="M60 22 C81 22 93 36 93 52 C93 69 79 80 60 80 C41 80 27 69 27 52 C27 36 39 22 60 22 Z" fill={p.fur} />
        {/* classic Beagle white forehead blaze broadening into muzzle */}
        <Path d="M60 22 C65 22 67 34 66 47 C74 49 82 55 82 65 C82 74 72 79 60 79 C48 79 38 74 38 65 C38 55 46 49 54 47 C53 34 55 22 60 22 Z" fill={p.cream} />
        {/* subtle chestnut eyebrow patches */}
        <Ellipse cx={45} cy={43} rx={7} ry={4.5} fill={p.furLight} opacity={0.35} />
        <Ellipse cx={75} cy={43} rx={7} ry={4.5} fill={p.furLight} opacity={0.35} />
        {/* rosy cheeks */}
        <Circle cx={38} cy={62} r={4.2} fill={p.pink} opacity={0.38} />
        <Circle cx={82} cy={62} r={4.2} fill={p.pink} opacity={0.38} />
        <DogEyes mood={faceMood} eyeColor={p.eye} />
        <DogMouth nose={p.nose} pink={p.pink} tongue={showTongue} />
      </G>
    );
  }

  if (p.breed === 'shihtzu') {
    return (
      <G>
        {/* fluffy caramel ear tufts */}
        <Path d="M35 34 C16 38 14 70 27 75 C36 77 39 61 38 46 Z" fill={p.ear} />
        <Path d="M85 34 C104 38 106 70 93 75 C84 77 81 61 82 46 Z" fill={p.ear} />
        {/* fluffy scalloped pearl-white cloud face */}
        <G fill={p.fur}>
          <Circle cx={60} cy={49} r={27} />
          <Circle cx={38} cy={55} r={14} />
          <Circle cx={82} cy={55} r={14} />
          <Circle cx={44} cy={66} r={12.5} />
          <Circle cx={76} cy={66} r={12.5} />
          <Ellipse cx={60} cy={66} rx={22} ry={13} />
        </G>
        {/* soft caramel cheek & eye-frame patches */}
        <Ellipse cx={42} cy={49} rx={11} ry={9} fill={p.furLight} opacity={0.55} />
        <Ellipse cx={78} cy={49} rx={11} ry={9} fill={p.furLight} opacity={0.55} />
        {/* white fluffy muzzle burst */}
        <Ellipse cx={60} cy={62.5} rx={16} ry={11} fill={p.cream} />
        {/* topknot tuft + cute berry-rose ribbon bow */}
        <Circle cx={60} cy={22} r={8.5} fill={p.fur} />
        <Path d="M60 19 L46 11 C43 17 43 22 46 27 Z" fill={p.bow ?? '#C24E6E'} />
        <Path d="M60 19 L74 11 C77 17 77 22 74 27 Z" fill={p.bow ?? '#C24E6E'} />
        <Path d="M56 23 L51 31 L58 26 Z" fill={p.bowDark ?? '#993652'} />
        <Path d="M64 23 L69 31 L62 26 Z" fill={p.bowDark ?? '#993652'} />
        <Circle cx={60} cy={19} r={3.8} fill={p.bowDark ?? '#993652'} />
        <Circle cx={60} cy={19} r={1.9} fill="#FFFFFF" opacity={0.85} />
        {/* rosy cheeks */}
        <Circle cx={35} cy={61} r={4.4} fill={p.pink} opacity={0.45} />
        <Circle cx={85} cy={61} r={4.4} fill={p.pink} opacity={0.45} />
        <DogEyes mood={faceMood} eyeColor={p.eye} />
        <DogMouth nose={p.nose} pink={p.pink} tongue={showTongue} />
      </G>
    );
  }

  // Golden Retriever
  return (
    <G>
      {/* soft feathered floppy honey ears framing the cheeks */}
      <Path d="M33 31 C14 34 12 68 25 74 C34 76 38 60 37 44 Z" fill={p.ear} />
      <Path d="M87 31 C106 34 108 68 95 74 C86 76 82 60 83 44 Z" fill={p.ear} />
      {/* golden head */}
      <Path d="M60 22 C81 22 93 36 93 52 C93 69 79 80 60 80 C41 80 27 69 27 52 C27 36 39 22 60 22 Z" fill={p.fur} />
      {/* sunny forehead highlight + tiny fur tuft */}
      <Ellipse cx={60} cy={31} rx={15} ry={6.5} fill={p.furLight} opacity={0.55} />
      <Path d="M55 23 Q60 17 65 23" fill={p.fur} />
      {/* warm cream muzzle */}
      <Ellipse cx={60} cy={63} rx={16.5} ry={11.5} fill={p.cream} />
      {/* rosy cheeks */}
      <Circle cx={37} cy={61} r={4.3} fill={p.pink} opacity={0.38} />
      <Circle cx={83} cy={61} r={4.3} fill={p.pink} opacity={0.38} />
      <DogEyes mood={faceMood} eyeColor={p.eye} />
      <DogMouth nose={p.nose} pink={p.pink} tongue={showTongue} />
    </G>
  );
}

function PawPads({ x, p }: { x: number; p: DogPalette }) {
  return (
    <G>
      <Ellipse cx={x} cy={86} rx={10.5} ry={6.5} fill={p.pawFill} />
      <G stroke={p.pawLine} strokeWidth={1.6} strokeLinecap="round">
        <Path d={`M${x - 3} 83 V88`} />
        <Path d={`M${x + 3} 83 V88`} />
      </G>
    </G>
  );
}

function makeDogMascot(p: DogPalette) {
  return memo(function DogMascot({ size, mood = 'hello' }: MascotProps) {
    if (mood === 'head') {
      return (
        <Svg width={size} height={size * 0.92} viewBox="14 6 92 78" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <DogHead mood="head" p={p} />
        </Svg>
      );
    }
    if (mood === 'peek') {
      return (
        <Svg width={size} height={size * 0.78} viewBox="0 0 120 94" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <DogHead mood="peek" p={p} />
          <PawPads x={43} p={p} />
          <PawPads x={77} p={p} />
        </Svg>
      );
    }
    return (
      <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {/* wagging tail */}
        <Path d="M84 105 C103 104 109 88 102 78" stroke={p.breed === 'shihtzu' ? p.ear : p.furDark} strokeWidth={8.5} strokeLinecap="round" fill="none" />
        {/* body */}
        <Path d="M34 113 C30 92 38 72 60 72 C82 72 90 92 86 113 Z" fill={p.fur} />
        <Ellipse cx={60} cy={99} rx={13} ry={13} fill={p.cream} />
        <Ellipse cx={49} cy={112} rx={8.5} ry={5.5} fill={p.cream} />
        <Ellipse cx={71} cy={112} rx={8.5} ry={5.5} fill={p.cream} />
        <DogHead mood={mood} p={p} />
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

export const GoldenMascot = makeDogMascot({
  breed: 'golden',
  fur: '#E6A641',
  furLight: '#F9CF78',
  furDark: '#AD6F1C',
  ear: '#CA8424',
  cream: '#FFF5DF',
  eye: '#2A1D12',
  nose: '#2B1E18',
  pink: '#F28E99',
  pawFill: '#E6A641',
  pawLine: '#AD6F1C',
});

export const HuskyMascot = makeDogMascot({
  breed: 'husky',
  fur: '#4D6178',
  furLight: '#7C93AC',
  furDark: '#2E3D4D',
  ear: '#3F5268',
  earInner: '#F1BAC3',
  cream: '#F7FAFE',
  eye: '#36B2F0',
  nose: '#20262E',
  pink: '#F19BA6',
  pawFill: '#F7FAFE',
  pawLine: '#9DB0C4',
});

export const ShepherdMascot = makeDogMascot({
  breed: 'shepherd',
  fur: '#CC8B48',
  furLight: '#E8B173',
  furDark: '#7C4B1F',
  ear: '#2B221D',
  earInner: '#C69069',
  cream: '#F6E4CC',
  mask: '#2E231D',
  eye: '#331F12',
  nose: '#1A1410',
  pink: '#EE8F98',
  pawFill: '#CC8B48',
  pawLine: '#7C4B1F',
});

export const PugMascot = makeDogMascot({
  breed: 'pug',
  fur: '#DDBB8D',
  furLight: '#F0D8B4',
  furDark: '#927044',
  ear: '#332922',
  cream: '#F6EAD9',
  mask: '#332922',
  eye: '#1D1612',
  nose: '#19120E',
  pink: '#F0909A',
  pawFill: '#DDBB8D',
  pawLine: '#927044',
});

export const BeagleMascot = makeDogMascot({
  breed: 'beagle',
  fur: '#C9783B',
  furLight: '#E69F63',
  furDark: '#86461A',
  ear: '#4A2B1A',
  cream: '#FFF9F2',
  eye: '#2D1D13',
  nose: '#221712',
  pink: '#F2969F',
  pawFill: '#FFF9F2',
  pawLine: '#C69F81',
});

export const ShihTzuMascot = makeDogMascot({
  breed: 'shihtzu',
  fur: '#FFF8F0',
  furLight: '#DBB187',
  furDark: '#B88352',
  ear: '#C9925D',
  cream: '#FFFFFF',
  eye: '#261913',
  nose: '#211612',
  pink: '#F39BAE',
  bow: '#C24E6E',
  bowDark: '#963450',
  pawFill: '#FFF8F0',
  pawLine: '#C9A98C',
});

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

/** Pointy dog ears (kept exported for compatibility). */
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

/** Floppy dog ears (kept exported for compatibility). */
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

/** Cute topknot bow accent (kept exported for compatibility). */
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
