import { useRouter } from 'expo-router';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { spacing, useTheme } from '@/theme';
import { PersonCard } from '../nearby/person-card';
import { useMatchProfile, useUnmatch } from './api';
import { usePersonMenu } from './person-menu';

/** The profile of someone the user matched with. */
export function PersonScreen({ matchId }: { matchId: string }) {
  const theme = useTheme();
  const router = useRouter();
  const { data: person, error, refetch } = useMatchProfile(matchId);
  const unmatch = useUnmatch();
  const openMenu = usePersonMenu();
  const leave = () => {
    router.dismissTo('/matches');
  };

  const confirmUnmatch = (name: string) => {
    Alert.alert(`Unmatch ${name}?`, 'The chat closes for both of you, and you can’t match again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unmatch',
        style: 'destructive',
        onPress: () => {
          unmatch.mutate(matchId, { onSuccess: leave });
        },
      },
    ]);
  };

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      {person ? (
        <>
          <PersonCard card={person} />
          {unmatch.error && (
            <AppText variant="small" color="negative" accessibilityRole="alert">
              {unmatch.error.message}
            </AppText>
          )}
          <View style={styles.actions}>
            <Button
              kind="quiet"
              label="Unmatch"
              busy={unmatch.isPending}
              onPress={() => {
                confirmUnmatch(person.displayName);
              }}
            />
            <Button
              kind="quiet"
              label="Block or report"
              onPress={() => {
                openMenu({ userId: person.id, name: person.displayName, onBlocked: leave });
              }}
            />
          </View>
        </>
      ) : error ? (
        <>
          <AppText>{error.message}</AppText>
          <Button label="Try again" onPress={() => void refetch()} />
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="Loading" />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: spacing.md, gap: spacing.sm },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
});
