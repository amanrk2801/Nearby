import type { Card, NearbySession } from '@nearby/contracts';
import { isCellCentre } from '@nearby/geo';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { Alert, AppState } from 'react-native';
import * as api from '@/services/api';
import { press } from '@/testing/press';
import { MatchesScreen } from '../matching/matches-screen';
import { answered } from './deck';
import { timeLeft } from './labels';
import { NearHomeScreen } from './near-home-screen';
import { NearbyScreen } from './nearby-screen';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('@/services/api', () => ({
  ...jest.requireActual<object>('@/services/api'),
  request: jest.fn(),
  publicRequest: jest.fn(),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
// Its gestures need a native view. The buttons send the same answers.
jest.mock('./swipe-card', () => ({
  SwipeCard: jest.requireActual<{ PersonCard: unknown }>('./person-card').PersonCard,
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
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
const mockPush = jest.fn();
const request = jest.mocked(api.request);
const location = jest.mocked(Location);

const store = jest.mocked(SecureStore);
let home: string | null;
let listening: jest.SpiedFunction<typeof AppState.addEventListener>;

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
  answered.clear();
  listening = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  [status, session, consents, deck] = ['active', null, ['location_discovery'], []];
  home = null;
  store.getItemAsync.mockImplementation(() => Promise.resolve(home));
  store.setItemAsync.mockImplementation((_key, value) => {
    home = value;
    return Promise.resolve();
  });
  store.deleteItemAsync.mockImplementation(() => {
    home = null;
    return Promise.resolve();
  });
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
      '/v1/matches': { items: [], nextCursor: null },
      '/v1/nearby/deck': { items: deck },
      '/v1/nearby/session': options?.method === 'PUT' ? (session = SESSION) : { session },
    };
    if (options?.method === 'DELETE') session = null;
    if (path === '/v1/me/consents' && options?.method === 'POST') consents = ['location_discovery'];
    return Promise.resolve(answers[path]);
  });
});
const show = (what = <NearbyScreen />) =>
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
      {what}
    </QueryClientProvider>,
  );
const started = () =>
  request.mock.calls.find(([, options]) => options?.method === 'PUT')?.[1]?.body as
    { cell: { lat: number; lng: number } } | undefined;

it('waits for the team’s check before offering Nearby', async () => {
  status = 'onboarding';
  await show();
  expect(await screen.findByText('We’re checking your profile')).toBeOnTheScreen();
});

