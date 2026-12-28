import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Screen } from '@/components/screen';
import { spacing } from '@/theme';

/** A tab whose feature is not built yet. Says so instead of showing sample people. */
export function EmptyTab({ title, heading, text }: Record<'title' | 'heading' | 'text', string>) {
  return (
    <Screen edges={['top', 'left', 'right']}>
      <AppText variant="title">{title}</AppText>
      <View style={styles.middle}>
        <AppText variant="strong">{heading}</AppText>
        <AppText color="textMuted">{text}</AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', gap: spacing.xs },
});
