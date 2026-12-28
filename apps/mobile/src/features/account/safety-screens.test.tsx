import type { Settings, Verification } from '@nearby/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Sharing from 'expo-sharing';
import type { ReactElement } from 'react';
import { Linking } from 'react-native';
import * as api from '@/services/api';
import { SettingsScreen } from '../settings/settings-screen';
import { VerificationScreen } from '../verification/verification-screen';
import { ExportScreen } from './export-screen';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('@/services/api', () => ({
  ...jest.requireActual<object>('@/services/api'),
  request: jest.fn(),
  publicRequest: jest.fn(),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    write(text: string) {
      mockFiles.set(this.uri, text);
      return Promise.resolve();
    }
  },
}));
const request = jest.mocked(api.request);

let verification: Verification;
let settings: Settings;
let consents: string[];
beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  verification = { available: true, state: 'none' };
  consents = [];
  settings = {
    showOnlineStatus: true,
    sendReadReceipts: true,
    visibleToVerifiedOnly: false,
    notifyMessages: true,
    notifyMatches: true,
    notifySessionExpiry: true,
  };
  jest.mocked(Sharing.shareAsync).mockResolvedValue();
  jest.mocked(api.publicRequest).mockResolvedValue({
    version: 'v1',
    purpose: 'selfie_verification',
    title: 'Selfie check',
    intro: 'A selfie is compared',
    items: [],
    withdrawal: '',
  });
  request.mockImplementation((path, options) => {
    if (path === '/v1/me/consents' && options?.method === 'POST')
      consents = ['selfie_verification'];
    if (path === '/v1/me/verification' && options?.method === 'POST') {
      verification = { available: true, state: 'pending' };
      return Promise.resolve({ url: 'https://selfie.test/1' });
    }
    const answers: Record<string, unknown> = {
      '/v1/me/verification': verification,
      '/v1/me/settings': settings,
      '/v1/me/consents': {
        items: consents.map((purpose) => ({ purpose, noticeVersion: 'v1', grantedAt: '' })),
      },
      '/v1/me/export/code': { resendAfterSeconds: 30 },
      '/v1/me/export': { account: { phone: '+919876543210' } },
    };
    return Promise.resolve(answers[path]);
  });
});
const show = (what: ReactElement) =>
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
const press = async (label: string) => {
  await fireEvent.press(await screen.findByLabelText(label));
};

describe('verified badge', () => {
  it('asks for agreement first, then opens the provider’s page', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await show(<VerificationScreen />);
    expect(await screen.findByText('A selfie is compared')).toBeOnTheScreen();
    await press('I agree, take a selfie');
    expect(await screen.findByText(/is being compared/)).toBeOnTheScreen();
    expect(request).toHaveBeenCalledWith('/v1/me/consents', {
      method: 'POST',
      body: { purpose: 'selfie_verification', noticeVersion: 'v1' },
    });
    await waitFor(() => {
      expect(open).toHaveBeenCalledWith('https://selfie.test/1');
    });
  });

  it('is not offered without a provider', async () => {
    verification = { available: false, state: 'none' };
    await show(<VerificationScreen />);
    expect(await screen.findByText(/not available/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('I agree, take a selfie')).toBeNull();
  });
});

describe('only verified people', () => {
  const LABEL = 'Only verified people can see me';
  it.each([
    [false, false, false],
    [true, false, true],
    [false, true, true],
  ])('available %s, on %s: shown %s', async (available, on, shown) => {
    verification = { available, state: 'none' };
    settings = { ...settings, visibleToVerifiedOnly: on };
    await show(<SettingsScreen />);
    await screen.findByText('New messages');
    if (shown) expect(await screen.findByLabelText(LABEL)).toBeOnTheScreen();
    else expect(screen.queryByLabelText(LABEL)).toBeNull();
  });
});

it('makes a copy after a code, shares it again without another, and leaves no file', async () => {
  const { unmount } = await show(<ExportScreen />);
  await press('Send me a code');
  await fireEvent.changeText(await screen.findByLabelText('6-digit code'), '123456');
  await press('Make my copy');
  expect(await screen.findByText('Your copy is ready')).toBeOnTheScreen();
  expect([...mockFiles.values()][0]).toContain('+919876543210');
  await waitFor(() => {
    expect(Sharing.shareAsync).toHaveBeenCalledTimes(1);
  });
  await press('Save or share the file');
  expect(Sharing.shareAsync).toHaveBeenCalledTimes(2);
  await unmount();
  expect(mockFiles.size).toBe(0);
});
