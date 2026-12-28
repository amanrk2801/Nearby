import type { ConsentNotice } from '@nearby/contracts';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { radius, spacing, useTheme } from '@/theme';

export function Notice({ notice }: { notice: ConsentNotice }) {
  const theme = useTheme();
  return (
    <>
      <AppText color="textMuted">{notice.intro}</AppText>
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {notice.items.map((item) => (
          <View key={item.data}>
            <AppText variant="strong">{item.data}</AppText>
            <AppText color="textMuted">{item.reason}</AppText>
          </View>
        ))}
      </View>
      <AppText color="textMuted">{notice.withdrawal}</AppText>
      <AppText variant="small" color="textMuted">
        Notice version {notice.version}
      </AppText>
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.md },
});
