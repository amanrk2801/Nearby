import {
  type Match,
  type Matches,
  type Message,
  messagesSchema,
  type RealtimePayload,
} from '@nearby/contracts';
import {
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { request } from '@/services/api';
import { MATCHES } from '../matching/api';

/** The messages of one conversation on this phone. Oldest first and always without gaps. */
export interface Thread {
  items: Message[];
  hasOlder: boolean;
  otherReadSeq: number | null;
}
export const threadKey = (conversationId: string) => ['messages', conversationId];

const page = (conversationId: string, query: string, signal?: AbortSignal) =>
  request(`/v1/conversations/${conversationId}/messages${query}`, {
    response: messagesSchema,
    ...(signal && { signal }),
  });

/** Adds only what follows directly. Null when something in between is missing. */
export function append(items: Message[], message: Message): Message[] | null {
  const last = items.at(-1)?.seq ?? 0;
  if (message.seq <= last) return items;
  return message.seq === last + 1 ? [...items, message] : null;
}

/** Loads the latest messages. After that, every refetch only collects what is new. */
export function useThread(conversationId: string) {
  const queryClient = useQueryClient();
  const key = threadKey(conversationId);
  return useQuery({
    queryKey: key,
    queryFn: async ({ signal }): Promise<Thread> => {
      const held = () => queryClient.getQueryData<Thread>(key);
      if (!held()?.items.length) {
        const { items, hasMore, otherReadSeq } = await page(conversationId, '', signal);
        return { items, hasOlder: hasMore, otherReadSeq };
      }
      const missed: Message[] = [];
      let answer;
      do {
        const last = missed.at(-1) ?? held()?.items.at(-1);
        answer = await page(conversationId, `?afterSeq=${last?.seq ?? 0}`, signal);
        missed.push(...answer.items);
      } while (answer.hasMore);
      // Read again: some may have arrived over the socket in the meantime.
      const now = held();
      return {
        items: missed.reduce((items, message) => append(items, message) ?? items, now?.items ?? []),
        hasOlder: now?.hasOlder ?? false,
        otherReadSeq: answer.otherReadSeq,
      };
    },
  });
}

export function useOlder(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (firstSeq: number) => page(conversationId, `?beforeSeq=${firstSeq}`),
    onSuccess: ({ items, hasMore }, firstSeq) => {
      queryClient.setQueryData<Thread>(threadKey(conversationId), (thread) =>
        thread?.items[0]?.seq === firstSeq
          ? { ...thread, items: [...items, ...thread.items], hasOlder: hasMore }
          : thread,
      );
    },
  });
}

/** Puts a message that arrived, or was just sent, everywhere it is shown. */
export function receive(queryClient: QueryClient, message: Message): void {
  const key = threadKey(message.conversationId);
  const thread = queryClient.getQueryData<Thread>(key);
  if (thread) {
    const items = append(thread.items, message);
    if (items) queryClient.setQueryData<Thread>(key, { ...thread, items });
    else void queryClient.invalidateQueries({ queryKey: key });
  }
  const known = changeMatch(queryClient, message.conversationId, (match) =>
    message.seq <= (match.lastMessage?.seq ?? 0)
      ? match
      : {
          ...match,
          lastMessage: message,
          unread: match.unread + (message.senderId === match.person.id ? 1 : 0),
        },
  );
  if (!known) void queryClient.invalidateQueries({ queryKey: MATCHES });
}

/** Someone read up to a message: the other person, or this user on another device. */
export function readUpTo(
  queryClient: QueryClient,
  { conversationId, userId, seq }: RealtimePayload<'conversation:read'>,
): void {
  const match = changeMatch(queryClient, conversationId, (now) =>
    now.person.id === userId || seq < (now.lastMessage?.seq ?? 0) ? now : { ...now, unread: 0 },
  );
  if (match?.person.id !== userId) return;
  queryClient.setQueryData<Thread>(
    threadKey(conversationId),
    (thread) => thread && { ...thread, otherReadSeq: Math.max(seq, thread.otherReadSeq ?? 0) },
  );
}

/** Changes a match in the list, which moves it to the top, and on its own. Null if unknown. */
function changeMatch(
  queryClient: QueryClient,
  conversationId: string,
  change: (match: Match) => Match,
): Match | null {
  const list = queryClient.getQueryData<InfiniteData<Matches>>(MATCHES);
  const found = list?.pages
    .flatMap(({ items }) => items)
    .find((match) => match.conversationId === conversationId);
  if (!list || !found) return null;
  const changed = change(found);
  if (changed === found) return found;
  const moves = changed.lastMessage !== found.lastMessage;
  queryClient.setQueryData<InfiniteData<Matches>>(MATCHES, {
    ...list,
    pages: list.pages.map((part, i) => ({
      ...part,
      items: moves
        ? [...(i === 0 ? [changed] : []), ...part.items.filter((match) => match !== found)]
        : part.items.map((match) => (match === found ? changed : match)),
    })),
  });
  queryClient.setQueryData<Match>([...MATCHES, found.id], (match) => match && changed);
  return changed;
}

export function useMarkRead(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (seq: number) =>
      request(`/v1/conversations/${conversationId}/read`, { method: 'POST', body: { seq } }),
    onSuccess: (_, seq) => {
      readUpTo(queryClient, { conversationId, userId: '', seq });
    },
  });
}
