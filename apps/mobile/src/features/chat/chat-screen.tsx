import Ionicons from '@expo/vector-icons/Ionicons';
import {
  EARLY_MESSAGES,
  type Match,
  type Message,
  type RiskyText,
  riskyText,
} from '@nearby/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { KeyboardView } from '@/components/keyboard-view';
import { ApiError } from '@/services/api';
import { showTyping } from '@/services/realtime';
import { spacing, useTheme } from '@/theme';
import { useMatch } from '../matching/api';
import { usePersonMenu } from '../matching/person-menu';
import { Bubble } from './bubble';
import { Composer } from './composer';
import { dayOf, timeOf } from './dates';
import { useLive } from './live';
import { discard, type Outgoing, send, sendAgain, useOutbox } from './outbox';
import { type Thread, useMarkRead, useOlder, useThread } from './thread';

export function ChatScreen({ matchId }: { matchId: string }) {
  const router = useRouter();
  const { data: match, error, refetch } = useMatch(matchId);
  const ended = error instanceof ApiError && error.code === 'NOT_FOUND';
  if (match && !ended) return <Conversation match={match} />;
  return (
    <KeyboardView edges={['bottom', 'left', 'right']}>
      <View style={styles.middle}>
        {ended ? (
          <>
            <AppText variant="strong">This chat has ended</AppText>
            <Button
              label="Back to matches"
              onPress={() => {
                router.dismissTo('/matches');
              }}
            />
          </>
        ) : error ? (
          <>
            <AppText color="negative">{error.message}</AppText>
            <Button label="Try again" onPress={() => void refetch()} />
          </>
        ) : (
          <ActivityIndicator accessibilityLabel="Loading" />
        )}
      </View>
    </KeyboardView>
  );
}

function Conversation({ match }: { match: Match }) {
  const { conversationId, person } = match;
  const queryClient = useQueryClient();
  const { data: thread, error, refetch } = useThread(conversationId);
  const older = useOlder(conversationId);
  const { items, offline } = useOutbox();
  const waiting = useMemo(
    () => items.filter((item) => item.conversationId === conversationId),
    [items, conversationId],
  );
  useReadMark(match, thread);

  const rows = useMemo(
    () => toRows(thread, waiting, person.id, offline),
    [thread, waiting, person.id, offline],
  );
  const askAbout = ({ clientMessageId: id, refusal }: Outgoing) => {
    Alert.alert('Not sent', refusal ?? undefined, [
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          discard(id);
        },
      },
      {
        text: 'Try again',
        onPress: () => {
          sendAgain(queryClient, id);
        },
      },
    ]);
  };

  return (
    <KeyboardView edges={['bottom', 'left', 'right']}>
      <Header match={match} />
      {rows.length > 0 ? (
        <FlatList
          inverted
          data={rows}
          keyExtractor={(row) => row.id}
          renderItem={({ item: { body, mine, day, time, note, warning, outgoing } }) => (
            <Bubble
              body={body}
              mine={mine}
              day={day}
              time={time}
              note={note}
              warning={warning}
              onPress={
                outgoing?.refusal
                  ? () => {
                      askAbout(outgoing);
                    }
                  : undefined
              }
            />
          )}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => {
            const first = thread?.items[0];
            if (thread?.hasOlder && first && !older.isPending) older.mutate(first.seq);
          }}
        />
      ) : (
        <View style={styles.middle}>
          {thread ? (
            <>
              <AppText variant="strong">Say hello to {person.displayName}</AppText>
              <AppText color="textMuted">
                Chat here until you trust each other, and never send money to someone you haven’t
                met.
              </AppText>
            </>
          ) : error ? (
            <>
              <AppText color="negative">{error.message}</AppText>
              <Button label="Try again" onPress={() => void refetch()} />
            </>
          ) : (
            <ActivityIndicator accessibilityLabel="Loading" />
          )}
        </View>
      )}
      <Composer
        onSend={(body) => {
          send(queryClient, conversationId, body);
        }}
        onTyping={() => {
          showTyping(conversationId);
        }}
      />
    </KeyboardView>
  );
}

