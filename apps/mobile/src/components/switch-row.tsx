import { StyleSheet, Switch, View } from 'react-native';
import { spacing, useTheme } from '@/theme';
import { AppText } from './app-text';

interface Props {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

export function SwitchRow({ label, hint, value, onChange }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={styles.fill}>
        <AppText>{label}</AppText>
        {hint && (
          <AppText variant="small" color="textMuted">
            {hint}
          </AppText>
        )}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={hint}
        onValueChange={onChange}
        thumbColor={theme.surface}
        trackColor={{ true: theme.positive, false: theme.textMuted }}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  fill: { flex: 1 },
});
