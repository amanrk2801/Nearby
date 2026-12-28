import Ionicons from '@expo/vector-icons/Ionicons';
import { MESSAGE_MAX } from '@nearby/contracts';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { fonts, radius, spacing, useTheme } from '@/theme';

interface Props {
  onSend: (body: string) => void;
  onTyping: () => void;
}

export function Composer({ onSend, onTyping }: Props) {
  const theme = useTheme();
  const [text, setText] = useState('');
  const body = text.trim();
  return (
    <View style={[styles.row, { borderTopColor: theme.border }]}>
      <TextInput
        accessibilityLabel="Message"
        placeholder="Message"
        placeholderTextColor={theme.textMuted}
        multiline
        maxLength={MESSAGE_MAX}
        value={text}
        onChangeText={(value) => {
          setText(value);
          if (value !== '') onTyping();
        }}
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send"
        accessibilityState={{ disabled: body === '' }}
        disabled={body === ''}
        onPress={() => {
          onSend(body);
          setText('');
        }}
        style={({ pressed }) => [
          styles.send,
          { backgroundColor: theme.accent, opacity: body === '' ? 0.45 : pressed ? 0.8 : 1 },
        ]}
      >
        <Ionicons name="arrow-up" size={24} color={theme.onAccent} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 140,
    borderWidth: 1.5,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontFamily: fonts.body,
    fontSize: 17,
  },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
