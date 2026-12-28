import type { Intent, NearbyMinutes, NearbyRadius } from '@nearby/contracts';
import { useState } from 'react';
import { ActivityIndicator, Linking } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Choice, MultiChoice } from '@/components/choice';
import { Screen } from '@/components/screen';
import { useConsentNotice, useConsents, useGiveConsent } from '../account/api';
import { INTENTS } from '../account/intents';
import { Notice } from '../account/notice';
import { useStartNearby } from './api';
import { DURATIONS, RADII } from './labels';
import { LocationError } from './locate';

interface Props {
  intents: Intent[];
  radiusM: NearbyRadius;
  onRadius: (radius: NearbyRadius) => void;
}

export function NearbyOff({ intents: usual, radiusM, onRadius }: Props) {
  const [intents, setIntents] = useState(usual);
  const [durationMinutes, setDuration] = useState<NearbyMinutes>(120);
  const [asking, setAsking] = useState(false);
  const consents = useConsents();
  const agreed = consents.data?.items.some((item) => item.purpose === 'location_discovery');
  const start = useStartNearby();
  const go = () => {
    start.mutate({ radiusM, intents, durationMinutes });
  };

  if (asking) {
    return (
      <LocationConsent
        onAgreed={() => {
          setAsking(false);
          go();
        }}
        onCancel={() => {
          setAsking(false);
        }}
      />
    );
  }
  const inSettings =
    start.error instanceof LocationError &&
    (start.error.problem === 'blocked' || start.error.problem === 'approximate');
  return (
    <Screen
      edges={['top', 'left', 'right']}
      footer={
        <>
          {(start.error ?? consents.error) && (
            <AppText variant="small" color="negative" accessibilityRole="alert">
              {(start.error ?? consents.error)?.message}
            </AppText>
          )}
          {inSettings && (
            <Button
              kind="quiet"
              label="Open settings"
              onPress={() => void Linking.openSettings()}
            />
          )}
          {consents.error ? (
            <Button label="Try again" onPress={() => void consents.refetch()} />
          ) : (
            <Button
              label="Switch Nearby on"
              busy={start.isPending || consents.isPending}
              disabled={intents.length === 0}
              onPress={() => {
                if (agreed) go();
                else setAsking(true);
              }}
            />
          )}
        </>
      }
    >
      <AppText variant="title">Nearby is off</AppText>
      <AppText color="textMuted">
        Nobody can see you. Switch it on to see people close by who are looking for the same, and to
        be seen by them.
      </AppText>
      <MultiChoice
        label="I’m here for"
        options={INTENTS}
        value={intents}
        onChange={setIntents}
        error={intents.length === 0 ? 'Choose at least one' : undefined}
      />
      <Choice label="How far" options={RADII} value={radiusM} onChange={onRadius} />
      <Choice
        label="Switch off after"
        options={DURATIONS}
        value={durationMinutes}
        onChange={setDuration}
      />
    </Screen>
  );
}

function LocationConsent({ onAgreed, onCancel }: { onAgreed: () => void; onCancel: () => void }) {
  const { data: notice, error, refetch } = useConsentNotice('location_discovery');
  const agree = useGiveConsent();
  const problem = agree.error ?? error;
  return (
    <Screen
      edges={['top', 'left', 'right']}
      footer={
        <>
          {problem && (
            <AppText variant="small" color="negative" accessibilityRole="alert">
              {problem.message}
            </AppText>
          )}
          {notice ? (
            <Button
              label="I agree"
              busy={agree.isPending}
              onPress={() => {
                agree.mutate(
                  { purpose: notice.purpose, noticeVersion: notice.version },
                  { onSuccess: onAgreed },
                );
              }}
            />
          ) : (
            error && <Button label="Try again" onPress={() => void refetch()} />
          )}
          <Button kind="quiet" label="Not now" onPress={onCancel} />
        </>
      }
    >
      <AppText variant="title">{notice?.title ?? 'Your approximate area'}</AppText>
      {notice ? <Notice notice={notice} /> : !error && <ActivityIndicator />}
    </Screen>
  );
}
