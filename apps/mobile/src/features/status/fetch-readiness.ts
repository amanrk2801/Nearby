import { type Readiness, readinessSchema } from '@nearby/contracts';
import { API_URL } from '@/config/env';

export async function fetchReadiness(signal: AbortSignal): Promise<Readiness> {
  const response = await fetch(`${API_URL}/health/ready`, { signal });
  // 503 carries the same body, saying which dependency is down.
  if (!response.ok && response.status !== 503) throw new Error(`HTTP ${response.status}`);
  return readinessSchema.parse(await response.json());
}
