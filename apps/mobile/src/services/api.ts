import { type ErrorCode, errorResponseSchema, type Tokens, tokensSchema } from '@nearby/contracts';
import type { z } from 'zod';
import { API_URL } from '@/config/env';
import { useSession } from '@/store/session';
import { tokenStore } from './token-store';

const TIMEOUT_MS = 10_000;

/** NETWORK means no usable answer arrived. Every other code comes from the API. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | 'NETWORK' | (string & {}),
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Checks the response. Leave out when the endpoint returns nothing. */
  response?: z.ZodType<T>;
  signal?: AbortSignal;
}

let accessToken: string | null = null;
let refreshing: Promise<string> | null = null;

/** Calls a public endpoint. */
export async function publicRequest<T = void>(path: string, options: RequestOptions<T> = {}) {
  return send(path, options, null);
}

/** Calls an endpoint as the signed-in user, renewing the access token when needed. */
export async function request<T = void>(path: string, options: RequestOptions<T> = {}): Promise<T> {
  const token = accessToken ?? (await renew());
  try {
    return await send(path, options, token);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
    // Another request may already have renewed it.
    return send(path, options, accessToken !== token && accessToken ? accessToken : await renew());
  }
}

/** For the socket, which signs in like a request does. */
export async function currentToken(renewNow: boolean): Promise<string> {
  return renewNow ? renew() : (accessToken ?? renew());
}

export async function startSession(tokens: Tokens): Promise<void> {
  await tokenStore.write(tokens.refreshToken);
  accessToken = tokens.accessToken;
  useSession.getState().setStatus('signed-in');
}

export async function endSession(): Promise<void> {
  accessToken = null;
  await tokenStore.clear();
  useSession.getState().setStatus('signed-out');
}

/** Decides the first screen without waiting for the network. */
export async function restoreSession(): Promise<void> {
  const token = await tokenStore.read().catch(() => null);
  useSession.getState().setStatus(token ? 'signed-in' : 'signed-out');
}

/** One renewal at a time: two at once would look like a stolen token to the API. */
function renew(): Promise<string> {
  refreshing ??= doRenew().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function doRenew(): Promise<string> {
  const refreshToken = await tokenStore.read();
  try {
    if (!refreshToken) throw new ApiError('UNAUTHENTICATED', 'Sign in to continue');
    const tokens = await send(
      '/v1/auth/refresh',
      { method: 'POST', body: { refreshToken }, response: tokensSchema },
      null,
    );
    await tokenStore.write(tokens.refreshToken);
    accessToken = tokens.accessToken;
    return tokens.accessToken;
  } catch (error) {
    // Only the API can end the session. Being offline must not sign anyone out.
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') await endSession();
    throw error;
  }
}

async function send<T>(path: string, options: RequestOptions<T>, token: string | null): Promise<T> {
  const controller = new AbortController();
  const abort = () => {
    controller.abort();
  };
  // fetch has no time limit of its own.
  const timer = setTimeout(abort, TIMEOUT_MS);
  options.signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token !== null && { Authorization: `Bearer ${token}` }),
      },
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    });
    if (!response.ok) {
      const { error } = errorResponseSchema.parse(await response.json());
      throw new ApiError(error.code, error.message, error.retryAfterSeconds);
    }
    return options.response ? options.response.parse(await response.json()) : (undefined as T);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('NETWORK', 'Can’t reach Nearby. Check your connection and try again');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}
