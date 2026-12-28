import { photoUploadSchema } from '@nearby/contracts';
import { File, UploadType } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';
import { ApiError, request } from '@/services/api';

const LONGEST_SIDE = 1920;

/**
 * Shrinks a chosen photo and sends it straight to storage. Saving it again also drops its GPS
 * position on the phone; the server does this once more, because it cannot trust the app.
 */
export async function sendPhoto({ uri, width, height }: ImagePickerAsset): Promise<void> {
  const image = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > LONGEST_SIDE) {
    image.resize(width >= height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE });
  }
  const rendered = await image.renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  const file = new File(saved.uri);
  try {
    const { photoId, url, headers } = await request('/v1/me/photos/uploads', {
      method: 'POST',
      body: { contentType: 'image/jpeg', bytes: file.size },
      response: photoUploadSchema,
    });
    try {
      const { status } = await file.upload(url, {
        httpMethod: 'PUT',
        uploadType: UploadType.BINARY_CONTENT,
        headers,
      });
      if (status !== 200) throw new Error(`Storage answered ${status}`);
      await request(`/v1/me/photos/${photoId}/complete`, { method: 'POST' });
    } catch (error) {
      // Frees the place. If this fails too, the server does it within an hour or so.
      await request(`/v1/me/photos/${photoId}`, { method: 'DELETE' }).catch(() => undefined);
      if (error instanceof ApiError) throw error;
      throw new ApiError('NETWORK', 'The photo could not be sent. Check your connection');
    }
  } finally {
    file.delete();
  }
}
