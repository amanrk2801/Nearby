import { Baloo2_700Bold } from '@expo-google-fonts/baloo-2/700Bold';
import { Mukta_400Regular } from '@expo-google-fonts/mukta/400Regular';
import { Mukta_600SemiBold } from '@expo-google-fonts/mukta/600SemiBold';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useHeaderOptions } from '@/components/header';
import { ApiError, restoreSession } from '@/services/api';
import { useSession } from '@/store/session';

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Retrying helps only when nothing answered; the API means what it says.
      retry: (count, error) => count < 1 && error instanceof ApiError && error.code === 'NETWORK',
    },
  },
});

// One person's data must not stay in memory for the next person who signs in.
useSession.subscribe(({ status }) => {
  if (status === 'signed-out') queryClient.clear();
});

export default function RootLayout() {
  const header = useHeaderOptions();
  const status = useSession((state) => state.status);
  const [fontsLoaded, fontError] = useFonts({
    Baloo2_700Bold,
    Mukta_400Regular,
    Mukta_600SemiBold,
  });
  const ready = status !== 'starting' && (fontsLoaded || fontError !== null);

  useEffect(() => {
    void restoreSession();
  }, []);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;

  return (
    <GestureHandlerRootView>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ ...header, headerShown: false }}>
          <Stack.Protected guard={status === 'signed-out'}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'signed-in'}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="privacy" options={{ headerShown: true }} />
            <Stack.Screen name="edit-profile" options={{ headerShown: true }} />
            <Stack.Screen name="edit-interests" options={{ headerShown: true }} />
            <Stack.Screen name="edit-preferences" options={{ headerShown: true }} />
            <Stack.Screen name="delete-account" options={{ headerShown: true }} />
            <Stack.Screen name="match/[id]" options={{ headerShown: true }} />
            <Stack.Screen name="chat/[id]" options={{ headerShown: true }} />
            <Stack.Screen name="settings" options={{ headerShown: true }} />
            <Stack.Screen name="verification" options={{ headerShown: true }} />
            <Stack.Screen name="near-home" options={{ headerShown: true }} />
            <Stack.Screen name="export-data" options={{ headerShown: true }} />
            <Stack.Screen name="notifications" options={{ headerShown: true }} />
            <Stack.Screen name="report" options={{ headerShown: true }} />
            <Stack.Screen name="blocked" options={{ headerShown: true }} />
          </Stack.Protected>
          <Stack.Protected guard={__DEV__}>
            <Stack.Screen name="status" options={{ headerShown: true }} />
          </Stack.Protected>
        </Stack>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
