import type { Match, Matches, Message, Messages } from '@nearby/contracts';
import { type InfiniteData, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Alert, type AlertButton } from 'react-native';
import * as api from '@/services/api';
import { MATCHES } from '../matching/api';
import { ChatScreen } from './chat-screen';
import { dayOf } from './dates';
import { clearLive, setOnline, setTyping } from './live';
import { flush, useOutbox } from './outbox';
import { append, readUpTo, receive } from './thread';

jest.mock('@/config/env', () => ({ API_URL: 'http://api.test' }));
jest.mock('@/services/api', () => ({
  ...jest.requireActual<object>('@/services/api'),
  request: jest.fn(),
}));
jest.mock('@/services/realtime', () => ({ showTyping: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockIds}` }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<{ useEffect: (effect: () => void) => void }>('react');
  return {
    useRouter: () => ({ push: jest.fn(), dismissTo: jest.fn() }),
    useFocusEffect: useEffect,
    Stack: {
      Screen: ({ options }: { options: { headerTitle: () => ReactNode } }) => options.headerTitle(),
    },
  };
});
let mockIds = 0;
const request = jest.mocked(api.request);

const MATCH: Match = {
  id: 'match',
  conversationId: 'chat',
  createdAt: new Date().toISOString(),
  sharedIntents: ['friendship'],
  person: { id: 'ravi', displayName: 'Ravi', age: 29, verified: false, photo: null, online: false },
  lastMessage: null,
  unread: 0,
};
const message = (seq: number, body = `m${seq}`, senderId = 'ravi'): Message => ({
  conversationId: 'chat',
  seq,
  senderId,
  clientMessageId: `sent-${seq}`,
  body,
  createdAt: new Date().toISOString(),
});

/** The conversation as the API has it. */
let saved: Message[];
let online: boolean;
let refusal: api.ApiError | null;
let otherReadSeq: number | null;
let queryClient: QueryClient;
beforeEach(() => {
  [saved, online, refusal, otherReadSeq, mockIds] = [[], true, null, 0, 0];
  useOutbox.setState({ items: [], offline: false });
  clearLive();
  request.mockReset();
  request.mockImplementation((path, options) => {
    if (!online) return Promise.reject(new api.ApiError('NETWORK', 'Offline'));
    if (path === '/v1/matches/match') return Promise.resolve(MATCH);
    if (path.endsWith('/read')) return Promise.resolve(undefined);
    if (options?.method === 'POST') {
      if (refusal) return Promise.reject(refusal);
      const { clientMessageId, body } = options.body as { clientMessageId: string; body: string };
      const before = saved.find((item) => item.clientMessageId === clientMessageId);
      if (before) return Promise.resolve(before);
      const added = { ...message(saved.length + 1, body, 'me'), clientMessageId };
      saved.push(added);
      return Promise.resolve(added);
    }
    const [, side, seq] = /(before|after)Seq=(\d+)/.exec(path) ?? [];
    const items = saved.filter((item) =>
      side === 'after' ? item.seq > Number(seq) : side === 'before' ? item.seq < Number(seq) : true,
    );
    return Promise.resolve({ items, hasMore: false, otherReadSeq } satisfies Messages);
  });
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  queryClient.setQueryData<InfiniteData<Matches>>(MATCHES, {
    pages: [{ items: [MATCH], nextCursor: null }],
    pageParams: [''],
  });
});
const show = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <ChatScreen matchId="match" />
    </QueryClientProvider>,
  );
const write = async (text: string) => {
  await fireEvent.changeText(await screen.findByLabelText('Message'), text);
  await fireEvent.press(screen.getByLabelText('Send'));
};
const inList = () => queryClient.getQueryData<InfiniteData<Matches>>(MATCHES)?.pages[0]?.items[0];

describe('chat', () => {
  it('warns about risky messages from the other person, while they are new to each other', async () => {
    saved = [
      message(1, 'Pay me on gpay'),
      message(2, 'My gpay is broken', 'me'),
      message(21, 'Send it by paytm'),
    ];
    await show();
    await screen.findByText('Pay me on gpay');
    expect(screen.getAllByText(/Never send money/)).toHaveLength(1);
  });

  it('sends a message, and shows when it was read', async () => {
    await show();
    await screen.findByText('Say hello to Ravi');
    await write('  Chai?  ');
    expect(await screen.findByText('Chai?')).toBeOnTheScreen();
    expect(await screen.findByText(/· Sent$/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Message')).toHaveProp('value', '');
    await act(() => {
      readUpTo(queryClient, { conversationId: 'chat', userId: 'ravi', seq: 1 });
    });
    expect(await screen.findByText(/· Read$/)).toBeOnTheScreen();
  });

  it('keeps messages written offline, and sends them once in order', async () => {
    saved = [message(1)];
    await show();
    await screen.findByText('m1');
    online = false;
    await write('First');
    await write('Second');
    expect(await screen.findAllByText('Waiting for a connection')).toHaveLength(2);
    online = true;
    await act(() => flush(queryClient));
    expect(saved.map((item) => item.body)).toEqual(['m1', 'First', 'Second']);
    expect(screen.queryByText('Waiting for a connection')).toBeNull();
    expect(screen.getAllByText('First')).toHaveLength(1);
  });

  it('does not double a message whose answer was lost', async () => {
    await show();
    await screen.findByText('Say hello to Ravi');
    const answer = request.getMockImplementation();
    request.mockImplementation(async (path, options) => {
      const result: unknown = await answer?.(path, options);
      if (options?.method === 'POST') throw new api.ApiError('NETWORK', 'Offline');
      return result;
    });
    await write('Once');
    await screen.findByText('Waiting for a connection');
    if (answer) request.mockImplementation(answer);
    // The socket brings it before the phone tries again.
    await act(() => {
      receive(queryClient, saved[0] as Message);
    });
    expect(screen.getAllByText('Once')).toHaveLength(1);
    await act(() => flush(queryClient));
    expect(screen.getAllByText('Once')).toHaveLength(1);
    expect(saved).toHaveLength(1);
  });

  it('says why a message was refused, and offers to delete it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    refusal = new api.ApiError('WAITING_FOR_REPLY', 'You can write more once they reply');
    await show();
    await write('Hello?');
    await fireEvent.press(await screen.findByText(/Not sent. You can write more/));
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    await act(() => {
      buttons.find((button) => button.text === 'Delete')?.onPress?.();
    });
    expect(screen.queryByText('Hello?')).toBeNull();
  });

  it('fetches what is missing when a message arrives out of turn', async () => {
    saved = [message(1)];
    await show();
    await screen.findByText('m1');
    saved = [message(1), message(2), message(3)];
    await act(() => {
      receive(queryClient, message(3));
    });
    expect(await screen.findByText('m2')).toBeOnTheScreen();
    expect(screen.getAllByText('m3')).toHaveLength(1);
  });

  it('marks messages as read while they are on screen', async () => {
    saved = [message(1)];
    await show();
    await screen.findByText('m1');
    saved.push(message(2));
    await act(() => {
      receive(queryClient, message(2));
    });
    await waitFor(() => {
      expect(request).toHaveBeenCalledWith('/v1/conversations/chat/read', {
        method: 'POST',
        body: { seq: 2 },
      });
    });
    await waitFor(() => {
      expect(inList()?.unread).toBe(0);
    });
  });

  it('shows who is online and writing', async () => {
    await show();
    await screen.findByText('Ravi');
    await act(() => {
      setOnline('ravi', true);
    });
    expect(screen.getByText('Online')).toBeOnTheScreen();
    await act(() => {
      setTyping('chat', true);
    });
    expect(screen.getByText('Writing…')).toBeOnTheScreen();
    await act(() => {
      setTyping('chat', false);
    });
  });
});

describe('the list of matches', () => {
  it('counts what arrives once, and only from the other person', () => {
    receive(queryClient, message(1));
    receive(queryClient, message(1));
    expect(inList()).toMatchObject({ unread: 1, lastMessage: { seq: 1 } });
    receive(queryClient, message(2, 'mine', 'me'));
    expect(inList()).toMatchObject({ unread: 1, lastMessage: { body: 'mine' } });
    readUpTo(queryClient, { conversationId: 'chat', userId: 'me', seq: 2 });
    expect(inList()?.unread).toBe(0);
  });
});

it('append adds only the next message', () => {
  const items = [message(1), message(2)];
  expect(append(items, message(2))).toBe(items);
  expect(append(items, message(3))).toHaveLength(3);
  expect(append(items, message(4))).toBeNull();
});

it('names days the way people do', () => {
  const now = new Date(2027, 0, 2, 9);
  expect(dayOf(new Date(2027, 0, 2, 1).toISOString(), now)).toBe('Today');
  expect(dayOf(new Date(2027, 0, 1, 23).toISOString(), now)).toBe('Yesterday');
  expect(dayOf(new Date(2026, 11, 30).toISOString(), now)).toMatch(/30 Dec.* 2026/);
});