it('says the same under Matches, and opens both once a photo is approved', async () => {
  status = 'onboarding';
  jest.useFakeTimers();
  try {
    await show(<MatchesScreen />);
    expect(await screen.findByText('We’re checking your profile')).toBeOnTheScreen();
    request.mockClear();
    status = 'active';
    await act(() => jest.advanceTimersByTimeAsync(30_000));
    expect(await screen.findByText('No matches yet')).toBeOnTheScreen();
  } finally {
    jest.useRealTimers();
  }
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

describe('near home', () => {
  const moveTo = (latitude: number) => {
    location.getLastKnownPositionAsync.mockResolvedValue({
      coords: { latitude, longitude: 73.894837, accuracy: 10 },
    } as Location.LocationObject);
  };
  const setHome = async () => {
    const { unmount } = await show(<NearHomeScreen />);
    await press('I’m at home now');
    expect(await screen.findByText('Nearby stays off near your home')).toBeOnTheScreen();
    await unmount();
  };

  it('refuses to start, and tells the API nothing about it', async () => {
    await setHome();
    expect(isCellCentre(JSON.parse(home ?? '') as { lat: number; lng: number })).toBe(true);
    moveTo(18.539);
    await show();
    await press('Switch Nearby on');
    expect(await screen.findByText(/close to home/)).toBeOnTheScreen();
    expect(started()).toBeUndefined();
    expect(JSON.stringify(request.mock.calls)).not.toMatch(/18\.53|cell/);
  });

  it('works further away', async () => {
    await setHome();
    moveTo(18.545);
    await show();
    await press('Switch Nearby on');
    expect(await screen.findByText('You’re visible')).toBeOnTheScreen();
  });

  it('switches Nearby off on arriving home', async () => {
    await setHome();
    session = SESSION;
    await show();
    await screen.findByText('You’re visible');
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 3_600_000);
    AppState.currentState = 'active';
    await act(async () => {
      listening.mock.calls.forEach(([, listener]) => {
        listener('active');
      });
      await Promise.resolve();
    });
    expect(await screen.findByText('Nearby is off')).toBeOnTheScreen();
    expect(request).not.toHaveBeenCalledWith('/v1/nearby/session/cell', expect.anything());
  });

  it('can be removed', async () => {
    await setHome();
    await show(<NearHomeScreen />);
    await press('Stop hiding near home');
    await screen.findByLabelText('I’m at home now');
    expect(home).toBeNull();
  });
});

describe('answering a card', () => {
  const RAVI = person('a', 'Ravi');
  const answerTo = (swipe: () => Promise<unknown>) => {
    session = SESSION;
    deck = [RAVI, person('b', 'Kiran')];
    const others = request.getMockImplementation() as (...args: unknown[]) => Promise<unknown>;
    request.mockImplementation((path, options) => {
      if (path !== '/v1/swipes') return others(path, options);
      deck = [];
      return swipe();
    });
  };
  const swipes = () => request.mock.calls.filter(([path]) => path === '/v1/swipes');

  it('moves on at once, and celebrates a match', async () => {
    answerTo(() =>
      Promise.resolve({
        match: {
          id: 'm',
          conversationId: 'c',
          sharedIntents: [],
          person: { ...RAVI, photo: null },
        },
      }),
    );
    await show();
    await press('Like');
    expect(await screen.findByText('You and Ravi like each other')).toBeOnTheScreen();
    expect(swipes()[0]?.[1]?.body).toEqual({ targetId: 'a', direction: 'like' });
    await press('Keep looking');
    expect(await screen.findByText('Kiran, 27')).toBeOnTheScreen();
  });

  it('brings the card back when the answer could not be sent', async () => {
    answerTo(() => Promise.reject(new api.ApiError('NETWORK', 'No connection')));
    await show();
    await press('Pass');
    expect(await screen.findByText('No connection')).toBeOnTheScreen();
    expect(screen.getByText('Ravi, 27')).toBeOnTheScreen();
  });

  it('drops the card quietly when the person has gone', async () => {
    answerTo(() => Promise.reject(new api.ApiError('NOT_FOUND', 'Gone')));
    await show();
    await press('Like');
    expect(await screen.findByText('Kiran, 27')).toBeOnTheScreen();
    expect(screen.queryByText('Gone')).toBeNull();
  });

  it('blocks from the card after asking', async () => {
    answerTo(() => Promise.resolve());
    const alert = jest.spyOn(Alert, 'alert').mockImplementation();
    const choose = (text: string) =>
      act(async () => {
        alert.mock.lastCall?.[2]?.find((button) => button.text === text)?.onPress?.();
        await Promise.resolve();
      });
    await show();
    await press('Block or report');
    await choose('Block');
    expect(request).not.toHaveBeenCalledWith('/v1/blocks', expect.anything());
    await choose('Block');
    expect(await screen.findByText('Kiran, 27')).toBeOnTheScreen();
    expect(request).toHaveBeenCalledWith('/v1/blocks', { method: 'POST', body: { userId: 'a' } });
  });
});

it.each([
  [30_000, 'less than a minute'],
  [12 * 60_000, '12 min'],
  [80 * 60_000, '1 h 20 min'],
  [120 * 60_000, '2 h'],
])('describes %i ms left as "%s"', (ms, text) => {
  expect(timeLeft(new Date(ms).toISOString(), 0)).toBe(text);
});
