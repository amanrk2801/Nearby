import {
  REALTIME_PATH,
  type RealtimeEvent,
  realtimeEvents,
  type RealtimePayload,
} from '@nearby/contracts';
import { io, type Socket } from 'socket.io-client';
import { API_URL } from '@/config/env';
import { currentToken } from './api';

export type RealtimeHandlers = { [E in RealtimeEvent]: (payload: RealtimePayload<E>) => void } & {
  /** Runs on every connection. Anything may have been missed before it. */
  connected: () => void;
  /** The account may not use this any more, for example because it was suspended. */
  refused: () => void;
};

const TYPING_EVERY_MS = 2_000;
const RETRY_MS = 3_000;
let current: Socket | null = null;
let typedAt = 0;

/**
 * Opens the socket that brings news from the server, and keeps it open until the returned function
 * is called. Losing the connection for a while is normal: `connected` is the time to catch up.
 */
export function openRealtime(handlers: RealtimeHandlers): () => void {
  let renew = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const socket = io(API_URL, {
    path: REALTIME_PATH,
    transports: ['websocket'],
    forceNew: true,
    auth: (send) => {
      currentToken(renew).then(
        (token) => {
          renew = false;
          send({ token });
        },
        () => {
          send({});
        },
      );
    },
  });
  const connectSoon = () => {
    clearTimeout(retry);
    retry = setTimeout(() => socket.connect(), RETRY_MS);
  };
  socket.on('connect', handlers.connected);
  socket.on('connect_error', (error) => {
    if (error.message === 'FORBIDDEN') handlers.refused();
    // Without an answer, socket.io tries again by itself. After a refusal it does not.
    else if (!socket.active) {
      renew = error.message === 'UNAUTHENTICATED';
      connectSoon();
    }
  });
  socket.on('disconnect', (reason) => {
    // The access token ran out, or this device was signed out. Renewing tells which.
    if (reason === 'io server disconnect') {
      renew = true;
      connectSoon();
    }
  });
  socket.onAny((name: string, raw: unknown) => {
    if (!(name in realtimeEvents)) return;
    const event = name as RealtimeEvent;
    const { data, success } = realtimeEvents[event].safeParse(raw);
    if (success) (handlers[event] as (payload: unknown) => void)(data);
  });
  current = socket;
  return () => {
    clearTimeout(retry);
    socket.disconnect();
    if (current === socket) current = null;
  };
}

/** Lets the other person see that a message is being written. */
export function showTyping(conversationId: string): void {
  if (!current?.connected || Date.now() - typedAt < TYPING_EVERY_MS) return;
  typedAt = Date.now();
  current.emit('typing', { conversationId });
}
