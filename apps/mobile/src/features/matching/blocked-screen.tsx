import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { spacing } from '@/theme';
import { useBlocks, useUnblock } from './api';

export function BlockedScreen() {
  const blocks = useBlocks();
  const unblock = useUnblock();
  return (
    <Page title="Blocked people" error={unblock.error ?? blocks.error}>
      <AppText color="textMuted">
        You and these people don’t see each other. Unblocking does not bring back a match.
      </AppText>
      {blocks.isPending && <ActivityIndicator />}
      {blocks.data?.items.length === 0 && <AppText>You haven’t blocked anyone.</AppText>}
      {blocks.data?.items.map((person) => (
        <View key={person.userId} style={styles.row}>
          <AppText style={styles.fill}>{person.displayName}</AppText>
          <Button
            kind="quiet"
            label={`Unblock ${person.displayName}`}
            busy={unblock.isPending && unblock.variables === person.userId}
            onPress={() => {
              unblock.mutate(person.userId);
            }}
          />
        </View>
      ))}
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
  fill: { flex: 1 },
});
