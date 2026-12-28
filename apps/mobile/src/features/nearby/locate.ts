import { type NearbyMove } from '@nearby/contracts';
import { snapToCell } from '@nearby/geo';
import * as Location from 'expo-location';
import { homeZone, isNearHome } from './home-zone';

export type LocationProblem = 'denied' | 'blocked' | 'approximate' | 'off' | 'unavailable' | 'home';
const MESSAGE: Record<LocationProblem, string> = {
  denied: 'Nearby needs to know roughly where you are to show who’s around',
  blocked: 'Allow location for Nearby in your phone’s settings',
  approximate: 'Turn on precise location for Nearby in your phone’s settings',
  off: 'Turn on location on your phone',
  unavailable: 'Your phone can’t find where you are. Try again in the open',
  home: 'You’re close to home, so Nearby stays off. You can change this under Privacy in your profile',
};
export class LocationError extends Error {
  constructor(readonly problem: LocationProblem) {
    super(MESSAGE[problem]);
  }
}

const TIMEOUT_MS = 15_000;
/** A worse fix could easily be in the wrong cell. */
const MAX_ERROR_M = 300;

/** The cell to tell the API. Refuses close to home, so that the API never learns that cell. */
export async function locateCell(options: { ask: boolean }): Promise<NearbyMove> {
  // Read first: if it can't be read, nothing may be sent.
  const home = await homeZone.read();
  const move = await findCell(options);
  if (isNearHome(move.cell, home)) throw new LocationError('home');
  return move;
}

/**
 * Which grid cell the phone is in. The exact position exists only inside this function: it is
 * never sent, stored or logged.
 */
export async function findCell({ ask }: { ask: boolean }): Promise<NearbyMove> {
  await requirePermission(ask);
  if (!(await Location.hasServicesEnabledAsync())) throw new LocationError('off');

  const position =
    (await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 100 })) ??
    (await currentPosition());
  if ((position.coords.accuracy ?? 0) > MAX_ERROR_M) throw new LocationError('unavailable');
  return {
    cell: snapToCell({ lat: position.coords.latitude, lng: position.coords.longitude }),
    mocked: position.mocked ?? false,
  };
}

async function requirePermission(ask: boolean): Promise<void> {
  let permission = await Location.getForegroundPermissionsAsync();
  if (!permission.granted && ask && permission.canAskAgain) {
    permission = await Location.requestForegroundPermissionsAsync();
  }
  if (!permission.granted) throw new LocationError(permission.canAskAgain ? 'denied' : 'blocked');
  // An approximate position can be kilometres off, so the cell would be meaningless.
  if (permission.android?.accuracy === 'coarse' || permission.ios?.accuracy === 'reduced') {
    throw new LocationError('approximate');
  }
}

async function currentPosition(): Promise<Location.LocationObject> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
        // Android would ask people to share more with Google, and fail for those who decline.
        mayShowUserSettingsDialog: false,
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new LocationError('unavailable'));
        }, TIMEOUT_MS);
      }),
    ]);
  } catch {
    throw new LocationError('unavailable');
  } finally {
    clearTimeout(timer);
  }
}
