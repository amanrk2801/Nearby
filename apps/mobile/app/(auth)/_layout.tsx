import { Stack } from 'expo-router';
import { useHeaderOptions } from '@/components/header';

// A stack of its own, so that signing out always lands on the welcome screen. Without it the
// router falls back to the first permitted screen by name, which is `code`.
export const unstable_settings = { anchor: 'index' };

export default function AuthLayout() {
  return (
    <Stack screenOptions={useHeaderOptions()}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="phone" />
      <Stack.Screen name="code" />
    </Stack>
  );
}
