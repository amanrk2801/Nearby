import { errorResponseSchema } from '@nearby/contracts';
import type { z } from 'zod';

const KEY = 'nearby.staffToken';
/** Gone when the tab closes. */
export const token = {
  read: () => sessionStorage.getItem(KEY),
  write: (value: string) => {
    sessionStorage.setItem(KEY, value);
  },
  clear: () => {
    sessionStorage.removeItem(KEY);
  },
};

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/v1/admin/${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token.read() ?? ''}`,
      },
    });
  } catch {
    throw new ApiError('NETWORK', 'The API can’t be reached');
  }
  if (response.ok) return response;
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiError('NETWORK', `The API answered ${response.status}`);
  throw new ApiError(parsed.data.error.code, parsed.data.error.message);
}

export async function get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  return schema.parse(await (await call(path)).json());
}
export async function post(path: string, body: unknown): Promise<void> {
  await call(path, { method: 'POST', body: JSON.stringify(body) });
}
