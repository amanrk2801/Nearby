import type { Card, NearbySession } from '@nearby/contracts';
import { isCellCentre } from '@nearby/geo';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AppState } from 'react-native';
import * as api from '@/services/api';
import { timeLeft } from './labels';
import { NearbyScreen } from './nearby-screen';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('@/services/api', () => ({
  ...jest.requireActual<object>('@/services/api'),
  request: jest.fn(),
  publicRequest: jest.fn(),
}));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  hasServicesEnabledAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
const request = jest.mocked(api.request);
const location = jest.mocked(Location);

let status: string;
let session: NearbySession | null;
let consents: string[];
let deck: Card[];
const SESSION: NearbySession = {
  radiusM: 500,
  intents: ['friendship'],
  startedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 5_400_000).toISOString(),
};
const person = (id: string, displayName: string): Card => ({
  id,
  displayName,
  age: 27,
  bio: null,
  occupation: null,
  verified: false,
  photos: [],
  sharedInterests: ['Chai'],
  sharedIntents: ['friendship'],
  distance: 'walking_distance',
});
const permission = (granted: boolean, accuracy = 'fine') =>
  ({ granted, canAskAgain: true, android: { accuracy } }) as Location.LocationPermissionResponse;

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  [status, session, consents, deck] = ['active', null, ['location_discovery'], []];
  location.getForegroundPermissionsAsync.mockResolvedValue(permission(true));
  location.hasServicesEnabledAsync.mockResolvedValue(true);
  location.getLastKnownPositionAsync.mockResolvedValue({
    coords: { latitude: 18.536912, longitude: 73.894837, accuracy: 10 },
  } as Location.LocationObject);
  jest.mocked(api.publicRequest).mockResolvedValue({
    version: 'v1',
    purpose: 'location_discovery',
    title: 'Your approximate area',
    intro: '',
    items: [],
    withdrawal: '',
  });
  request.mockImplementation((path, options) => {
    const answers: Record<string, unknown> = {
      '/v1/me': { id: 'x', status, onboarding: [], deletionAt: null },
      '/v1/me/preferences': { intents: ['friendship'], interestedIn: [], ageMin: 18, ageMax: 40 },
      '/v1/me/consents': {
        items: consents.map((purpose) => ({ purpose, noticeVersion: 'v1', grantedAt: '' })),
      },
      '/v1/nearby/deck': { items: deck },
      '/v1/nearby/session': options?.method === 'PUT' ? (session = SESSION) : { session },
    };
    if (options?.method === 'DELETE') session = null;
    if (path === '/v1/me/consents' && options?.method === 'POST') consents = ['location_discovery'];
    return Promise.resolve(answers[path]);
  });
});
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
      <NearbyScreen />
    </QueryClientProvider>,
  );
const started = () =>
  request.mock.calls.find(([, options]) => options?.method === 'PUT')?.[1]?.body as
    { cell: { lat: number; lng: number } } | undefined;
const press = async (label: string) => {
  await fireEvent.press(await screen.findByLabelText(label));
};

it('waits for the team’s check before offering Nearby', async () => {
  status = 'onboarding';
  await show();
  expect(await screen.findByText('We’re checking your profile')).toBeOnTheScreen();
});

it('sends the grid cell and never the real position', async () => {
  await show();
  await press('Switch Nearby on');
  expect(await screen.findByText('You’re visible')).toBeOnTheScreen();
  const { cell } = started() as { cell: { lat: number; lng: number } };
  expect(isCellCentre(cell)).toBe(true);
  expect(JSON.stringify(request.mock.calls)).not.toContain('18.536912');
});

it('asks for consent before touching location', async () => {
  consents = [];
  await show();
  await screen.findByText('Nearby is off');
  await press('Switch Nearby on');
  expect(await screen.findByText('Your approximate area')).toBeOnTheScreen();
  expect(location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
  await press('I agree');
  expect(await screen.findByText('You’re visible')).toBeOnTheScreen();
});

it.each([
  ['refused', permission(false), /needs to know roughly/],
  ['approximate only', permission(true, 'coarse'), /precise location/],
])('explains itself when location is %s', async (_name, answer, text) => {
  location.getForegroundPermissionsAsync.mockResolvedValue(answer);
  location.requestForegroundPermissionsAsync.mockResolvedValue(answer);
  await show();
  await press('Switch Nearby on');
  expect(await screen.findByText(text)).toBeOnTheScreen();
  expect(started()).toBeUndefined();
});

it('says when nobody is around, offers a wider area, and can be switched off', async () => {
  session = SESSION;
  await show();
  expect(await screen.findByText('Nobody close by right now')).toBeOnTheScreen();
  await press('Look up to 1 km away');
  expect(started()).toMatchObject({ radiusM: 1000, durationMinutes: 120 });
  await press('Switch off');
  expect(await screen.findByText('Nearby is off')).toBeOnTheScreen();
});

it('shows people with a rough distance only', async () => {
  session = SESSION;
  deck = [person('a', 'Ravi')];
  await show();
  expect(await screen.findByText('Ravi, 27')).toBeOnTheScreen();
  expect(screen.getByText('Walking distance · Friendship')).toBeOnTheScreen();
  expect(screen.getByText('You both like Chai')).toBeOnTheScreen();
});

it.each([
  [30_000, 'less than a minute'],
  [12 * 60_000, '12 min'],
  [80 * 60_000, '1 h 20 min'],
  [120 * 60_000, '2 h'],
])('describes %i ms left as "%s"', (ms, text) => {
  expect(timeLeft(new Date(ms).toISOString(), 0)).toBe(text);
});
