import { z } from 'zod';

export const MESSAGE_MAX = 2000;
/** How many messages may wait for a first reply. */
export const UNANSWERED_MAX = 5;

const seqSchema = z.number().int().min(0);
const querySeqSchema = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** `seq` counts up by one in each conversation, so a gap means that something was missed. */
export const messageSchema = z.object({
  conversationId: z.uuid(),
  seq: seqSchema,
  /** Null for a message from Nearby itself. */
  senderId: z.uuid().nullable(),
  clientMessageId: z.uuid().nullable(),
  body: z.string(),
  createdAt: z.iso.datetime(),
});
export type Message = z.infer<typeof messageSchema>;

export const sendMessageSchema = z.object({
  /** Made by the phone. Sending the same one again returns the first result. */
  clientMessageId: z.uuid(),
  body: z
    .string()
    .trim()
    .min(1, 'Write a message')
    .max(MESSAGE_MAX, `Use at most ${MESSAGE_MAX} characters`)
    .refine((text) => !text.includes('\u0000'), 'Remove the special characters'),
});
export type SendMessage = z.infer<typeof sendMessageSchema>;

/** `beforeSeq` for older messages, `afterSeq` to catch up, neither for the latest. */
export const messagesQuerySchema = z
  .object({ beforeSeq: querySeqSchema.optional(), afterSeq: querySeqSchema.optional() })
  .refine((query) => query.beforeSeq === undefined || query.afterSeq === undefined, {
    error: 'Use only one of beforeSeq and afterSeq',
  });
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;

export const messagesSchema = z.object({
  /** Oldest first. */
  items: z.array(messageSchema),
  /** Whether there are more in the direction that was asked for. */
  hasMore: z.boolean(),
  /** How far the other person has read. Null unless both share read receipts. */
  otherReadSeq: seqSchema.nullable(),
});
export type Messages = z.infer<typeof messagesSchema>;

export const readRequestSchema = z.object({ seq: seqSchema });

/** What the server sends over the socket. The socket only speeds things up: REST has it all. */
export const realtimeEvents = {
  'message:new': messageSchema,
  'conversation:read': z.object({
    conversationId: z.uuid(),
    userId: z.uuid(),
    seq: seqSchema,
  }),
  typing: z.object({ conversationId: z.uuid() }),
  presence: z.object({ userId: z.uuid(), online: z.boolean() }),
  'match:new': z.object({ matchId: z.uuid() }),
  'match:ended': z.object({ matchId: z.uuid() }),
  'nearby:expired': z.object({}),
} as const;
export type RealtimeEvent = keyof typeof realtimeEvents;
export type RealtimePayload<E extends RealtimeEvent> = z.infer<(typeof realtimeEvents)[E]>;
export const REALTIME_PATH = '/v1/realtime';
/** The only thing a phone sends over the socket. */
export const typingSchema = z.object({ conversationId: z.uuid() });
/** Typing is shown for this long after the last sign of it. */
export const TYPING_SECONDS = 5;
