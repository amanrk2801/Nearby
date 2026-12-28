import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet } from 'react-native';
import { spacing, useTheme } from '@/theme';
import { AppText } from './app-text';

/** Opens another screen. */
export function Row({
  label,
  value,
  onPress,
}: {
  label: string;
  value?: string | undefined;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <AppText variant="strong" style={styles.label}>
        {label}
      </AppText>
      {value && (
        <AppText variant="small" color="textMuted">
          {value}
        </AppText>
      )}
      <Ionicons name="chevron-forward" size={20} color={theme.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: { flex: 1 },
  pressed: { opacity: 0.6 },
});
