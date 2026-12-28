import { CELL_REFRESH_SECONDS } from '@nearby/contracts';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { request } from '@/services/api';
import { locateCell } from './locate';

/**
 * Tells the API when the phone has moved to another cell. Only while Nearby is on and the app is
 * open: there is no location use in the background.
 */
export function useCellRefresh(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let last = Date.now();
    const refresh = async () => {
      if (AppState.currentState !== 'active') return;
      if (Date.now() - last < CELL_REFRESH_SECONDS * 1000) return;
      last = Date.now();
      try {
        const body = await locateCell({ ask: false });
        await request('/v1/nearby/session/cell', { method: 'PATCH', body });
      } catch {
        // The previous cell stays in use. The next attempt follows in a few minutes.
      }
    };
    const timer = setInterval(() => void refresh(), 30_000);
    const subscription = AppState.addEventListener('change', () => void refresh());
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [active]);
}
