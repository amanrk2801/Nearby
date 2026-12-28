import { StyleSheet, TextInput, type TextInputProps, View } from 'react-native';
import { fonts, radius, spacing, useTheme } from '@/theme';
import { AppText } from './app-text';

interface Props extends TextInputProps {
  label: string;
  hint?: string;
  error?: string | undefined;
}

export function TextField({ label, hint, error, multiline, style, ...input }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <AppText variant="strong">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        multiline={multiline}
        placeholderTextColor={theme.textMuted}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: theme.text,
            backgroundColor: theme.surface,
            borderColor: error ? theme.negative : theme.border,
          },
          style,
        ]}
        {...input}
      />
      {error ? (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="small" color="textMuted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  input: {
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 54,
    fontFamily: fonts.body,
    fontSize: 17,
  },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
});
