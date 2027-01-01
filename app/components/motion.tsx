import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  useReducedMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
  withSpring,
  cancelAnimation,
  type BaseAnimationBuilder,
  type EntryOrExitLayoutType,
} from "react-native-reanimated";

type Entering = BaseAnimationBuilder | EntryOrExitLayoutType;

/** Soft opacity fade — RareUI-quiet. */
export function softFade(delayMs = 0): Entering {
  return FadeIn.duration(200).delay(Math.min(delayMs, 180));
}

/** Gentle fade + short rise for staggered cards, with a bounded delay. */
export function softFadeUp(delayMs = 0): Entering {
  return FadeInDown.duration(240)
    .delay(Math.min(delayMs, 180))
    .withInitialValues({ opacity: 0, transform: [{ translateY: 6 }] });
}

/** Reanimated system flag + AccessibilityInfo / CSS prefers-reduced-motion. */
export function usePrefersReducedMotion() {
  const fromReanimated = useReducedMotion();
  const [fromA11y, setFromA11y] = useState(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (mounted) setFromA11y(!!v);
    });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => {
      setFromA11y(!!v);
    });
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  if (fromReanimated || fromA11y) return true;
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    } catch {
      return false;
    }
  }
  return false;
}

export function MotionView({
  children,
  entering,
  style,
}: {
  children: React.ReactNode;
  entering?: Entering;
  style?: React.ComponentProps<typeof Animated.View>["style"];
}) {
  const reduce = usePrefersReducedMotion();
  // Reanimated's web SSR adds visibility:hidden for an entering animation.
  // Keep the initial web DOM visible even when reduced motion means the
  // browser will never run that animation; use a CSS media query instead.
  if (Platform.OS === "web") {
    return <Animated.View style={style} {...(entering ? { dataSet: { cafeMotion: "enter" } } : {}) as any}>{children}</Animated.View>;
  }
  if (reduce || !entering) {
    return <Animated.View style={style}>{children}</Animated.View>;
  }
  return (
    <Animated.View entering={entering} style={style}>
      {children}
    </Animated.View>
  );
}

/** An acknowledgement of an actual changed value, not an ongoing indicator.
 * First render stays fully visible, including SSR and reduced-motion devices.
 */
export function MotionPulse({
  value, children, style,
}: {
  value: string | number;
  children: React.ReactNode;
  style?: React.ComponentProps<typeof Animated.View>["style"];
}) {
  const reduce = usePrefersReducedMotion();
  const previous = useRef(value);
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  useEffect(() => {
    const changed = previous.current !== value;
    previous.current = value;
    cancelAnimation(scale);
    scale.value = 1;
    if (changed && !reduce) {
      scale.value = withSequence(
        withTiming(0.96, { duration: 55 }),
        withSpring(1, { damping: 16, stiffness: 240, mass: 0.68 })
      );
    }
    return () => cancelAnimation(scale);
  }, [value, reduce, scale]);
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
