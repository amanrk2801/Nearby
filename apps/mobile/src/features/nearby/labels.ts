import type { DistanceBand, NearbyMinutes, NearbyRadius } from '@nearby/contracts';

export const DISTANCE: Record<DistanceBand, string> = {
  very_close: 'Very close',
  walking_distance: 'Walking distance',
  wider_area: 'Wider area',
};
export const RADII: readonly { value: NearbyRadius; label: string }[] = [
  { value: 250, label: 'Very close (250 m)' },
  { value: 500, label: 'Walking distance (500 m)' },
  { value: 1000, label: 'Wider area (1 km)' },
];
export const DURATIONS: readonly { value: NearbyMinutes; label: string }[] = [
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
  { value: 240, label: '4 hours' },
];

/** "1 h 20 min", "12 min", or "less than a minute". */
export function timeLeft(expiresAt: string, now: number): string {
  const minutes = Math.floor((Date.parse(expiresAt) - now) / 60_000);
  if (minutes < 1) return 'less than a minute';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 && `${hours} h`, rest > 0 && `${rest} min`].filter(Boolean).join(' ');
}
