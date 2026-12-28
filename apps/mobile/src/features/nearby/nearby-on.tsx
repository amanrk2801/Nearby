import type { NearbyRadius, NearbySession } from '@nearby/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { radius, spacing, useTheme } from '@/theme';
import { useDeck, useStartNearby, useStopNearby } from './api';
import { timeLeft } from './labels';
import { PersonCard } from './person-card';
import { useCellRefresh } from './use-cell-refresh';

interface Props {
  session: NearbySession;
  onWiden: (radius: NearbyRadius) => void;
}

export function NearbyOn({ session, onWiden }: Props) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const stop = useStopNearby();
  const now = useNow();
  useCellRefresh(true);
  const over = Date.parse(session.expiresAt) <= now;
  useEffect(() => {
    if (over) void queryClient.invalidateQueries({ queryKey: ['nearby'] });
  }, [over, queryClient]);

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.fill, { backgroundColor: theme.background }]}
    >
      <View style={styles.header}>
        <View style={[styles.live, { backgroundColor: theme.accent }]} />
        <View style={styles.fill}>
          <AppText variant="strong">You’re visible</AppText>
          <AppText variant="small" color="textMuted">
            Off in {timeLeft(session.expiresAt, now)}
          </AppText>
        </View>
        <Button
          kind="quiet"
          label="Switch off"
          busy={stop.isPending}
          onPress={() => {
            stop.mutate();
          }}
        />
      </View>
      {stop.error && (
        <AppText style={styles.side} color="negative" accessibilityRole="alert">
          You are still visible. {stop.error.message}
        </AppText>
      )}
      <Deck session={session} onWiden={onWiden} />
    </SafeAreaView>
  );
}

function Deck({ session, onWiden }: Props) {
  const deck = useDeck();
  const start = useStartNearby();
  const [card] = deck.data ?? [];

  if (card) {
    return (
      <View style={styles.deck}>
        <PersonCard key={card.id} card={card} />
        <Button
          label="Next person"
          onPress={() => {
            deck.remove(card.id);
          }}
        />
      </View>
    );
  }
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

/** The time, refreshed often enough for a countdown in minutes. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 10_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.lg,
  },
  live: { width: 12, height: 12, borderRadius: radius.md },
  side: { paddingHorizontal: spacing.lg },
  deck: { flex: 1, padding: spacing.md, paddingTop: 0, gap: spacing.md },
  empty: { justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
});
