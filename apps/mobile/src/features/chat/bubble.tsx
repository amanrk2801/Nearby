import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { radius, spacing, useTheme } from '@/theme';

interface Props {
  body: string;
  mine: boolean;
  /** Shown above the first message of a day. */
  day: string | null;
  time: string | null;
  /** What became of it, below the message. */
  note?: { text: string; problem?: boolean } | undefined;
  /** Advice about what they wrote. */
  warning?: string | undefined;
  onPress?: (() => void) | undefined;
}

export function Bubble({ body, mine, day, time, note, warning, onPress }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      {day && (
        <AppText variant="small" color="textMuted" style={styles.day}>
          {day}
        </AppText>
      )}
      <Pressable
        accessible
        accessibilityRole={onPress ? 'button' : 'text'}
        accessibilityLabel={[mine ? 'You' : 'They', body, time, note?.text]
          .filter(Boolean)
          .join('. ')}
        disabled={!onPress}
        onPress={onPress}
        style={[
          styles.bubble,
          mine
            ? { alignSelf: 'flex-end', backgroundColor: theme.text, borderBottomRightRadius: 4 }
            : {
                alignSelf: 'flex-start',
                backgroundColor: theme.surface,
                borderBottomLeftRadius: 4,
              },
        ]}
      >
        <AppText color={mine ? 'background' : 'text'}>{body}</AppText>
      </Pressable>
      {warning && (
        <AppText variant="small" color="textMuted" style={styles.warning}>
          {warning}
        </AppText>
      )}
      {(time !== null || note) && (
        <AppText
          variant="small"
          color={note?.problem ? 'negative' : 'textMuted'}
          style={{ textAlign: mine ? 'right' : 'left' }}
        >
          {[time, note?.text].filter(Boolean).join(' · ')}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 2, paddingBottom: spacing.sm },
  day: { textAlign: 'center', paddingVertical: spacing.sm },
  warning: { maxWidth: '82%' },
  bubble: {
    maxWidth: '82%',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
});
