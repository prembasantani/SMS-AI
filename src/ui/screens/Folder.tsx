import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { deleteThread, listFolder, setThreadFolder, type ThreadFolder, type ThreadRow } from '../../db/repo';
import { Avatar, Button, Empty, IconButton, useBottomInset } from '../components';
import { confirm, errorText, info, toast } from '../dialogs';
import { listTime } from '../format';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

const NOTE: Record<ThreadFolder, string> = {
  archived: 'Archived chats are kept out of the inbox. A new message brings the chat back.',
  deleted: 'Deleted chats are still on this phone until you remove them forever. Their transactions stay in Money until then.',
};

/** Archived and Deleted chats. */
export function FolderScreen({ route, navigation }: RootProps<'Folder'>) {
  const { folder } = route.params;
  const { colors } = useTheme();
  const bottomPad = useBottomInset(24);
  const { data } = useLive(() => listFolder(folder), [folder], ['messages']);

  const forever = async (t: ThreadRow) => {
    if (!(await confirm('Delete forever?', `All ${t.total} messages from ${t.name} and the transactions read from them will be removed from this phone.`, 'Delete', true))) return;
    try {
      await deleteThread(t.key);
    } catch (e) {
      info('Could not delete', errorText(e));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID={`screen-${folder}`}>
      <FlatList
        data={data ?? []}
        keyExtractor={(t) => t.key}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        ListHeaderComponent={<Text style={{ color: colors.textMuted, margin: 16, fontSize: 13 }}>{NOTE[folder]}</Text>}
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <Pressable style={styles.who} onPress={() => navigation.navigate('Thread', { key: item.key, name: item.name, address: item.address })} accessibilityRole="button" accessibilityLabel={`Open ${item.name}`}>
              <Avatar name={item.name} seed={item.key} isPhone={item.is_phone === 1} size={40} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{item.name}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 13 }} numberOfLines={1}>{listTime(item.last_date)} · {item.last_body}</Text>
              </View>
            </Pressable>
            <Button
              title="Restore"
              variant="outline"
              compact
              testID={`restore-${item.key}`}
              onPress={async () => {
                await setThreadFolder(item.key, null);
                toast('Restored');
              }}
            />
            {folder === 'deleted' ? <IconButton icon="trash-outline" label={`Delete ${item.name} forever`} color={colors.danger} onPress={() => void forever(item)} testID={`forever-${item.key}`} /> : null}
          </View>
        )}
        ListEmptyComponent={<Empty icon={folder === 'archived' ? 'archive-outline' : 'trash-outline'} title={folder === 'archived' ? 'Nothing archived' : 'Nothing deleted'} testID="folder-empty" />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44, marginRight: 8 },
});
