import type { Card, Person } from '@nearby/contracts';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { radius, spacing, useTheme } from '@/theme';
import { intentLabel } from '../account/intents';
import { DISTANCE } from './labels';

/** Another person, as a card in the deck or as the profile of a match. */
export function PersonCard({ card }: { card: Person & Partial<Card> }) {
  const theme = useTheme();
  const [index, setIndex] = useState(0);
  const photo = card.photos[index];
  const about = [
    card.distance && DISTANCE[card.distance],
    ...(card.sharedIntents ?? []).map(intentLabel),
  ].filter(Boolean);

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={[styles.photo, { backgroundColor: theme.cell }]}>
        {photo && (
          <Image
            // The link changes on every load, the picture does not.
            source={{ uri: photo.url, cacheKey: `${photo.id}-large` }}
            contentFit="cover"
            style={StyleSheet.absoluteFill}
            accessibilityLabel={`Photo ${index + 1} of ${card.photos.length} of ${card.displayName}`}
          />
        )}
        {card.photos.length > 1 && (
          <>
            <View style={styles.dots}>
              {card.photos.map(({ id }, i) => (
                <View
                  key={id}
                  style={[
                    styles.dot,
                    { backgroundColor: theme.surface, opacity: i === index ? 1 : 0.45 },
                  ]}
                />
              ))}
            </View>
            <View style={[StyleSheet.absoluteFill, styles.halves]}>
              <Pressable
                style={styles.fill}
                accessibilityRole="button"
                accessibilityLabel="Previous photo"
                onPress={() => {
                  setIndex(Math.max(0, index - 1));
                }}
              />
              <Pressable
                style={styles.fill}
                accessibilityRole="button"
                accessibilityLabel="Next photo"
                onPress={() => {
                  setIndex(Math.min(card.photos.length - 1, index + 1));
                }}
              />
            </View>
          </>
        )}
      </View>
      <ScrollView style={styles.about} contentContainerStyle={styles.text}>
        <AppText variant="title">
          {card.displayName}, {card.age}
        </AppText>
        {card.verified && (
          <AppText variant="small" color="positive">
            Verified: looks like their photos
          </AppText>
        )}
        {about.length > 0 && <AppText variant="strong">{about.join(' · ')}</AppText>}
        {card.sharedInterests.length > 0 && (
          <AppText color="textMuted">You both like {card.sharedInterests.join(', ')}</AppText>
        )}
        {card.occupation && <AppText color="textMuted">{card.occupation}</AppText>}
        {card.bio && <AppText>{card.bio}</AppText>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: { flex: 1, borderWidth: 1, borderRadius: radius.lg, overflow: 'hidden' },
  photo: { flex: 3 },
  dots: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    gap: spacing.xs,
  },
  dot: { flex: 1, height: 4, borderRadius: 2 },
  halves: { flexDirection: 'row' },
  about: { flex: 2 },
  text: { padding: spacing.md, gap: spacing.xs },
});
