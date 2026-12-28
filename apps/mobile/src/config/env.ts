import { z } from 'zod';

// Expo replaces process.env.EXPO_PUBLIC_* at build time, so the name must be written out in full.
export const API_URL = z
  .url({ protocol: /^https?$/, error: 'Set EXPO_PUBLIC_API_URL: see apps/mobile/.env.example' })
  .parse(process.env.EXPO_PUBLIC_API_URL);
