import type { Match } from '@nearby/contracts';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { radius, spacing, useTheme } from '@/theme';
import { intentLabel } from '../account/intents';
import { useMatches } from './api';

export function MatchesScreen() {
  const theme = useTheme();
  const { data, error, isPending, isRefetching, refetch, hasNextPage, fetchNextPage } =
    useMatches();
  const matches = data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.fill, { backgroundColor: theme.background }]}
    >
      <FlatList
        data={matches}
        keyExtractor={(match) => match.id}
        renderItem={({ item }) => <MatchRow match={item} />}
        contentContainerStyle={styles.list}
        refreshing={isRefetching}
        onRefresh={() => void refetch()}
        onEndReached={() => {
          if (hasNextPage) void fetchNextPage();
        }}
        ListHeaderComponent={<AppText variant="title">Matches</AppText>}
        ListEmptyComponent={
          <View style={styles.empty}>
            {isPending ? (
              <ActivityIndicator accessibilityLabel="Loading" />
            ) : error ? (
              <>
                <AppText color="negative">{error.message}</AppText>
                <Button label="Try again" onPress={() => void refetch()} />
              </>
            ) : (
              <>
                <AppText variant="strong">No matches yet</AppText>
                <AppText color="textMuted">
                  When you and someone else like each other, they appear here.
                </AppText>
              </>
            )}
          </View>
        }
      />
    </SafeAreaView>
  );
}

function MatchRow({ match }: { match: Match }) {
  const theme = useTheme();
  const router = useRouter();
  const { person } = match;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${person.displayName}, ${person.age}`}
      onPress={() => {
        router.push({ pathname: '/match/[id]', params: { id: match.id } });
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.photo, { backgroundColor: theme.cell }]}>
        {person.photo && (
          <Image
            source={{ uri: person.photo.url, cacheKey: `${person.photo.id}-large` }}
            contentFit="cover"
            style={StyleSheet.absoluteFill}
          />
        )}
      </View>
      <View style={styles.fill}>
        <AppText variant="strong">
          {person.displayName}, {person.age}
        </AppText>
        <AppText variant="small" color="textMuted">
          {match.sharedIntents.map(intentLabel).join(' · ')}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  empty: { flex: 1, justifyContent: 'center', gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 72 },
  pressed: { opacity: 0.6 },
  photo: { width: 64, height: 64, borderRadius: radius.lg, overflow: 'hidden' },
});
