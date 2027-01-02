import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { recalculateAccounts, type RecalcResult } from '../db/sync';
import { Button, Ionicons, ProgressBar, Sheet } from './components';
import { errorText, info } from './dialogs';
import { formatPaise } from './format';
import { useTheme } from './theme';

/**
 * Reusable sheet for recalculating one account or all accounts from stored SMS.
 * Never deletes messages, preserves user edits/cash/clubbing/names, and keeps
 * "Also remove my balance adjustments" unticked by default.
 */
export function RecalculateSheet({
  visible,
  accountKey,
  accountLabel,
  onClose,
}: {
  visible: boolean;
  accountKey?: string | null;
  accountLabel?: string | null;
  onClose: () => void;
}) {
  const { colors, fonts } = useTheme();
  const [removeAdj, setRemoveAdj] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [result, setResult] = useState<RecalcResult | null>(null);

  const resetAndClose = () => {
    if (running) return;
    setResult(null);
    setRemoveAdj(false);
    setProgress({ done: 0, total: 0 });
    onClose();
  };

  const run = async () => {
    if (running) return;
    setRunning(true);
    setResult(null);
    setProgress({ done: 0, total: 0 });
    try {
      const res = await recalculateAccounts({
        accountKey: accountKey ?? null,
        removeAdjustments: removeAdj,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setResult(res);
    } catch (e) {
      info('Recalculate failed', `${errorText(e)}\n\nNo figures were changed.`);
    } finally {
      setRunning(false);
    }
  };

  const ratio = progress.total > 0 ? progress.done / progress.total : 0;
  const title = accountKey ? `Recalculate ${accountLabel || 'account'}` : 'Recalculate all accounts';

  return (
    <Sheet visible={visible} onClose={resetAndClose} title={title} testID="recalc-sheet">
      <View style={styles.body}>
        {!running && !result ? (
          <>
            <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19 }}>
              Re-reads stored SMS to update account matching, balances, card outstanding, opening/closing,
              monthly totals, Analytics and budgets.
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 8 }}>
              Messages (including app-only sent copies), categories, account choices, excluded items, cash
              entries, clubbing and custom names are kept.
            </Text>
            <Pressable
              onPress={() => setRemoveAdj((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: removeAdj }}
              testID="recalc-remove-adjustments"
              style={[styles.checkRow, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            >
              <Ionicons
                name={removeAdj ? 'checkbox' : 'square-outline'}
                size={22}
                color={removeAdj ? colors.danger : colors.textMuted}
              />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>
                  Also remove my balance adjustments
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                  Unticked by default. Your manual corrections stay unless you tick this.
                </Text>
              </View>
            </Pressable>
            <Button
              title={accountKey ? 'Recalculate account' : 'Recalculate all accounts'}
              icon="refresh-outline"
              onPress={() => void run()}
              style={{ marginTop: 16 }}
              testID="recalc-start"
            />
          </>
        ) : null}

        {running ? (
          <View style={styles.progressWrap} testID="recalc-progress">
            <ActivityIndicator size="small" color={colors.primary} style={{ marginBottom: 10 }} />
            <Text style={[fonts.heading, { color: colors.text, fontSize: 15, letterSpacing: 0 }]}>
              Recalculating from stored SMS…
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4, marginBottom: 12 }}>
              {progress.total > 0 ? `${progress.done} of ${progress.total} messages` : 'Preparing…'}
            </Text>
            <ProgressBar ratio={ratio} color={colors.primary} />
          </View>
        ) : null}

        {result ? (
          <View testID="recalc-result">
            <Text style={[fonts.heading, { color: colors.text, fontSize: 15, letterSpacing: 0 }]}>
              Done · {result.processed} messages checked
            </Text>
            {result.removedAdjustments > 0 ? (
              <Text style={{ color: colors.danger, fontSize: 12, marginTop: 4 }}>
                Removed {result.removedAdjustments} balance {result.removedAdjustments === 1 ? 'adjustment' : 'adjustments'}.
              </Text>
            ) : null}
            <View style={[styles.diffBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
              {result.diffs.map((d) => {
                const oldText = d.oldPaise != null ? formatPaise(d.oldPaise) : '—';
                const newText = d.newPaise != null ? formatPaise(d.newPaise) : '—';
                return (
                  <View key={d.accountKey} style={[styles.diffRow, { borderBottomColor: colors.border }]} testID={`recalc-diff-${d.accountKey}`}>
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                      {d.label}
                    </Text>
                    <Text style={{ color: d.changed ? colors.primary : colors.textMuted, fontSize: 12, fontWeight: d.changed ? '700' : '500', marginLeft: 8 }}>
                      {d.changed ? `${oldText} → ${newText}` : `${newText} (unchanged)`}
                    </Text>
                  </View>
                );
              })}
            </View>
            <Button title="Done" onPress={resetAndClose} style={{ marginTop: 14 }} testID="recalc-done" />
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingBottom: 8 },
  checkRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  progressWrap: { alignItems: 'center', paddingVertical: 18 },
  diffBox: { marginTop: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  diffRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
