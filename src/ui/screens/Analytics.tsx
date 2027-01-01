import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import {
  aggregateSpendSeries,
  analyticsWindow,
  CASH_ACCOUNT_KEY,
  comparePeriods,
  computeCashFlow,
  previousBucketRange,
  topMerchants,
  type Granularity,
  type SpendBucket,
} from '../../db/ledger';
import { useLive } from '../../db/events';
import { latestTxnAt, ledgerBetween, listAccounts } from '../../db/repo';
import { displayAccountIssuer } from '../AccountCard';
import { categoryOf, CategoryIcon, Empty, Ionicons, ProgressBar, SectionTitle, useCardStyle } from '../components';
import type { AccountRowV2 } from '../data';
import { formatPaise } from '../format';
import { NATIVE, PressableScale } from '../motion';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';
import { alpha, readable } from '../themes';

const OPTIONS: Array<{ id: Granularity; label: string }> = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];
const ORDER: Granularity[] = ['day', 'week', 'month'];

function compactRupees(paise: number): string {
  const r = Math.abs(paise) / 100;
  if (r >= 100_000) return `₹${(r / 100_000).toFixed(r >= 1_000_000 ? 0 : 1)}L`;
  if (r >= 1_000) return `₹${(r / 1_000).toFixed(r >= 10_000 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
}

/**
 * Pure offline SVG bar chart with tappable bars for inspecting any day/week/month bucket.
 * Omits distracting left-side Y-axis clutter so a single spike never overwhelms the header.
 */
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
  const chartW = Math.max(280, winW - 52);
  const chartH = 180;
  const padTop = 24;
  const padBottom = 28;
  const padLeft = 8;
  const padRight = 8;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;

  const maxVal = Math.max(100_00, ...buckets.map((b) => b.totalPaise));
  const step = plotW / Math.max(1, buckets.length);
  const barW = Math.max(8, Math.min(34, step * 0.62));
  const labelEvery = buckets.length > 10 ? 2 : 1;

  return (
    <View style={{ alignItems: 'center' }} testID="analytics-chart">
      <View style={{ width: chartW, height: chartH }}>
        <Svg width={chartW} height={chartH}>
          <Line x1={padLeft} y1={padTop + plotH} x2={chartW - padRight} y2={padTop + plotH} stroke={colors.border} strokeWidth={1} />
          <Line x1={padLeft} y1={padTop + plotH * 0.5} x2={chartW - padRight} y2={padTop + plotH * 0.5} stroke={colors.border} strokeWidth={1} strokeDasharray="4 4" opacity={0.55} />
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
                {sel && b.totalPaise > 0 ? (
                  <SvgText
                    x={cx}
                    y={Math.max(12, y - 6)}
                    fill={colors.text}
                    fontSize={10}
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {compactRupees(b.totalPaise)}
                  </SvgText>
                ) : null}
                {showLabel ? (
                  <SvgText
                    x={cx}
                    y={chartH - 9}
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
 * Page 2 of Money: overall spend analytics across all accounts (bank, debit, credit card, cash).
 * Defaults to Day, shows the selected period's exact total cleanly, and supports horizontal swipe
 * between Day <-> Week <-> Month without accidentally opening a category row.
 */
export function AnalyticsScreen({ navigation }: RootProps<'Analytics'>) {
  const { colors, fonts, radii, reduceMotion } = useTheme();
  const cardStyle = useCardStyle();
  const [granularity, setGranularity] = useState<Granularity>('day');
  const [anchorNow, setAnchorNow] = useState<number>(() => Date.now());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<string>('all');
  const [merchantCat, setMerchantCat] = useState<string | null>(null);
  const pickedStart = useRef(false);
  const granRef = useRef(granularity);
  granRef.current = granularity;
  const slideX = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;

  const switchGranularity = (next: Granularity, dir?: number) => {
    if (next === granRef.current) return;
    const d = dir ?? (ORDER.indexOf(next) > ORDER.indexOf(granRef.current) ? 1 : -1);
    setGranularity(next);
    setSelectedKey(null);
    setMerchantCat(null);
    if (!reduceMotion) {
      slideX.setValue(d * 24);
      fade.setValue(0.35);
      Animated.parallel([
        Animated.spring(slideX, { toValue: 0, useNativeDriver: NATIVE, damping: 22, stiffness: 280 }),
        Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: NATIVE }),
      ]).start();
    }
  };

  // Capture horizontal swipes BEFORE child category rows can fire onPress.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, g) => {
          const idx = ORDER.indexOf(granRef.current);
          if (g.dx < -45 || g.vx < -0.4) {
            if (idx < ORDER.length - 1) switchGranularity(ORDER[idx + 1], 1);
          } else if (g.dx > 45 || g.vx > 0.4) {
            if (idx > 0) switchGranularity(ORDER[idx - 1], -1);
          }
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reduceMotion],
  );

  const win = useMemo(() => analyticsWindow(granularity, anchorNow), [granularity, anchorNow]);
  const fetchStart = useMemo(() => previousBucketRange(granularity, win.buckets[0]).start, [granularity, win.buckets]);
  const { data: ledger } = useLive(() => ledgerBetween(fetchStart, win.end), [fetchStart, win.end], ['money', 'budgets']);
  const { data: accounts } = useLive(() => listAccounts() as Promise<AccountRowV2[]>, [], ['money', 'settings']);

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

  // Build account filter chips: top-level effective accounts (merging linked debit cards & clubbed keys) + Cash if used.
  const accountOptions = useMemo(() => {
    const list = accounts ?? [];
    const linkedByParent = new Map<string, string[]>();
    for (const a of list) {
      if (a.linkedTo) {
        const arr = linkedByParent.get(a.linkedTo) ?? [];
        arr.push(a.key, ...(a.mergedKeys ?? []));
        linkedByParent.set(a.linkedTo, arr);
      }
    }
    const opts: Array<{ id: string; label: string; keys: Set<string> | null }> = [{ id: 'all', label: 'All accounts', keys: null }];
    for (const a of list) {
      if (a.linkedTo) continue;
      const keys = new Set<string>([a.key, ...(a.mergedKeys ?? []), ...(linkedByParent.get(a.key) ?? [])]);
      const base = displayAccountIssuer(a);
      const label = a.last && a.last !== '0000' ? `${base} ·${a.last}` : base;
      opts.push({ id: a.key, label, keys });
    }
    const hasCash = (ledger ?? []).some((t) => t.accountKey === CASH_ACCOUNT_KEY);
    if (hasCash) opts.push({ id: CASH_ACCOUNT_KEY, label: 'Cash', keys: new Set([CASH_ACCOUNT_KEY]) });
    return opts;
  }, [accounts, ledger]);

  const activeAccountOpt = accountOptions.find((o) => o.id === selectedAccount) ?? accountOptions[0];
  const accountKeys = activeAccountOpt?.keys ?? null;

  const buckets = useMemo(
    () => aggregateSpendSeries(ledger ?? [], granularity, anchorNow, undefined, accountKeys),
    [ledger, granularity, anchorNow, accountKeys],
  );
  const activeKey = selectedKey && buckets.some((b) => b.key === selectedKey) ? selectedKey : buckets[buckets.length - 1]?.key ?? '';
  const active = buckets.find((b) => b.key === activeKey) ?? buckets[buckets.length - 1];

  const cashFlow = useMemo(
    () => (active ? computeCashFlow(ledger ?? [], { start: active.start, end: active.end }, accountKeys) : null),
    [ledger, active, accountKeys],
  );

  const comparison = useMemo(() => {
    if (!active) return null;
    const prevRange = previousBucketRange(granularity, active);
    const prev = computeCashFlow(ledger ?? [], prevRange, accountKeys);
    return comparePeriods(active.totalPaise, prev.spentPaise);
  }, [active, granularity, ledger, accountKeys]);

  const effectiveMerchantCat = merchantCat && active?.byCategory.some((c) => c.categoryId === merchantCat) ? merchantCat : null;
  const merchants = useMemo(
    () =>
      active
        ? topMerchants(ledger ?? [], { start: active.start, end: active.end }, { limit: 8, accountKeys, categoryId: effectiveMerchantCat })
        : [],
    [ledger, active, accountKeys, effectiveMerchantCat],
  );

  const cmpText = (() => {
    if (!comparison) return null;
    if (comparison.previousPaise <= 0) {
      return comparison.currentPaise > 0 ? 'No prior spend' : 'Same as prior';
    }
    if (comparison.deltaPaise === 0) return 'Same as prior';
    const sign = comparison.deltaPaise > 0 ? '+' : '−';
    const absAmt = formatPaise(Math.abs(comparison.deltaPaise), { decimals: false });
    const pct = comparison.pctChange != null ? ` (${sign}${Math.abs(comparison.pctChange)}%)` : '';
    return `${sign}${absAmt}${pct} vs prior`;
  })();
  const cmpColor = comparison && comparison.previousPaise > 0
    ? comparison.deltaPaise > 0
      ? readable(colors.danger, colors.surfaceAlt)
      : comparison.deltaPaise < 0
        ? readable(colors.success, colors.surfaceAlt)
        : colors.onSurfaceAlt
    : colors.onSurfaceAlt;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-analytics">
      <ScrollView contentContainerStyle={{ paddingBottom: 36 }}>
        <View style={[styles.segment, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, borderRadius: radii.button }]} accessibilityRole="tablist">
          {OPTIONS.map((opt) => {
            const sel = opt.id === granularity;
            return (
              <Pressable
                key={opt.id}
                onPress={() => switchGranularity(opt.id)}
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

        {accountOptions.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
            accessibilityLabel="Filter by account"
            testID="analytics-account-filter"
          >
            {accountOptions.map((opt) => {
              const sel = opt.id === activeAccountOpt?.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setSelectedAccount(opt.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: sel }}
                  testID={`analytics-acct-${opt.id}`}
                  style={[
                    styles.acctChip,
                    {
                      borderRadius: radii.chip,
                      backgroundColor: sel ? colors.primarySoft : colors.surface,
                      borderColor: sel ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: sel ? colors.onPrimarySoft : colors.text, fontSize: 12, fontWeight: sel ? '700' : '600' }} numberOfLines={1}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View {...pan.panHandlers}>
          <Animated.View style={{ opacity: fade, transform: [{ translateX: slideX }] }}>
            <View style={[styles.chartCard, cardStyle]}>
              <View style={styles.chartHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600' }}>
                    {active ? `${active.label} · ${active.count} ${active.count === 1 ? 'txn' : 'txns'}` : 'Selected period'}
                  </Text>
                  <Text style={[fonts.display, { color: colors.text, fontSize: 28, marginTop: 2 }]} testID="analytics-total">
                    {formatPaise(active?.totalPaise ?? 0, { decimals: false })}
                  </Text>
                  {cmpText ? (
                    <View style={[styles.cmpBadge, { backgroundColor: colors.surfaceAlt }]} testID="analytics-comparison">
                      <Text style={{ color: cmpColor, fontSize: 11, fontWeight: '700' }}>{cmpText}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
                  Swipe left / right
                </Text>
              </View>
              <SpendBarChart buckets={buckets} selectedKey={activeKey} onSelect={setSelectedKey} />
            </View>

            {cashFlow ? (
              <View style={[styles.cashCard, cardStyle]} testID="analytics-cashflow">
                <View style={styles.cfCol}>
                  <Text style={[styles.cfLabel, { color: colors.textMuted }]}>SPENT</Text>
                  <Text style={[styles.cfVal, { color: colors.danger }]} numberOfLines={1} adjustsFontSizeToFit>
                    {formatPaise(cashFlow.spentPaise, { decimals: false })}
                  </Text>
                </View>
                <View style={[styles.cfDiv, { backgroundColor: colors.border }]} />
                <View style={styles.cfCol}>
                  <Text style={[styles.cfLabel, { color: colors.textMuted }]}>RECEIVED</Text>
                  <Text style={[styles.cfVal, { color: colors.success }]} numberOfLines={1} adjustsFontSizeToFit>
                    {formatPaise(cashFlow.receivedPaise, { decimals: false })}
                  </Text>
                </View>
                <View style={[styles.cfDiv, { backgroundColor: colors.border }]} />
                <View style={styles.cfCol}>
                  <Text style={[styles.cfLabel, { color: colors.textMuted }]}>NET</Text>
                  <Text
                    style={[
                      styles.cfVal,
                      { color: cashFlow.netPaise < 0 ? colors.danger : cashFlow.netPaise > 0 ? colors.success : colors.text },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {formatPaise(cashFlow.netPaise, { decimals: false, sign: cashFlow.netPaise > 0 })}
                  </Text>
                </View>
              </View>
            ) : null}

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

                {active.byCategory.length > 0 ? (
                  <>
                    <SectionTitle
                      right={
                        effectiveMerchantCat ? (
                          <Pressable
                            onPress={() => setMerchantCat(null)}
                            accessibilityRole="button"
                            hitSlop={8}
                            style={{ marginRight: 8 }}
                            testID="analytics-merchants-clear-cat"
                          >
                            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Clear filter</Text>
                          </Pressable>
                        ) : null
                      }
                    >
                      Top merchants
                    </SectionTitle>
                    {active.byCategory.length > 1 ? (
                      <View style={styles.catFilterWrap}>
                        {active.byCategory.slice(0, 8).map((c) => {
                          const cat = categoryOf(c.categoryId);
                          const sel = effectiveMerchantCat === c.categoryId;
                          return (
                            <Pressable
                              key={c.categoryId}
                              onPress={() => setMerchantCat((cur) => (cur === c.categoryId ? null : c.categoryId))}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: sel }}
                              testID={`analytics-mcat-${c.categoryId}`}
                              style={[
                                styles.miniChip,
                                {
                                  borderRadius: radii.chip,
                                  backgroundColor: sel ? colors.primarySoft : colors.surface,
                                  borderColor: sel ? colors.primary : colors.border,
                                },
                              ]}
                            >
                              <Text style={{ color: sel ? colors.onPrimarySoft : colors.text, fontSize: 11, fontWeight: sel ? '700' : '600' }}>
                                {cat.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                    <View style={[styles.cats, cardStyle]} testID="analytics-merchants">
                      {merchants.length === 0 ? (
                        <Text style={{ color: colors.textMuted, fontSize: 13, padding: 14 }}>No merchant spend in this selection.</Text>
                      ) : (
                        merchants.map((m, i) => (
                          <View
                            key={m.key}
                            style={[
                              styles.merchantRow,
                              i < merchants.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                            ]}
                          >
                            <View style={{ flex: 1, marginRight: 10 }}>
                              <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }} numberOfLines={1}>
                                {m.name}
                              </Text>
                              <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 1 }}>
                                {m.count} {m.count === 1 ? 'transaction' : 'transactions'}
                              </Text>
                            </View>
                            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>
                              {formatPaise(m.paise, { decimals: false })}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  </>
                ) : null}
              </>
            ) : null}
          </Animated.View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', marginHorizontal: 12, marginTop: 12, padding: 3, borderWidth: 1 },
  segBtn: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  filterRow: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 2, gap: 8 },
  acctChip: { paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, minHeight: 34, justifyContent: 'center' },
  chartCard: { marginHorizontal: 12, marginTop: 12, padding: 14 },
  chartHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  cmpBadge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, marginTop: 6 },
  cashCard: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 10, paddingVertical: 12, paddingHorizontal: 8 },
  cfCol: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  cfDiv: { width: StyleSheet.hairlineWidth, height: 32 },
  cfLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  cfVal: { fontSize: 16, fontWeight: '800', marginTop: 3 },
  emptyBox: { marginHorizontal: 12, paddingVertical: 12 },
  cats: { marginHorizontal: 12, paddingVertical: 4, overflow: 'hidden' },
  catRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, minHeight: 58 },
  catFilterWrap: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, marginBottom: 8, gap: 6 },
  miniChip: { paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1 },
  merchantRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, minHeight: 48 },
});
