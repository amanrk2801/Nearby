import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { spacing, useTheme } from '@/theme';

const COLUMNS = 7;
const ROWS = 6;
/** Lit cells and when each one starts to glow, in milliseconds. */
const LIT = new Map([
  [9, 0],
  [18, 900],
  [27, 1700],
  [31, 500],
  [37, 1300],
]);

/** Decorative map of squares: the app shows people as areas, never as points. */
export function CellField() {
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const size = Math.min((width - spacing.lg * 2) / COLUMNS, (height * 0.4) / ROWS);
  return (
    <View
      style={[styles.field, { width: size * COLUMNS }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: COLUMNS * ROWS }, (_, index) => {
        const delay = LIT.get(index);
        return (
          <View key={index} style={{ width: size, height: size, padding: size * 0.07 }}>
            <View style={[styles.cell, { backgroundColor: theme.cell, borderRadius: size * 0.26 }]}>
              {delay !== undefined && <Glow delay={delay} color={theme.accent} size={size} />}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Glow({ delay, color, size }: { delay: number; color: string; size: number }) {
  const still = useReducedMotion();
  const opacity = useSharedValue(still ? 1 : 0.25);
  useEffect(() => {
    if (still) return;
    opacity.set(withDelay(delay, withRepeat(withTiming(1, { duration: 1800 }), -1, true)));
  }, [delay, opacity, still]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      style={[styles.cell, { backgroundColor: color, borderRadius: size * 0.26 }, style]}
    />
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center' },
  cell: { flex: 1 },
});
