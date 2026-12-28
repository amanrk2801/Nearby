import { z } from 'zod';

/** Response of GET /health/live. */
export const livenessSchema = z.object({ status: z.literal('ok') });
export type Liveness = z.infer<typeof livenessSchema>;

const dependencyStatusSchema = z.enum(['up', 'down']);

/** Response of GET /health/ready. Says only up or down: never error text or hostnames. */
export const readinessSchema = z.object({
  status: z.enum(['ok', 'unavailable']),
  checks: z.object({
    database: dependencyStatusSchema,
    redis: dependencyStatusSchema,
  }),
});
export type Readiness = z.infer<typeof readinessSchema>;
export type DependencyStatus = z.infer<typeof dependencyStatusSchema>;
