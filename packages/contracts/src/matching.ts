import { z } from 'zod';
import { messageSchema } from './chat.js';
import { personSchema } from './discovery.js';
import { intentSchema } from './preferences.js';

export const swipeDirectionSchema = z.enum(['like', 'pass']);
export type SwipeDirection = z.infer<typeof swipeDirectionSchema>;
export const swipeRequestSchema = z.object({
  targetId: z.uuid(),
  direction: swipeDirectionSchema,
});

/** A match as it appears in a list. Everything else about the person is a separate request. */
export const matchSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  createdAt: z.iso.datetime(),
  sharedIntents: z.array(intentSchema),
  person: z.object({
    id: z.uuid(),
    displayName: z.string(),
    age: z.number().int(),
    verified: z.boolean(),
    photo: z.object({ id: z.uuid(), url: z.url() }).nullable(),
    /** Null unless both show when they are online. */
    online: z.boolean().nullable(),
  }),
  lastMessage: messageSchema.nullable(),
  unread: z.number().int(),
});
export type Match = z.infer<typeof matchSchema>;

/** `match` is null both when they have not liked back and when they never will. */
export const swipeResponseSchema = z.object({ match: matchSchema.nullable() });

export const pageQuerySchema = z.object({ cursor: z.string().max(200).optional() });
export const matchesSchema = z.object({
  items: z.array(matchSchema),
  nextCursor: z.string().nullable(),
});
export type Matches = z.infer<typeof matchesSchema>;

export const matchProfileSchema = personSchema.extend({ sharedIntents: z.array(intentSchema) });
export type MatchProfile = z.infer<typeof matchProfileSchema>;
