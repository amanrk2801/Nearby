/** "Try again in 25 seconds", "in 3 minutes", "in 2 hours". */
export function waitMessage(seconds: number): string {
  const [amount, unit] =
    seconds < 90
      ? [seconds, 'second']
      : seconds < 5400
        ? [Math.ceil(seconds / 60), 'minute']
        : [Math.ceil(seconds / 3600), 'hour'];
  return `Too many attempts. Try again in ${amount} ${unit}${amount === 1 ? '' : 's'}`;
}
