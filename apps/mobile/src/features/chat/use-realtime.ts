import type { NearbySession } from '@nearby/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { openRealtime } from '@/services/realtime';
import { useInReview } from '../account/api';
import { MATCHES } from '../matching/api';
import { clearDeck } from '../nearby/deck';
import { clearLive, setOnline, setTyping } from './live';
import { flush } from './outbox';
import { readUpTo, receive } from './thread';

/** Keeps matches and chats up to date while the app is open. Mount once, when signed in. */
export function useRealtime(): void {
  const queryClient = useQueryClient();
  // Refused until then, and after a refusal the socket does not try again.
  const inReview = useInReview();
  useEffect(() => {
    if (inReview) return;
    const refresh = (...keys: string[][]) => {
      for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
    };
    const open = () =>
      openRealtime({
        connected: () => {
          clearLive();
          refresh(MATCHES, ['messages'], ['notifications']);
          void flush(queryClient);
        },
        refused: () => {
          refresh(['me']);
        },
        'message:new': (message) => {
          setTyping(message.conversationId, false);
          receive(queryClient, message);
        },
        'conversation:read': (read) => {
          readUpTo(queryClient, read);
        },
        typing: ({ conversationId }) => {
          setTyping(conversationId, true);
        },
        presence: ({ userId, online }) => {
          setOnline(userId, online);
        },
        'match:new': () => {
          refresh(MATCHES, ['notifications']);
        },
        'match:ended': () => {
          refresh(MATCHES, ['messages'], ['notifications']);
        },
        'nearby:expired': () => {
          queryClient.setQueryData<NearbySession | null>(['nearby'], null);
          clearDeck(queryClient);
        },
      });
    // Closed in the background, where push takes over.
    let close = AppState.currentState === 'background' ? null : open();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        close?.();
        close = null;
      } else if (state === 'active') close ??= open();
    });
    return () => {
      subscription.remove();
      close?.();
      clearLive();
    };
  }, [queryClient, inReview]);
}
