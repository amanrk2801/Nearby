import { AppError } from '../http/app-error.js';

const MASKS: [RegExp, string][] = [
  [/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]'],
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]'],
  [/\+?\d[\d -]{8,}\d/g, '[number]'],
  // Two decimals with three or more places: a latitude and longitude pair.
  [/-?\d{1,3}\.\d{3,}[\s,]+-?\d{1,3}\.\d{3,}/g, '[coordinates]'],
];

/** Second line of defence for free text. The first is not putting personal data in messages. */
export function mask(text: string): string {
  return MASKS.reduceRight((result, [pattern, label]) => result.replace(pattern, label), text);
}

const DATABASE_FIELDS = ['code', 'table', 'column', 'constraint'] as const;

/**
 * Describes an error for the log. Drizzle puts query parameters in its message, PostgreSQL quotes
 * the offending value, and JSON and Zod errors can quote the request. For those the text is left
 * out; the type, database code and stack frames are enough to find the cause.
 */
export function safeError(error: unknown, depth = 0): Record<string, unknown> {
  if (!(error instanceof Error)) return { type: typeof error };
  const record = error as Error & Record<string, unknown>;
  const result: Record<string, unknown> = { type: error.constructor.name };

  if (quotesData(record)) {
    for (const field of DATABASE_FIELDS) {
      if (typeof record[field] === 'string') result[field] = record[field];
    }
  } else {
    result.message = mask(error.message);
  }
  if (!(error instanceof AppError)) {
    result.stack = error.stack
      ?.split('\n')
      .filter((line) => /^\s+at /.test(line))
      .join('\n');
  }
  if (error.cause !== undefined && depth < 3) result.cause = safeError(error.cause, depth + 1);
  return result;
}

function quotesData(error: Error & Record<string, unknown>): boolean {
  return (
    error instanceof SyntaxError || 'params' in error || 'severity' in error || 'issues' in error
  );
}
