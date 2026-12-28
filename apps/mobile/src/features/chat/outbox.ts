import { messageSchema } from '@nearby/contracts';
import type { QueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { ApiError, request } from '@/services/api';
import { useSession } from '@/store/session';
import { receive } from './thread';

export interface Outgoing {
  clientMessageId: string;
  conversationId: string;
  body: string;
  /** Why the API refused it. Until then it is on its way, and tried again when offline. */
  refusal: string | null;
}
/** Messages that the API has not confirmed, in the order they were written. Memory only. */
export const useOutbox = create<{ items: Outgoing[]; offline: boolean }>()(() => ({
  items: [],
  offline: false,
}));

const RETRY_MS = 5_000;
let sending = false;
let retry: ReturnType<typeof setTimeout> | undefined;

const change = (id: string, to: (item: Outgoing) => Outgoing[]) => {
  useOutbox.setState(({ items }) => ({
    items: items.flatMap((item) => (item.clientMessageId === id ? to(item) : [item])),
  }));
};
useSession.subscribe(({ status }) => {
  if (status === 'signed-out') useOutbox.setState({ items: [], offline: false });
});

export function send(queryClient: QueryClient, conversationId: string, body: string): void {
  const message = { clientMessageId: Crypto.randomUUID(), conversationId, body, refusal: null };
  useOutbox.setState(({ items }) => ({ items: [...items, message] }));
  void flush(queryClient);
}

export function sendAgain(queryClient: QueryClient, id: string): void {
  change(id, (item) => [{ ...item, refusal: null }]);
  void flush(queryClient);
}

export const discard = (id: string): void => {
  change(id, () => []);
};

/**
 * Sends what is waiting, one at a time to keep the order. Sending twice is harmless: the API knows
 * a message by its clientMessageId.
 */
export async function flush(queryClient: QueryClient): Promise<void> {
  if (sending) return;
  sending = true;
  clearTimeout(retry);
  try {
    for (;;) {
      const next = useOutbox.getState().items.find((item) => item.refusal === null);
      if (!next) break;
      const { clientMessageId: id, conversationId, body } = next;
      try {
        const message = await request(`/v1/conversations/${conversationId}/messages`, {
          method: 'POST',
          body: { clientMessageId: id, body },
          response: messageSchema,
        });
        receive(queryClient, message);
        change(id, () => []);
        useOutbox.setState({ offline: false });
      } catch (error) {
        if (error instanceof ApiError && error.code !== 'NETWORK') {
          change(id, (item) => [{ ...item, refusal: error.message }]);
          continue;
        }
        useOutbox.setState({ offline: true });
        retry = setTimeout(() => void flush(queryClient), RETRY_MS);
        break;
      }
    }
  } finally {
    sending = false;
  }
}
