import * as SecureStore from 'expo-secure-store';

const KEY = 'nearby.refreshToken';
// Readable only while the phone is unlocked, and never copied to another device by a backup.
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Keychain on iOS, Keystore-encrypted storage on Android. */
export const tokenStore = {
  read: () => SecureStore.getItemAsync(KEY, OPTIONS),
  write: (token: string) => SecureStore.setItemAsync(KEY, token, OPTIONS),
  clear: () => SecureStore.deleteItemAsync(KEY, OPTIONS),
};
