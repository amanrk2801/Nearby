import { type Readiness, readinessSchema } from '@nearby/contracts';
import { API_URL } from '@/config/env';

const TIMEOUT_MS = 8_000;

export async function fetchReadiness(signal: AbortSignal): Promise<Readiness> {
  // fetch has no time limit of its own, so an unreachable address would otherwise wait forever.
  const controller = new AbortController();
  const abort = () => {
    controller.abort();
  };
  const timer = setTimeout(abort, TIMEOUT_MS);
  signal.addEventListener('abort', abort);
  try {
    const response = await fetch(`${API_URL}/health/ready`, { signal: controller.signal });
    // 503 carries the same body, saying which dependency is down.
    if (!response.ok && response.status !== 503) throw new Error(`HTTP ${response.status}`);
    return readinessSchema.parse(await response.json());
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
