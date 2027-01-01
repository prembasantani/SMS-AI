import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import { aggregateSpendSeries, analyticsWindow, type Granularity, type SpendBucket } from '../../db/ledger';
import { useLive } from '../../db/events';
import { latestTxnAt, ledgerBetween } from '../../db/repo';
import { categoryOf, CategoryIcon, Empty, Ionicons, ProgressBar, SectionTitle, useCardStyle } from '../components';
import { formatPaise } from '../format';
import { PressableScale } from '../motion';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';
import { alpha } from '../themes';

const OPTIONS: Array<{ id: Granularity; label: string }> = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];

function compactRupees(paise: number): string {
  const r = Math.abs(paise) / 100;
  if (r >= 100_000) return `₹${(r / 100_000).toFixed(r >= 1_000_000 ? 0 : 1)}L`;
  if (r >= 1_000) return `₹${(r / 1_000).toFixed(r >= 10_000 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
}

/** Pure offline SVG bar chart with tappable bars for inspecting any day/week/month bucket. */
function SpendBarChart({
  buckets,
  selectedKey,
  onSelect,
}: {
  buckets: SpendBucket[];
  selectedKey: string;
  onSelect: (key: string) => void;
}) {
  const { colors } = useTheme();
  const { width: winW } = useWindowDimensions();
  const chartW = Math.max(280, winW - 56);
  const chartH = 190;
  const padTop = 18;
  const padBottom = 30;
  const padLeft = 44;
  const padRight = 8;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;

  const maxVal = Math.max(100_00, ...buckets.map((b) => b.totalPaise));
  const step = plotW / Math.max(1, buckets.length);
  const barW = Math.max(8, Math.min(34, step * 0.62));
  const ticks = [0, 0.5, 1];
  const labelEvery = buckets.length > 10 ? 2 : 1;

  return (
    <View style={{ alignItems: 'center' }} testID="analytics-chart">
      <View style={{ width: chartW, height: chartH }}>
        <Svg width={chartW} height={chartH}>
          {ticks.map((t) => {
            const y = padTop + plotH * (1 - t);
            return (
              <React.Fragment key={t}>
                <Line x1={padLeft} y1={y} x2={chartW - padRight} y2={y} stroke={colors.border} strokeWidth={1} strokeDasharray={t === 0 ? undefined : '4 4'} />
                <SvgText x={padLeft - 6} y={y + 4} fill={colors.textMuted} fontSize={10} textAnchor="end">
                  {t === 0 ? '₹0' : compactRupees(maxVal * t)}
                </SvgText>
              </React.Fragment>
            );
          })}
          {buckets.map((b, i) => {
            const ratio = b.totalPaise / maxVal;
            const h = b.totalPaise > 0 ? Math.max(4, ratio * plotH) : 2;
            const cx = padLeft + step * i + step / 2;
            const x = cx - barW / 2;
            const y = padTop + plotH - h;
            const sel = b.key === selectedKey;
            const fill = sel ? colors.accent : b.totalPaise > 0 ? alpha(colors.primary, 0.42) : colors.border;
            const showLabel = i % labelEvery === 0 || i === buckets.length - 1 || sel;
            return (
              <React.Fragment key={b.key}>
                <Rect x={x} y={y} width={barW} height={h} rx={Math.min(6, barW / 3)} fill={fill} />
                {showLabel ? (
                  <SvgText
                    x={cx}
                    y={chartH - 10}
                    fill={sel ? colors.text : colors.textMuted}
                    fontSize={10}
                    fontWeight={sel ? '700' : '400'}
                    textAnchor="middle"
                  >
                    {b.shortLabel}
                  </SvgText>
                ) : null}
              </React.Fragment>
            );
          })}
        </Svg>
        {/* Transparent touch columns overlaid on top of SVG so bars are effortless to tap on Android & Web. */}
        <View style={[StyleSheet.absoluteFill, { left: padLeft, right: padRight, flexDirection: 'row' }]}>
          {buckets.map((b) => (
            <Pressable
              key={b.key}
              onPress={() => onSelect(b.key)}
              accessibilityRole="button"
              accessibilityLabel={`${b.label}: ${formatPaise(b.totalPaise)}`}
              testID={`analytics-bar-${b.key}`}
              style={{ flex: 1, height: chartH }}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

/**
 * Page 2 of Money: overall spend analytics across all accounts (bank, debit, credit card, cash)
 * with Day / Week / Month SVG bar charts and ranked category breakdown.
 */
export function AnalyticsScreen({ navigation }: RootProps<'Analytics'>) {
  const { colors, fonts, radii } = useTheme();
  const cardStyle = useCardStyle();
  const [granularity, setGranularity] = useState<Granularity>('month');
  const [anchorNow, setAnchorNow] = useState<number>(() => Date.now());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const pickedStart = useRef(false);

  const win = useMemo(() => analyticsWindow(granularity, anchorNow), [granularity, anchorNow]);
  const { data: ledger } = useLive(() => ledgerBetween(win.start, win.end), [win.start, win.end], ['money', 'budgets']);

  // Anchor to the latest transaction when the current window is empty (e.g. demo data from past months).
  useEffect(() => {
    if (pickedStart.current || ledger === undefined) return;
    pickedStart.current = true;
    const hasSpend = ledger.some((t) => t.direction === 'debit' && !t.isTransfer && !t.excluded && t.duplicateOf == null);
    if (hasSpend) return;
    void latestTxnAt().then((t) => {
      if (t != null && t < win.start) setAnchorNow(t);
    });
  }, [ledger, win.start]);

  const buckets = useMemo(() => aggregateSpendSeries(ledger ?? [], granularity, anchorNow), [ledger, granularity, anchorNow]);
  const activeKey = selectedKey && buckets.some((b) => b.key === selectedKey) ? selectedKey : buckets[buckets.length - 1]?.key ?? '';
  const active = buckets.find((b) => b.key === activeKey) ?? buckets[buckets.length - 1];

  const totalWindow = buckets.reduce((s, b) => s + b.totalPaise, 0);
  const activeBuckets = buckets.filter((b) => b.totalPaise > 0).length;
  const avgPaise = activeBuckets > 0 ? Math.round(totalWindow / activeBuckets) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-analytics">
      <ScrollView contentContainerStyle={{ paddingBottom: 36 }}>
        <View style={[styles.segment, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, borderRadius: radii.button }]} accessibilityRole="tablist">
          {OPTIONS.map((opt) => {
            const sel = opt.id === granularity;
            return (
              <Pressable
                key={opt.id}
                onPress={() => {
                  setGranularity(opt.id);
                  setSelectedKey(null);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: sel }}
                testID={`analytics-${opt.id}`}
                style={[styles.segBtn, { borderRadius: Math.max(8, radii.button - 3) }, sel && { backgroundColor: colors.accent }]}
              >
                <Text style={{ color: sel ? colors.onAccent : colors.textMuted, fontWeight: '700', fontSize: 14 }}>{opt.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.chartCard, cardStyle]}>
          <View style={styles.chartHeader}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600' }}>
                {granularity === 'day' ? 'Last 14 days' : granularity === 'week' ? 'Last 8 weeks' : 'Last 6 months'} · all accounts
              </Text>
              <Text style={[fonts.display, { color: colors.text, fontSize: 26, marginTop: 2 }]} testID="analytics-total">
                {formatPaise(totalWindow, { decimals: false })}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>Avg / active {granularity}</Text>
              <Text style={[fonts.heading, { color: colors.primary, fontSize: 15, marginTop: 2, letterSpacing: 0 }]}>
                {formatPaise(avgPaise, { decimals: false })}
              </Text>
            </View>
          </View>
          <SpendBarChart buckets={buckets} selectedKey={activeKey} onSelect={setSelectedKey} />
        </View>

        {active ? (
          <>
            <SectionTitle
              right={
                <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600', marginRight: 8 }}>
                  {active.count} {active.count === 1 ? 'txn' : 'txns'}
                </Text>
              }
            >
              {active.label} · {formatPaise(active.totalPaise, { decimals: false })}
            </SectionTitle>
            {active.byCategory.length === 0 ? (
              <View style={[styles.emptyBox, cardStyle]}>
                <Empty icon="bar-chart-outline" title={`No spending in ${active.label}`} body="Tap another bar above to inspect its breakdown." />
              </View>
            ) : (
              <View style={[styles.cats, cardStyle]}>
                {active.byCategory.map((c) => {
                  const cat = categoryOf(c.categoryId);
                  const share = active.totalPaise > 0 ? c.paise / active.totalPaise : 0;
                  return (
                    <PressableScale
                      key={c.categoryId}
                      onPress={() => navigation.navigate('Category', { categoryId: c.categoryId, monthStart: active.start })}
                      accessibilityRole="button"
                      accessibilityLabel={`${cat.name}: ${formatPaise(c.paise)}, ${Math.round(share * 100)} percent`}
                      testID={`analytics-category-${c.categoryId}`}
                      scaleTo={0.985}
                      pressedStyle={{ backgroundColor: colors.surfaceAlt }}
                      style={styles.catRow}
                    >
                      <CategoryIcon id={c.categoryId} size={38} />
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                          <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }} numberOfLines={1}>
                            {cat.name}
                          </Text>
                          <Text style={{ color: colors.textMuted, fontSize: 12, marginRight: 8 }}>{Math.round(share * 100)}%</Text>
                          <Text style={{ color: colors.text, fontWeight: '800' }}>{formatPaise(c.paise, { decimals: false })}</Text>
                        </View>
                        <ProgressBar ratio={share} color={cat.color} height={6} />
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} style={{ marginLeft: 6 }} />
                    </PressableScale>
                  );
                })}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', marginHorizontal: 12, marginTop: 12, padding: 3, borderWidth: 1 },
  segBtn: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  chartCard: { marginHorizontal: 12, marginTop: 12, padding: 14 },
  chartHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 },
  emptyBox: { marginHorizontal: 12, paddingVertical: 12 },
  cats: { marginHorizontal: 12, paddingVertical: 4, overflow: 'hidden' },
  catRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, minHeight: 58 },
});
