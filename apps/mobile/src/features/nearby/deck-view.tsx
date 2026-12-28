import type { Card, Match, NearbyRadius, NearbySession, SwipeDirection } from '@nearby/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { ApiError } from '@/services/api';
import { spacing } from '@/theme';
import { useSwipe } from '../matching/api';
import { MatchMoment } from '../matching/match-moment';
import { usePersonMenu } from '../matching/person-menu';
import { useStartNearby } from './api';
import { putCardBack, removeCard, useDeck } from './deck';
import { SwipeCard } from './swipe-card';

interface Props {
  session: NearbySession;
  onWiden: (radius: NearbyRadius) => void;
}

export function DeckView({ session, onWiden }: Props) {
  const queryClient = useQueryClient();
  const deck = useDeck();
  const swipe = useSwipe();
  const openMenu = usePersonMenu();
  const [match, setMatch] = useState<Match>();
  const [card] = deck.data ?? [];

  const answer = (to: Card, direction: SwipeDirection) => {
    // The next card appears at once. This one returns if the answer could not be sent.
    removeCard(queryClient, to.id);
    swipe.mutate(
      { targetId: to.id, direction },
      {
        onSuccess: (made) => {
          if (made) setMatch(made);
        },
        onError: (error) => {
          const isGone = error instanceof ApiError && error.code === 'NOT_FOUND';
          if (!isGone) putCardBack(queryClient, to);
        },
      },
    );
  };

  if (match) {
    return (
      <MatchMoment
        match={match}
        onClose={() => {
          setMatch(undefined);
        }}
      />
    );
  }
  if (!card) return <EmptyDeck session={session} onWiden={onWiden} deck={deck} />;

  const failed =
    swipe.error && !(swipe.error instanceof ApiError && swipe.error.code === 'NOT_FOUND');
  return (
    <View style={styles.deck}>
      <SwipeCard
        key={card.id}
        card={card}
        onAnswer={(direction) => {
          answer(card, direction);
        }}
      />
      {failed && (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {swipe.error.message}
        </AppText>
      )}
      <View style={styles.buttons}>
        <View style={styles.fill}>
          <Button
            kind="quiet"
            label="Pass"
            onPress={() => {
              answer(card, 'pass');
            }}
          />
        </View>
        <Button
          kind="quiet"
          label="Block or report"
          onPress={() => {
            openMenu({ userId: card.id, name: card.displayName });
          }}
        />
        <View style={styles.fill}>
          <Button
            label="Like"
            onPress={() => {
              answer(card, 'like');
            }}
          />
        </View>
      </View>
    </View>
  );
}

function EmptyDeck({ session, onWiden, deck }: Props & { deck: ReturnType<typeof useDeck> }) {
  const start = useStartNearby();
  if (deck.isFetching && !deck.data) {
    return <ActivityIndicator style={styles.fill} accessibilityLabel="Looking for people" />;
  }
  const wider = session.radiusM === 250 ? 500 : session.radiusM === 500 ? 1000 : null;
  const error = start.error ?? deck.error;
  return (
    <View style={[styles.fill, styles.empty]}>
      <AppText variant="title">Nobody close by right now</AppText>
      <AppText color="textMuted">
        We keep looking while this screen is open. Evenings and weekends are usually busier.
      </AppText>
      {error && (
        <AppText color="negative" accessibilityRole="alert">
          {error.message}
        </AppText>
      )}
      {wider && (
        <Button
          label={wider === 1000 ? 'Look up to 1 km away' : 'Look up to 500 m away'}
          busy={start.isPending}
          onPress={() => {
            onWiden(wider);
            const minutes = (Date.parse(session.expiresAt) - Date.now()) / 60_000;
            start.mutate({
              radiusM: wider,
              intents: session.intents,
              // The shortest choice that covers what was left.
              durationMinutes: minutes <= 60 ? 60 : minutes <= 120 ? 120 : 240,
            });
          }}
        />
      )}
      <Button
        kind="quiet"
        label="Look again"
        busy={deck.isFetching}
        onPress={() => void deck.refetch()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  deck: { flex: 1, padding: spacing.md, paddingTop: 0, gap: spacing.sm },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  empty: { justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
});
