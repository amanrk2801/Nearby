import type { NearbyRadius, NearbySession } from '@nearby/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { radius, spacing, useTheme } from '@/theme';
import { useStopNearby } from './api';
import { DeckView } from './deck-view';
import { timeLeft } from './labels';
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
      <DeckView session={session} onWiden={onWiden} />
    </SafeAreaView>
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
});
