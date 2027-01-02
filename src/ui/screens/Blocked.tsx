import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { listBlocked, setBlocked } from '../../db/repo';
import { Avatar, Button, Empty, useBottomInset } from '../components';
import { toast } from '../dialogs';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

export function BlockedScreen({ navigation }: RootProps<'Blocked'>) {
  const { colors } = useTheme();
  const bottomPad = useBottomInset(24);
  const { data } = useLive(listBlocked, [], ['blocked']);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-blocked">
      <FlatList
        data={data ?? []}
        keyExtractor={(t) => t.key}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        ListHeaderComponent={
          <Text style={{ color: colors.textMuted, margin: 16, fontSize: 13 }}>
            Messages from blocked senders are still saved but do not notify you and stay out of your inbox. Find them under the Spam filter.
          </Text>
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <Pressable
              style={styles.who}
              onPress={() => navigation.navigate('Thread', { key: item.key, name: item.name })}
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.name ?? item.key}`}
            >
              <Avatar name={item.name ?? item.key} seed={item.key} isPhone={item.is_phone === 1} size={40} />
              <Text style={{ marginLeft: 12, color: colors.text, fontSize: 15, flex: 1 }} numberOfLines={1}>{item.name ?? item.key}</Text>
            </Pressable>
            <Button
              title="Unblock"
              variant="outline"
              style={{ minHeight: 40 }}
              testID={`unblock-${item.key}`}
              accessibilityLabel={`Unblock ${item.name ?? item.key}`}
              onPress={async () => {
                await setBlocked(item.key, false);
                toast('Unblocked');
              }}
            />
          </View>
        )}
        ListEmptyComponent={<Empty icon="ban-outline" title="No blocked senders" body="Block a sender from the conversation menu or by long pressing it in the list." testID="blocked-empty" />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44 },
});
