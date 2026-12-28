import { type ComponentRef, type ReactNode, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { spacing, useTheme } from '@/theme';

interface Props {
  children: ReactNode;
  /** Pinned below the content and kept above the keyboard. */
  footer?: ReactNode;
  /** Leave out `top` on a screen with a header, which already clears the status bar. */
  edges?: Edge[];
}

/** Scrolls when text is enlarged or the screen is small, so nothing is cut off. */
export function Screen({ children, footer, edges = ['top', 'bottom', 'left', 'right'] }: Props) {
  const theme = useTheme();
  // KeyboardAvoidingView assumes it starts at the top of the window. Under a header it doesn't,
  // and without this the keyboard would cover the footer by the header's height.
  const root = useRef<ComponentRef<typeof View>>(null);
  const [offset, setOffset] = useState(0);

  const viewport = useRef<ComponentRef<typeof View>>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrolled = useRef(0);
  /** When the keyboard opens, the field being filled in may end up below the visible part. */
  const revealFocusedInput = () => {
    TextInput.State.currentlyFocusedInput()?.measureInWindow((_x, y, _width, height) => {
      viewport.current?.measureInWindow((_vx, top, _vw, visible) => {
        const hidden = y + height + spacing.md - (top + visible);
        if (hidden > 0) scroll.current?.scrollTo({ y: scrolled.current + hidden });
      });
    });
  };
  return (
    <View
      ref={root}
      style={[styles.fill, { backgroundColor: theme.background }]}
      onLayout={() => {
        root.current?.measureInWindow((_x, y) => {
          setOffset(y);
        });
      }}
    >
      <SafeAreaView edges={edges} style={styles.fill}>
        <KeyboardAvoidingView
          style={styles.fill}
          keyboardVerticalOffset={offset}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View ref={viewport} style={styles.fill} onLayout={revealFocusedInput}>
            <ScrollView
              ref={scroll}
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              alwaysBounceVertical={false}
              onScroll={(event) => {
                scrolled.current = event.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={32}
            >
              {children}
            </ScrollView>
          </View>
          {footer !== undefined && <View style={styles.footer}>{footer}</View>}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  footer: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.xs },
});
