import { type MyPhoto, myPhotosSchema, PHOTOS_MAX, PHOTOS_MIN } from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { request } from '@/services/api';
import { sendPhoto } from './send-photo';

const KEY = ['photos'];

export const usePhotos = () =>
  useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => request('/v1/me/photos', { response: myPhotosSchema, signal }),
    // Processing takes a few seconds, so look again until it is done.
    refetchInterval: ({ state }) =>
      state.data?.items.some((photo) => photo.state === 'processing') ? 1_500 : false,
  });

/** Sent and not rejected, so it counts towards the minimum. */
export const isUsable = (photo: MyPhoto) =>
  photo.state !== 'rejected' && photo.state !== 'uploading';

function usePhotoChange<T>(change: (value: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: KEY });
      const photos = queryClient.getQueryData<{ items: MyPhoto[] }>(KEY)?.items ?? [];
      // Below the minimum, the account is unfinished again.
      if (photos.filter(isUsable).length < PHOTOS_MIN) {
        await queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    },
  });
}

/** Opens the phone's own picker, so the app sees only the photos that are chosen. */
export const useAddPhotos = () =>
  usePhotoChange(async (have: number) => {
    const picked = await launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsMultipleSelection: true,
      selectionLimit: PHOTOS_MAX - have,
      exif: false,
    });
    // One at a time, which is kinder to slow mobile connections.
    for (const asset of (picked.assets ?? []).slice(0, PHOTOS_MAX - have)) await sendPhoto(asset);
  });

export const useRemovePhoto = () =>
  usePhotoChange((id: string) => request(`/v1/me/photos/${id}`, { method: 'DELETE' }));

export const useOrderPhotos = () =>
  usePhotoChange((ids: string[]) =>
    request('/v1/me/photos/order', { method: 'PUT', body: { ids } }),
  );
