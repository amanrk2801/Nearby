import type { MyPhoto } from '@nearby/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as picker from 'expo-image-picker';
import { Alert } from 'react-native';
import * as api from '@/services/api';
import { PhotosStep } from './photos-step';
import { sendPhoto } from './send-photo';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('@/services/api', () => ({
  ...jest.requireActual<object>('@/services/api'),
  request: jest.fn(),
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('./send-photo', () => ({ sendPhoto: jest.fn() }));
const request = jest.mocked(api.request);
const pick = jest.mocked(picker.launchImageLibraryAsync);
const send = jest.mocked(sendPhoto);

const photo = (id: string, state: MyPhoto['state']): MyPhoto => ({
  id,
  state,
  rejection: state === 'rejected' ? 'too_small' : null,
  url: null,
  thumbnailUrl: null,
});
let photos: MyPhoto[];
const show = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false, gcTime: Infinity },
            mutations: { gcTime: Infinity },
          },
        })
      }
    >
      <PhotosStep />
    </QueryClientProvider>,
  );

beforeEach(() => {
  jest.resetAllMocks();
  request.mockImplementation((path) =>
    Promise.resolve(path === '/v1/me/photos' ? { items: photos } : undefined),
  );
});

it('does not count rejected photos, and says what is wrong', async () => {
  photos = [photo('a', 'in_review'), photo('b', 'rejected')];
  await show();
  expect(await screen.findByLabelText('Add 1 more to continue')).toBeDisabled();
  expect(screen.getByText(/too small/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Photo 1, main photo, In review')).toBeOnTheScreen();
});

it('sends the chosen photos, never more than fit', async () => {
  photos = Array.from({ length: 4 }, (_, i) => photo(String(i), 'in_review'));
  const assets = ['x', 'y', 'z'].map((uri) => ({ uri, width: 900, height: 900 }));
  pick.mockResolvedValue({ canceled: false, assets });
  await show();
  await fireEvent.press(await screen.findByLabelText('Add photos'));
  expect(pick).toHaveBeenCalledWith(expect.objectContaining({ selectionLimit: 2, exif: false }));
  expect(send.mock.calls.map(([asset]) => asset.uri)).toEqual(['x', 'y']);
});

it('makes another photo the main one', async () => {
  photos = [photo('a', 'approved'), photo('b', 'approved')];
  const alert = jest.spyOn(Alert, 'alert').mockImplementation();
  await show();
  await fireEvent.press(await screen.findByLabelText('Photo 2'));
  const buttons = alert.mock.calls[0]?.[2] ?? [];
  await act(async () => {
    buttons.find((button) => button.text === 'Make main photo')?.onPress?.();
    await Promise.resolve();
  });
  await screen.findByLabelText('Add photos');
  expect(request).toHaveBeenCalledWith('/v1/me/photos/order', {
    method: 'PUT',
    body: { ids: ['b', 'a'] },
  });
});