function Header({ match: { id, conversationId, person } }: { match: Match }) {
  const theme = useTheme();
  const router = useRouter();
  const openMenu = usePersonMenu();
  const typing = useLive((live) => live.typing[conversationId] ?? false);
  const online = useOnline(person);
  return (
    <Stack.Screen
      options={{
        headerTitle: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${person.displayName}’s profile`}
            onPress={() => {
              router.push({ pathname: '/match/[id]', params: { id } });
            }}
          >
            <AppText variant="strong">{person.displayName}</AppText>
            {(typing || online) && (
              <AppText variant="small" color={typing ? 'textMuted' : 'positive'}>
                {typing ? 'Writing…' : 'Online'}
              </AppText>
            )}
          </Pressable>
        ),
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Block or report"
            hitSlop={12}
            onPress={() => {
              openMenu({
                userId: person.id,
                name: person.displayName,
                onBlocked: () => {
                  router.dismissTo('/matches');
                },
              });
            }}
          >
            <Ionicons name="ellipsis-vertical" size={22} color={theme.text} />
          </Pressable>
        ),
      }}
    />
  );
}

/** False also when either of the two hides it. */
export function useOnline(person: Match['person']): boolean {
  const live = useLive((state) => state.online[person.id]);
  return person.online !== null && (live ?? person.online);
}

/** Marks their messages as read while they are on screen. */
function useReadMark({ conversationId, unread }: Match, thread: Thread | undefined): void {
  const { mutate } = useMarkRead(conversationId);
  const seq = thread?.items.at(-1)?.seq;
  useFocusEffect(
    useCallback(() => {
      if (seq !== undefined && unread > 0) mutate(seq);
    }, [seq, unread, mutate]),
  );
}

interface RowData {
  id: string;
  body: string;
  mine: boolean;
  day: string | null;
  time: string | null;
  note?: { text: string; problem?: boolean } | undefined;
  warning?: string | undefined;
  outgoing?: Outgoing;
}

const ADVICE: Record<RiskyText, string> = {
  payment: 'Never send money to someone you haven’t met. Report anyone who asks.',
  link: 'Be careful with links from someone you’ve just met.',
  phone: 'Keep chatting here until you trust them. You can’t block them in other apps from Nearby.',
};
/** Worked out on the phone. What they wrote goes nowhere for this. */
function adviceOn({ seq, body }: Message): string | undefined {
  const risk = seq <= EARLY_MESSAGES ? riskyText(body) : null;
  return risk ? ADVICE[risk] : undefined;
}

/** Newest first, as an inverted list wants it. */
function toRows(
  thread: Thread | undefined,
  waiting: Outgoing[],
  personId: string,
  offline: boolean,
): RowData[] {
  const messages = thread?.items ?? [];
  const lastOfMine = messages.findLast((message) => message.senderId !== personId);
  const describe = (message: Message, i: number): RowData => {
    const day = dayOf(message.createdAt);
    const before = messages[i - 1];
    return {
      id: String(message.seq),
      body: message.body,
      mine: message.senderId !== personId,
      day: before && dayOf(before.createdAt) === day ? null : day,
      time: timeOf(message.createdAt),
      warning: message.senderId === personId ? adviceOn(message) : undefined,
      note:
        message === lastOfMine && waiting.length === 0
          ? { text: (thread?.otherReadSeq ?? 0) >= message.seq ? 'Read' : 'Sent' }
          : undefined,
    };
  };
  const confirmed = new Set(messages.map((message) => message.clientMessageId));
  return [
    ...messages.map(describe),
    ...waiting
      // The socket can be faster than the answer to sending.
      .filter((item) => !confirmed.has(item.clientMessageId))
      .map((outgoing) => ({
        id: outgoing.clientMessageId,
        body: outgoing.body,
        mine: true,
        day: null,
        time: null,
        note: outgoing.refusal
          ? { text: `Not sent. ${outgoing.refusal}. Tap for more`, problem: true }
          : { text: offline ? 'Waiting for a connection' : 'Sending' },
        outgoing,
      })),
  ].reverse();
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.sm },
  list: { padding: spacing.md },
});
