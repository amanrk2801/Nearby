import type { Card, SwipeDirection } from '@nearby/contracts';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { AppText } from '@/components/app-text';
import { radius, spacing, useTheme } from '@/theme';
import { PersonCard } from './person-card';

/** Drag right to like and left to pass. The buttons below the card do the same. */
export function SwipeCard({
  card,
  onAnswer,
}: {
  card: Card;
  onAnswer: (direction: SwipeDirection) => void;
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  const x = useSharedValue(0);
  const far = width * 0.3;

  const pan = usePanGesture({
    // Up and down scrolls the text on the card.
    activeOffsetX: [-15, 15],
    failOffsetY: [-15, 15],
    onUpdate: (event) => {
      'worklet';
      x.set(event.translationX);
    },
    onDeactivate: (event) => {
      'worklet';
      const flicked = Math.abs(event.velocityX) > 900 && event.velocityX * event.translationX > 0;
      if (Math.abs(event.translationX) < far && !flicked) {
        x.set(withSpring(0, { damping: 20 }));
        return;
      }
      const direction = event.translationX > 0 ? 'like' : 'pass';
      const out = event.translationX > 0 ? width * 1.3 : -width * 1.3;
      x.set(
        withTiming(out, { duration: still ? 0 : 180 }, () => {
          scheduleOnRN(onAnswer, direction);
        }),
      );
    },
  });

  const moving = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { rotate: still ? '0deg' : `${interpolate(x.get(), [-width, width], [-12, 12])}deg` },
    ],
  }));
  const like = useAnimatedStyle(() => ({ opacity: interpolate(x.get(), [0, far], [0, 1]) }));
  const pass = useAnimatedStyle(() => ({ opacity: interpolate(x.get(), [-far, 0], [1, 0]) }));
  const label = [styles.label, { backgroundColor: theme.surface, borderColor: theme.text }];

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.fill, moving]}>
        <PersonCard card={card} />
        <Animated.View pointerEvents="none" style={[label, styles.left, like]}>
          <AppText variant="strong">Like</AppText>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[label, styles.right, pass]}>
          <AppText variant="strong">Pass</AppText>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  label: {
    position: 'absolute',
    top: spacing.xl,
    borderWidth: 2,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  left: { left: spacing.lg },
  right: { right: spacing.lg },
});
