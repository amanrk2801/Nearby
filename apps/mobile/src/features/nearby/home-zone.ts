import { distanceM, type Position } from '@nearby/geo';
import * as SecureStore from 'expo-secure-store';

const KEY = 'nearby.homeCell';
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
/** Covers the home cell and the eight around it. */
const HIDE_M = 400;

/**
 * Where home is, as a grid cell. It stays on this phone: the API never learns that it exists,
 * because telling it would create the very record this is meant to avoid.
 */
export const homeZone = {
  async read(): Promise<Position | null> {
    const saved = await SecureStore.getItemAsync(KEY, OPTIONS);
    return saved === null ? null : (JSON.parse(saved) as Position);
  },
  write: ({ lat, lng }: Position) =>
    SecureStore.setItemAsync(KEY, JSON.stringify({ lat, lng }), OPTIONS),
  clear: () => SecureStore.deleteItemAsync(KEY, OPTIONS),
};

export const isNearHome = (cell: Position, home: Position | null) =>
  home !== null && distanceM(cell, home) < HIDE_M;
