import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Screen } from '@/components/screen';
import { spacing } from '@/theme';

/** Instead of a tab that needs an approved profile. */
export function InReviewTab({ title }: { title: string }) {
  return (
    <Screen edges={['top', 'left', 'right']}>
      <AppText variant="title">{title}</AppText>
      <View style={styles.middle}>
        <AppText variant="strong">We’re checking your profile</AppText>
        <AppText color="textMuted">
          Our team looks at every profile before others can see it. You can use {title} once a photo
          is approved.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', gap: spacing.xs },
});
