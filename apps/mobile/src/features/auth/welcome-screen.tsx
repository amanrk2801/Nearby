import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { CellField } from '@/components/cell-field';
import { Screen } from '@/components/screen';
import { spacing } from '@/theme';

export function WelcomeScreen() {
  const router = useRouter();
  return (
    <Screen
      footer={
        <>
          <Button
            label="Continue with mobile number"
            onPress={() => {
              router.push('/phone');
            }}
          />
          {__DEV__ && (
            <Button
              kind="quiet"
              label="Connection check (development)"
              onPress={() => {
                router.push('/status');
              }}
            />
          )}
        </>
      }
    >
      <CellField />
      <View style={styles.copy}>
        <AppText variant="hero">Meet people who are here, now</AppText>
        <AppText color="textMuted">
          For a date, a friendship or just a chat. You’re visible only when you switch it on, and
          only as a rough area.
        </AppText>
        <AppText variant="small" color="textMuted">
          You must be 18 or older.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  copy: { flexGrow: 1, justifyContent: 'flex-end', gap: spacing.sm, paddingBottom: spacing.sm },
});
