import { Pressable, StyleSheet, View } from 'react-native';
import { radius, spacing, useTheme } from '@/theme';
import { AppText } from './app-text';

type Value = string | number;
interface Option<T> {
  value: T;
  label: string;
}
interface FieldProps<T extends Value> {
  label: string;
  hint?: string;
  options: readonly Option<T>[];
  error?: string | undefined;
}

/** Pick exactly one. */
export function Choice<T extends Value>({
  value,
  onChange,
  ...field
}: FieldProps<T> & { value: T | undefined; onChange: (value: T) => void }) {
  return (
    <Options {...field} role="radio" isChecked={(option) => option === value} onPress={onChange} />
  );
}

/** Pick any number, up to `max`. */
export function MultiChoice<T extends Value>({
  value,
  onChange,
  max = Infinity,
  ...field
}: FieldProps<T> & { value: readonly T[]; onChange: (value: T[]) => void; max?: number }) {
  return (
    <Options
      {...field}
      role="checkbox"
      isChecked={(option) => value.includes(option)}
      isDisabled={(option) => value.length >= max && !value.includes(option)}
      onPress={(option) => {
        onChange(
          value.includes(option) ? value.filter((item) => item !== option) : [...value, option],
        );
      }}
    />
  );
}

interface OptionsProps<T extends Value> extends FieldProps<T> {
  role: 'radio' | 'checkbox';
  isChecked: (value: T) => boolean;
  isDisabled?: (value: T) => boolean;
  onPress: (value: T) => void;
}

function Options<T extends Value>(props: OptionsProps<T>) {
  const { label, hint, options, error, role, isChecked, isDisabled, onPress } = props;
  const theme = useTheme();
  return (
    <View
      style={styles.field}
      accessibilityRole={role === 'radio' ? 'radiogroup' : undefined}
      accessibilityLabel={label}
    >
      <AppText variant="strong">{label}</AppText>
      {hint !== undefined && (
        <AppText variant="small" color="textMuted">
          {hint}
        </AppText>
      )}
      <View style={styles.row}>
        {options.map((option) => {
          const checked = isChecked(option.value);
          const disabled = isDisabled?.(option.value) ?? false;
          return (
            <Pressable
              key={option.value}
              accessibilityRole={role}
              accessibilityLabel={option.label}
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              onPress={() => {
                onPress(option.value);
              }}
              style={[
                styles.option,
                {
                  backgroundColor: checked ? theme.text : theme.surface,
                  borderColor: checked ? theme.text : theme.border,
                  opacity: disabled ? 0.45 : 1,
                },
              ]}
            >
              <AppText variant="strong" color={checked ? 'background' : 'text'}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  option: {
    minHeight: 48,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
  },
});
