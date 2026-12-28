import { PHOTOS_MAX, PHOTOS_MIN } from '@nearby/contracts';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Step } from '../account/step';
import { isUsable, usePhotos } from './api';
import { PhotoGrid } from './photo-grid';

export function PhotosStep() {
  const queryClient = useQueryClient();
  const checking = useIsFetching({ queryKey: ['me'] }) > 0;
  const { data } = usePhotos();
  const missing = PHOTOS_MIN - (data?.items.filter(isUsable).length ?? 0);
  return (
    <Step
      step="photos"
      title="Add your photos"
      action={
        <Button
          label={missing > 0 ? `Add ${missing} more to continue` : 'Continue'}
          disabled={missing > 0}
          busy={checking}
          onPress={() => void queryClient.invalidateQueries({ queryKey: ['me'] })}
        />
      }
    >
      <AppText color="textMuted">
        Add {PHOTOS_MIN} to {PHOTOS_MAX} photos that clearly show you. We remove the hidden location
        from each one, and check it before anyone else can see it.
      </AppText>
      <PhotoGrid />
    </Step>
  );
}
