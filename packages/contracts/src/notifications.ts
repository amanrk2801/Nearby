import { z } from 'zod';

export const settingsSchema = z.object({
  /** Both of these work in two directions: who hides theirs does not see other people's. */
  showOnlineStatus: z.boolean(),
  sendReadReceipts: z.boolean(),
  notifyMatches: z.boolean(),
  notifyMessages: z.boolean(),
  notifySessionExpiry: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;
export const settingsChangeSchema = settingsSchema.partial();

export const notificationTypeSchema = z.enum(['match', 'photo_rejected']);
export type NotificationType = z.infer<typeof notificationTypeSchema>;
export const notificationSchema = z.object({
  id: z.uuid(),
  type: notificationTypeSchema,
  /** What it is about, for opening the right screen. */
  matchId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  read: z.boolean(),
});
export type AppNotification = z.infer<typeof notificationSchema>;
export const notificationsSchema = z.object({
  items: z.array(notificationSchema),
  unread: z.number().int(),
});

export const pushTokenSchema = z.object({
  token: z.string().min(1).max(4096),
  platform: z.enum(['ios', 'android']),
});
export type PushToken = z.infer<typeof pushTokenSchema>;
