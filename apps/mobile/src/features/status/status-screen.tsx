import { useQuery } from '@tanstack/react-query';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { spacing, useTheme } from '@/theme';
import { fetchReadiness } from './fetch-readiness';

/** Development screen proving the app, contracts and API work together. Shown in development only. */
export function StatusScreen() {
  const theme = useTheme();
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['readiness'],
    queryFn: ({ signal }) => fetchReadiness(signal),
    retry: false,
  });

  let message = 'Checking the API…';
  if (isError && !isFetching) message = 'Cannot reach the API';
  else if (data && !isFetching)
    message = data.status === 'ok' ? 'API is ready' : 'API is unavailable';
  const color = isFetching
    ? theme.textMuted
    : data?.status === 'ok'
      ? theme.positive
      : theme.negative;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          Nearby
        </Text>
        <Text accessibilityLiveRegion="polite" style={[styles.body, { color }]}>
          {message}
        </Text>
        {data &&
          !isError &&
          Object.entries(data.checks).map(([name, status]) => (
            <Text key={name} style={[styles.body, { color: theme.textMuted }]}>
              {name}: {status}
            </Text>
          ))}
        <Pressable accessibilityRole="button" onPress={() => void refetch()} style={styles.button}>
          <Text style={[styles.body, { color: theme.text }]}>Check again</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1, justifyContent: 'center', gap: spacing.sm, padding: spacing.lg },
  title: { fontSize: 32, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 24 },
  button: { minHeight: 48, justifyContent: 'center', marginTop: spacing.md },
});
