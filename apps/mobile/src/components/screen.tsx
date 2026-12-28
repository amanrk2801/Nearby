import { type ComponentRef, type ReactNode, useRef } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import type { Edge } from 'react-native-safe-area-context';
import { spacing } from '@/theme';
import { KeyboardView } from './keyboard-view';

interface Props {
  children: ReactNode;
  /** Pinned below the content and kept above the keyboard. */
  footer?: ReactNode;
  /** Leave out `top` on a screen with a header, which already clears the status bar. */
  edges?: Edge[];
}

/** Scrolls when text is enlarged or the screen is small, so nothing is cut off. */
export function Screen({ children, footer, edges = ['top', 'bottom', 'left', 'right'] }: Props) {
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
    <KeyboardView edges={edges}>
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
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  footer: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.xs },
});
