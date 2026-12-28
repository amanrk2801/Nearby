import type { Message } from '@nearby/contracts';

export type MessageRow = {
  conversation_id: string;
  seq: string;
  sender_id: string | null;
  client_message_id: string | null;
  body: string;
  created_at: string;
};

export const toMessage = (row: MessageRow): Message => ({
  conversationId: row.conversation_id,
  seq: Number(row.seq),
  senderId: row.sender_id,
  clientMessageId: row.client_message_id,
  body: row.body,
  createdAt: new Date(row.created_at).toISOString(),
});
