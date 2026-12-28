import type { Match } from '@nearby/contracts';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { radius, spacing, useTheme } from '@/theme';

export function MatchMoment({ match, onClose }: { match: Match; onClose: () => void }) {
  const theme = useTheme();
  const router = useRouter();
  const { person } = match;
  return (
    <View style={styles.wrap}>
      <View style={[styles.photo, { backgroundColor: theme.cell, borderColor: theme.accent }]}>
        {person.photo && (
          <Image
            source={{ uri: person.photo.url, cacheKey: `${person.photo.id}-large` }}
            contentFit="cover"
            style={StyleSheet.absoluteFill}
          />
        )}
      </View>
      <AppText variant="title" style={styles.centre}>
        You and {person.displayName} like each other
      </AppText>
      <AppText color="textMuted" style={styles.centre}>
        Meet in a busy public place, and tell a friend where you are.
      </AppText>
      <Button
        label="See your match"
        onPress={() => {
          onClose();
          router.push({ pathname: '/match/[id]', params: { id: match.id } });
        }}
      />
      <Button kind="quiet" label="Keep looking" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  photo: {
    alignSelf: 'center',
    width: 180,
    height: 225,
    borderRadius: radius.lg,
    borderWidth: 4,
    overflow: 'hidden',
  },
  centre: { textAlign: 'center' },
});
