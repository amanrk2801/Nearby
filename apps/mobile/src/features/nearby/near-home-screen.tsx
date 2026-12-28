import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { leaveNearby } from './api';
import { homeZone } from './home-zone';
import { findCell } from './locate';

const HOME = ['home-zone'];

export function NearHomeScreen() {
  const queryClient = useQueryClient();
  const reload = () => queryClient.invalidateQueries({ queryKey: HOME });
  const {
    data: isSet,
    error,
    refetch,
  } = useQuery({
    queryKey: HOME,
    queryFn: async () => (await homeZone.read()) !== null,
    networkMode: 'always',
  });
  const set = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      await homeZone.write((await findCell({ ask: true })).cell);
      // The cell they are in now is home, and others may be seeing them in it.
      await leaveNearby(queryClient);
    },
    onSettled: reload,
  });
  const clear = useMutation({
    networkMode: 'always',
    mutationFn: homeZone.clear,
    onSettled: reload,
  });

  return (
    <Page
      title="Hide near home"
      error={set.error ?? clear.error ?? error}
      action={
        error ? (
          <Button label="Try again" onPress={() => void refetch()} />
        ) : (
          isSet !== undefined && (
            <>
              <Button
                label={isSet ? 'Use where I am now instead' : 'I’m at home now'}
                busy={set.isPending}
                disabled={clear.isPending}
                onPress={() => {
                  set.mutate();
                }}
              />
              {isSet && (
                <Button
                  kind="quiet"
                  label="Stop hiding near home"
                  busy={clear.isPending}
                  disabled={set.isPending}
                  onPress={() => {
                    clear.mutate();
                  }}
                />
              )}
            </>
          )
        )
      }
    >
      {isSet === undefined && !error && <ActivityIndicator accessibilityLabel="Loading" />}
      {isSet && (
        <AppText variant="strong" color="positive">
          Nearby stays off near your home
        </AppText>
      )}
      <AppText>
        Within about 400 metres of home, Nearby can’t be switched on, and it switches off if you
        arrive while the app is open.
      </AppText>
      <AppText color="textMuted">
        If you leave the app before you arrive, others keep seeing you around the last place you
        used it, until your time runs out.
      </AppText>
      <AppText color="textMuted">
        Only this phone knows the spot, to the nearest 250 m square. We never receive it. It stays
        here if you sign out, and you set it again on a new phone.
      </AppText>
    </Page>
  );
}
