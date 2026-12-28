import { act, renderRouter, screen } from 'expo-router/testing-library';
import { useSession } from '@/store/session';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('expo-font', () => ({
  ...jest.requireActual<object>('expo-font'),
  useFonts: () => [true, null],
}));
jest.mock('@/services/api', () => ({
  ...jest.requireActual<object>('@/services/api'),
  restoreSession: jest.fn(),
  request: () => Promise.resolve({ id: 'x', status: 'onboarding', onboarding: [] }),
}));

// Its endless animation never lets the test router's fake clock run dry.
jest.mock('@/components/cell-field', () => ({ CellField: () => null }));

const go = (status: 'signed-in' | 'signed-out') =>
  act(() => {
    useSession.getState().setStatus(status);
  });

it('opens on welcome when signed out, tabs when signed in, and welcome again after signing out', async () => {
  await renderRouter('./app');
  await go('signed-out');
  expect(await screen.findByText('Continue with mobile number')).toBeOnTheScreen();
  await go('signed-in');
  expect(screen).toHavePathname('/nearby');
  await go('signed-out');
  expect(await screen.findByText('Continue with mobile number')).toBeOnTheScreen();
});
