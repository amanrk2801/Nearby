import { INTERESTS_MAX, INTERESTS_MIN } from '@nearby/contracts';
import { type ComponentType, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { MultiChoice } from '@/components/choice';
import type { PageProps } from '@/components/page';
import { useInterestCatalogue, useMyInterests, useSaveInterests } from './api';

export function InterestsForm({
  frame: Frame,
  onSaved,
}: {
  frame: ComponentType<PageProps>;
  onSaved?: () => void;
}) {
  const catalogue = useInterestCatalogue();
  const mine = useMyInterests();
  const save = useSaveInterests();
  const [changed, setChanged] = useState<number[]>();
  const chosen = changed ?? mine.data?.items.map((interest) => interest.id) ?? [];
  const missing = INTERESTS_MIN - chosen.length;
  const loadError = catalogue.error ?? mine.error;
  const ready = catalogue.data && mine.data;
  // One that was retired since stays visible, so that it can be removed.
  const options = new Map(
    [...(mine.data?.items ?? []), ...(catalogue.data?.items ?? [])].map((interest) => [
      interest.id,
      { value: interest.id, label: interest.label },
    ]),
  );

  return (
    <Frame
      title="What do you like?"
      error={save.error ?? loadError}
      action={
        loadError && !ready ? (
          <Button
            label="Try again"
            onPress={() => void Promise.all([catalogue.refetch(), mine.refetch()])}
          />
        ) : (
          <Button
            label={missing > 0 ? `Choose ${missing} more` : 'Save interests'}
            disabled={missing > 0}
            busy={save.isPending}
            onPress={() => {
              save.mutate(chosen, { onSuccess: onSaved });
            }}
          />
        )
      }
    >
      <AppText color="textMuted">People see the interests you have in common with them.</AppText>
      {ready ? (
        <MultiChoice
          label={`${chosen.length} of ${INTERESTS_MAX} chosen`}
          options={[...options.values()]}
          max={INTERESTS_MAX}
          value={chosen}
          onChange={setChanged}
        />
      ) : (
        !loadError && <ActivityIndicator />
      )}
    </Frame>
  );
}
