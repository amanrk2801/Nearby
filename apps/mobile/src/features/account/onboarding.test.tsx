import type { Me } from '@nearby/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AppText } from '@/components/app-text';
import * as api from '@/services/api';
import { AccountGate } from './account-gate';
import { maskDate, toIsoDate } from './date';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('@/services/api', () => ({
  ...jest.requireActual<object>('@/services/api'),
  request: jest.fn(),
  publicRequest: jest.fn(),
}));
// React Native's test preset has no native switch to render.
jest.mock('react-native/Libraries/Components/Switch/Switch', () => ({
  __esModule: true,
  default: () => null,
}));
const request = jest.mocked(api.request);

let onboarding: Me['onboarding'];
let account: Partial<Me> = {};
/** Answers GET /v1/me from `onboarding`, and other calls with `answer`. */
const answerWith = (answer: () => Promise<unknown>) => {
  request.mockImplementation((path) =>
    path === '/v1/me'
      ? Promise.resolve({ id: 'x', status: 'onboarding', onboarding, deletionAt: null, ...account })
      : answer(),
  );
};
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
      <AccountGate>
        <AppText>The app</AppText>
      </AccountGate>
    </QueryClientProvider>,
  );
const sent = (path: string) => request.mock.calls.find(([p]) => p === path)?.[1];

beforeEach(() => {
  jest.resetAllMocks();
  account = {};
});

it('shows the app only when nothing is left to do', async () => {
  onboarding = [];
  answerWith(() => Promise.resolve());
  await show();
  expect(await screen.findByText('The app')).toBeOnTheScreen();
});

it('offers another try when the account cannot be loaded', async () => {
  request.mockRejectedValueOnce(new api.ApiError('NETWORK', 'No connection'));
  await show();
  expect(await screen.findByText('No connection')).toBeOnTheScreen();
  onboarding = [];
  answerWith(() => Promise.resolve());
  await fireEvent.press(screen.getByLabelText('Try again'));
  expect(await screen.findByText('The app')).toBeOnTheScreen();
});

describe('birth date', () => {
  const enter = async (date: string) => {
    await fireEvent.changeText(await screen.findByLabelText('Date of birth'), date);
    await fireEvent.press(screen.getByLabelText('Continue'));
  };

  it('is confirmed before it is sent, then moves on', async () => {
    onboarding = ['birth_date'];
    answerWith(() => {
      onboarding = [];
      return Promise.resolve();
    });
    await show();
    await enter('31021999');
    expect(screen.getByText('Enter a real date')).toBeOnTheScreen();
    await enter('05111999');
    expect(sent('/v1/me/birth-date')).toBeUndefined();
    await fireEvent.press(screen.getByLabelText(/^Yes, I’m/));
    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(sent('/v1/me/birth-date')).toMatchObject({ body: { birthDate: '1999-11-05' } });
  });

  it('stops under-18s, leaving only sign out', async () => {
    onboarding = ['birth_date'];
    answerWith(() => Promise.reject(new api.ApiError('UNDERAGE', 'You must be 18 or older')));
    await show();
    await enter('05112015');
    await fireEvent.press(screen.getByLabelText(/^Yes, I’m/));
    expect(await screen.findByText('Nearby is for adults')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Change the date')).toBeNull();
    expect(screen.getByLabelText('Sign out')).toBeOnTheScreen();
  });
});

it('checks the profile before sending it, and sends blank text as nothing', async () => {
  onboarding = ['profile'];
  answerWith(() => Promise.resolve());
  await show();
  await fireEvent.press(await screen.findByLabelText('Save profile'));
  expect(await screen.findByText('Choose one')).toBeOnTheScreen();
  expect(sent('/v1/me/profile')).toBeUndefined();
  await fireEvent.changeText(screen.getByLabelText('First name'), 'Asha');
  await fireEvent.press(screen.getByLabelText('Woman'));
  await fireEvent.press(screen.getByLabelText('Save profile'));
  expect(sent('/v1/me/profile')).toMatchObject({
    body: { displayName: 'Asha', gender: 'woman', bio: null, occupation: null },
  });
});

it('asks for three to ten interests', async () => {
  onboarding = ['interests'];
  const items = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, label: `Hobby ${i + 1}` }));
  request.mockImplementation((path) =>
    Promise.resolve(
      path === '/v1/me'
        ? { id: 'x', status: 'onboarding', onboarding, deletionAt: null }
        : { items: path === '/v1/interests' ? items : [] },
    ),
  );
  await show();
  await screen.findByLabelText('Hobby 1');
  expect(screen.getByLabelText('Choose 3 more')).toBeDisabled();
  for (let i = 1; i <= 10; i++) await fireEvent.press(screen.getByLabelText(`Hobby ${i}`));
  expect(screen.getByLabelText('Hobby 11')).toBeDisabled();
  await fireEvent.press(screen.getByLabelText('Hobby 2'));
  await fireEvent.press(screen.getByLabelText('Save interests'));
  expect(sent('/v1/me/interests')).toBeDefined();
  expect(request).toHaveBeenCalledWith(
    '/v1/me/interests',
    expect.objectContaining({ body: { ids: [1, 3, 4, 5, 6, 7, 8, 9, 10] } }),
  );
});

it('checks who someone wants to meet before sending it', async () => {
  onboarding = ['preferences'];
  answerWith(() => Promise.resolve());
  await show();
  await fireEvent.changeText(await screen.findByLabelText('Youngest age'), '30');
  await fireEvent.changeText(screen.getByLabelText('Oldest age'), '25');
  await fireEvent.press(screen.getByLabelText('Friendship'));
  await fireEvent.press(screen.getByLabelText('Women'));
  await fireEvent.press(screen.getByLabelText('Save choices'));
  expect(await screen.findByText('This must not be lower than the youngest age')).toBeOnTheScreen();
  expect(sent('/v1/me/preferences')).toBeUndefined();
  await fireEvent.changeText(screen.getByLabelText('Oldest age'), '35');
  await fireEvent.press(screen.getByLabelText('Save choices'));
  expect(sent('/v1/me/preferences')).toMatchObject({
    body: { intents: ['friendship'], interestedIn: ['woman'], ageMin: 30, ageMax: 35 },
  });
});

it('offers to keep an account that is waiting to be deleted', async () => {
  onboarding = [];
  account = { deletionAt: '2027-01-05T10:00:00.000Z' };
  answerWith(() => {
    account = {};
    return Promise.resolve();
  });
  await show();
  expect(await screen.findByText(/5 January 2027/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText('Keep my account'));
  expect(await screen.findByText('The app')).toBeOnTheScreen();
  expect(sent('/v1/me/deletion')).toMatchObject({ method: 'DELETE' });
});

it('shows a suspended account nothing but the way out', async () => {
  onboarding = [];
  account = { status: 'suspended' };
  answerWith(() => Promise.resolve());
  await show();
  expect(await screen.findByText('Your account is suspended')).toBeOnTheScreen();
  expect(screen.queryByText('The app')).toBeNull();
});

it.each([
  ['05111999', '05/11/1999', '1999-11-05'],
  ['5', '5', '--5'],
  ['05/1', '05/1', '-1-05'],
])('formats %s', (typed, shown, iso) => {
  expect(maskDate(typed)).toBe(shown);
  expect(toIsoDate(shown)).toBe(iso);
});
