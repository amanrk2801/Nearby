import { TYPING_SECONDS } from '@nearby/contracts';
import { create } from 'zustand';

interface Live {
  /** Changes since the list of matches was loaded, by person. */
  online: Record<string, boolean>;
  /** Conversations in which the other person is writing. */
  typing: Record<string, boolean>;
}
/** What is true only at this moment, and is never stored. */
export const useLive = create<Live>()(() => ({ online: {}, typing: {} }));

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function setOnline(userId: string, online: boolean): void {
  useLive.setState((live) => ({ online: { ...live.online, [userId]: online } }));
}

export function setTyping(conversationId: string, typing: boolean): void {
  clearTimeout(timers.get(conversationId));
  useLive.setState((live) => ({ typing: { ...live.typing, [conversationId]: typing } }));
  if (!typing) return;
  timers.set(
    conversationId,
    setTimeout(() => {
      setTyping(conversationId, false);
    }, TYPING_SECONDS * 1000),
  );
}

export function clearLive(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  useLive.setState({ online: {}, typing: {} });
}
