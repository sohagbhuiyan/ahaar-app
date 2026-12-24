/**
 * Small, quick motion shared by the shop and the plan builder.
 *
 * Everything here is decoration: it runs on the UI thread, never delays a tap
 * and never shows a value that is not the real one. Reanimated's own default
 * (`ReduceMotion.System`) turns all of it off when the phone asks for less
 * motion, so the end state simply appears.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { I18nManager, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { cn } from '@/lib/utils';

const QUICK_MS = 220;
const STAGGER_MS = 30;
/** Later cards come in together: nobody should wait for the tenth. */
const STAGGER_MAX = 4;

/** A bar that grows and shrinks to `value` (0 to 1). */
export function ProgressBar({
  value,
  className,
  testID,
}: {
  value: number;
  className?: string;
  testID?: string;
}) {
  const target = Math.min(1, Math.max(0, value));
  const progress = useSharedValue(target);

  useEffect(() => {
    progress.set(withTiming(target, { duration: QUICK_MS }));
  }, [progress, target]);

  const style = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));

  return (
    <View
      testID={testID}
      className={cn('h-1.5 overflow-hidden rounded-full bg-surface-muted', className)}
    >
      <Animated.View className="h-full rounded-full bg-brand-500" style={style} />
    </View>
  );
}

/**
 * Slides the next step in from the side it lies on: forward from the end,
 * back from the start (mirrored in Arabic).
 */
export function StepTransition({
  index,
  className,
  children,
}: {
  index: number;
  className?: string;
  children: ReactNode;
}) {
  const [last, setLast] = useState({ index, forward: true });
  if (last.index !== index) setLast({ index, forward: index > last.index });

  const fromRight = last.forward !== I18nManager.isRTL;
  return (
    <Animated.View
      key={index}
      className={className}
      entering={(fromRight ? FadeInRight : FadeInLeft).duration(QUICK_MS)}
    >
      {children}
    </Animated.View>
  );
}

/** One card of a list; each comes in a moment after the one before it. */
export function StaggerItem({
  index,
  className,
  children,
}: {
  index: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Animated.View
      className={className}
      entering={FadeInDown.duration(QUICK_MS).delay(Math.min(index, STAGGER_MAX) * STAGGER_MS)}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Lets a changed amount drop into place. The new amount replaces the old one at
 * once: counting up would show prices that do not exist.
 */
export function AnimatedAmount({ amount, children }: { amount: string; children: ReactNode }) {
  return (
    <Animated.View key={amount} entering={FadeInDown.duration(QUICK_MS)}>
      {children}
    </Animated.View>
  );
}

const BURST_MS = 350;
const DOTS = Array.from({ length: 10 }, (_, i) => ({
  angle: (i / 10) * 2 * Math.PI,
  distance: i % 2 === 0 ? 46 : 32,
  color: ['bg-brand-500', 'bg-success', 'bg-warning'][i % 3],
}));

/**
 * A small burst of dots behind its content, once, at the moment `active` turns
 * true. `onMount` also plays it when it starts out true.
 */
export function Celebration({
  active,
  onMount = false,
  className,
  children,
}: {
  active: boolean;
  onMount?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const [was, setWas] = useState(active);
  const [burst, setBurst] = useState(active && onMount ? 1 : 0);
  if (was !== active) {
    setWas(active);
    if (active) setBurst(burst + 1);
  }

  return (
    <View className={className}>
      {burst > 0 && active && !reduceMotion ? (
        <View
          key={burst}
          testID="celebration"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute inset-0 items-center justify-center"
        >
          {DOTS.map((dot, i) => (
            <Dot key={i} {...dot} />
          ))}
        </View>
      ) : null}
      {children}
    </View>
  );
}

function Dot({ angle, distance, color }: (typeof DOTS)[number]) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withTiming(1, { duration: BURST_MS }));
  }, [progress]);

  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: 1 - p,
      transform: [
        { translateX: Math.cos(angle) * distance * 1.6 * p },
        { translateY: Math.sin(angle) * distance * p },
      ],
    };
  });

  return <Animated.View className={cn('absolute h-2 w-2 rounded-full', color)} style={style} />;
}
