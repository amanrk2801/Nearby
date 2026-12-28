import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import { StatusScreen } from './status-screen';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));

function respond(status: number, body: unknown) {
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
}

async function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <StatusScreen />
    </QueryClientProvider>,
  );
}

afterEach(() => jest.restoreAllMocks());

describe('StatusScreen', () => {
  it('shows that the API is ready', async () => {
    respond(200, { status: 'ok', checks: { database: 'up', redis: 'up' } });
    await renderScreen();
    expect(await screen.findByText('API is ready')).toBeTruthy();
  });

  it('says which dependency is down', async () => {
    respond(503, { status: 'unavailable', checks: { database: 'up', redis: 'down' } });
    await renderScreen();
    expect(await screen.findByText('API is unavailable')).toBeTruthy();
    expect(screen.getByText('redis: down')).toBeTruthy();
  });

  it('gives up when the API never answers', async () => {
    jest.useFakeTimers();
    jest.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('Aborted'));
          });
        }),
    );
    await renderScreen();
    expect(screen.getByText('Checking the API…')).toBeTruthy();
    await act(() => jest.advanceTimersByTimeAsync(8_100));
    expect(screen.getByText('Cannot reach the API')).toBeTruthy();
    jest.useRealTimers();
  });

  it('rejects a response that does not match the contract', async () => {
    respond(200, { status: 'fine' });
    await renderScreen();
    expect(await screen.findByText('Cannot reach the API')).toBeTruthy();
  });
});
