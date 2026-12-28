import { meSchema } from '@nearby/contracts';
import { useSession } from '@/store/session';
import { endSession, request, restoreSession, startSession } from './api';
import { tokenStore } from './token-store';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('./token-store', () => {
  let token: string | null = null;
  return {
    tokenStore: {
      read: () => Promise.resolve(token),
      write: (value: string) => Promise.resolve(void (token = value)),
      clear: () => Promise.resolve(void (token = null)),
    },
  };
});

const ME = {
  id: '0197a1b2-7c3d-7e4f-8a5b-6c7d8e9f0a1b',
  status: 'onboarding',
  onboarding: [],
  deletionAt: null,
};
let valid = 'access-1';
let online = true;
let refreshAllowed = true;
let calls: string[] = [];

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const refuse = () =>
  reply(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in', requestId: 'r' } });

beforeEach(async () => {
  await endSession();
  [valid, online, refreshAllowed, calls] = ['access-1', true, true, []];
  jest.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    const path = (url as string).replace('http://api.test', '');
    calls.push(path);
    if (!online) return Promise.reject(new TypeError('Network request failed'));
    if (path === '/v1/auth/refresh') {
      if (!refreshAllowed) return refuse();
      valid = 'access-2';
      return reply(200, { accessToken: valid, refreshToken: 'refresh-2' });
    }
    const { Authorization } = init?.headers as Record<string, string>;
    return Authorization === `Bearer ${valid}` ? reply(200, ME) : refuse();
  });
});

const me = () => request('/v1/me', { response: meSchema });
const signedIn = (accessToken: string) => startSession({ accessToken, refreshToken: 'refresh-1' });
const refreshes = () => calls.filter((path) => path === '/v1/auth/refresh').length;

describe('request', () => {
  it('uses the current access token', async () => {
    await signedIn('access-1');
    expect(await me()).toEqual(ME);
    expect(calls).toEqual(['/v1/me']);
  });

  it('renews an expired token once for many requests, then repeats them', async () => {
    await signedIn('expired');
    expect(await Promise.all([me(), me(), me()])).toEqual([ME, ME, ME]);
    expect(refreshes()).toBe(1);
    expect(await tokenStore.read()).toBe('refresh-2');
  });

  it('signs out when the API refuses to renew', async () => {
    await signedIn('expired');
    refreshAllowed = false;
    await expect(me()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(useSession.getState().status).toBe('signed-out');
    expect(await tokenStore.read()).toBeNull();
  });

  it('stays signed in while offline', async () => {
    await signedIn('access-1');
    online = false;
    await expect(me()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(useSession.getState().status).toBe('signed-in');
    expect(await tokenStore.read()).toBe('refresh-1');
  });
});

describe('restoreSession', () => {
  it('opens the app offline when a session is stored', async () => {
    await tokenStore.write('refresh-1');
    online = false;
    await restoreSession();
    expect(useSession.getState().status).toBe('signed-in');
  });
});
