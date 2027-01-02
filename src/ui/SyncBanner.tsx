import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useSyncState } from '../db/sync';
import { ProgressBar } from './components';
import { useTheme } from './theme';

const LABELS: Record<string, string> = {
  import: 'Importing your messages',
  incremental: 'Checking for new messages',
  demo: 'Loading sample data',
  reanalyze: 'Upgrading your data…',
  rebuild: 'Rebuilding from SMS',
};

/** Shown at the top of lists while a sync runs; the rest of the app stays usable. */
export function SyncBanner() {
  const s = useSyncState();
  const { colors } = useTheme();
  if (s.phase === 'idle' && s.error) {
    return (
      <View style={[styles.wrap, { backgroundColor: colors.dangerSoft }]} testID="sync-error" accessibilityLiveRegion="polite">
        <Text style={{ color: colors.text, fontSize: 13 }}>Couldn’t read new messages: {s.error}</Text>
      </View>
    );
  }
  if (s.phase === 'idle' || (s.phase === 'incremental' && s.processed === 0)) return null;
  const label = LABELS[s.phase] ?? 'Syncing';
  const count = s.total ? `${s.processed.toLocaleString()} of ${s.total.toLocaleString()}` : `${s.processed.toLocaleString()} messages`;
  return (
    <View
      style={[styles.wrap, { backgroundColor: colors.primarySoft }]}
      testID="sync-banner"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${label}, ${count}`}
    >
      <View style={styles.row}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={[styles.text, { color: colors.text }]}>{label}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{count}</Text>
      </View>
      {s.total ? <ProgressBar ratio={s.processed / s.total} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  text: { flex: 1, marginLeft: 10, fontSize: 13, fontWeight: '600' },
});
