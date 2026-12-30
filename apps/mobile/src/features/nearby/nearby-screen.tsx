import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { useInReview, usePreferences } from '../account/api';
import { InReviewTab } from '../home/in-review-tab';
import { useNearbyStatus } from './api';
import { NearbyOff } from './nearby-off';
import { NearbyOn } from './nearby-on';

export function NearbyScreen() {
  return useInReview() ? <InReviewTab title="Nearby" /> : <ActiveNearby />;
}

function ActiveNearby() {
  const status = useNearbyStatus();
  const preferences = usePreferences();
  /** Kept here so that the choices are still there after switching off. */
  const [radiusM, setRadius] = useState<250 | 500 | 1000>(500);

  if (status.data) {
    return <NearbyOn session={status.data} onWiden={setRadius} />;
  }
  if (status.data === null && preferences.data) {
    return <NearbyOff intents={preferences.data.intents} radiusM={radiusM} onRadius={setRadius} />;
  }
  const error = status.error ?? preferences.error;
  return (
    <Screen edges={['top', 'left', 'right']}>
      <AppText variant="title">Nearby</AppText>
      {error ? (
        <>
          <AppText color="textMuted">{error.message}</AppText>
          <Button
            label="Try again"
            onPress={() => void Promise.all([status.refetch(), preferences.refetch()])}
          />
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="Loading" />
      )}
    </Screen>
  );
}
