import type { Intent } from '@nearby/contracts';

export const INTENTS: readonly { value: Intent; label: string }[] = [
  { value: 'dating', label: 'Dating' },
  { value: 'friendship', label: 'Friendship' },
  { value: 'conversation', label: 'Conversation' },
];
export const intentLabel = (intent: Intent) =>
  INTENTS.find((option) => option.value === intent)?.label ?? intent;
