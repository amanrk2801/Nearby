import { type ComponentRef, type ReactNode, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

/** A full screen that shrinks to make room for the keyboard. */
export function KeyboardView({ edges, children }: { edges: Edge[]; children: ReactNode }) {
  const theme = useTheme();
  // KeyboardAvoidingView assumes it starts at the top of the window. Under a header it doesn't,
  // and without this the keyboard would cover the bottom by the header's height.
  const root = useRef<ComponentRef<typeof View>>(null);
  const [offset, setOffset] = useState(0);
  return (
    <View
      ref={root}
      style={[styles.fill, { backgroundColor: theme.background }]}
      onLayout={() => {
        // Not measureInWindow, which leaves out the status bar on Android.
        root.current?.measure((_x, _y, _width, _height, _pageX, pageY) => {
          setOffset(pageY);
        });
      }}
    >
      <SafeAreaView edges={edges} style={styles.fill}>
        <KeyboardAvoidingView
          style={styles.fill}
          keyboardVerticalOffset={offset}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          {children}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
