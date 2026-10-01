import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { Animated, PanResponder, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const MINI_WIDTH = 156;
const MINI_HEIGHT = 220;
const EDGE_GAP = 12;

/** Owns only the in-app window's position; media stays mounted as it moves. */
export function InAppCallContainer({
  minimized,
  children,
}: React.PropsWithChildren<{ minimized: boolean }>) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const position = useRef(new Animated.ValueXY()).current;
  const offset = useRef({ x: 0, y: 0 });
  const origin = useRef({ x: 0, y: 0 });
  const top = insets.top + 62;
  const bounds = useMemo(() => ({
    minX: Math.min(0, MINI_WIDTH + EDGE_GAP * 2 - width),
    minY: insets.top + EDGE_GAP - top,
    maxY: Math.max(
      insets.top + EDGE_GAP - top,
      height - insets.bottom - EDGE_GAP - MINI_HEIGHT - top,
    ),
  }), [width, height, insets.top, insets.bottom, top]);
  const moveTo = useCallback((x: number, y: number) => {
    offset.current = {
      x: Math.max(bounds.minX, Math.min(0, x)),
      y: Math.max(bounds.minY, Math.min(bounds.maxY, y)),
    };
    position.setValue(offset.current);
  }, [bounds, position]);

  useEffect(() => {
    // Re-clamp on rotation/resizing, not to the tiny Android system-PiP viewport.
    if (minimized) moveTo(offset.current.x, offset.current.y);
  }, [minimized, moveTo]);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    // Capture movement before the restore Pressable or video can consume it.
    // Ordinary taps still reach the existing restore button.
    onMoveShouldSetPanResponderCapture: (_event, gesture) =>
      minimized && gesture.numberActiveTouches === 1 &&
      (Math.abs(gesture.dx) > 5 || Math.abs(gesture.dy) > 5),
    onPanResponderGrant: () => {
      origin.current = { ...offset.current };
    },
    onPanResponderMove: (_event, gesture) => {
      if (minimized) {
        moveTo(origin.current.x + gesture.dx, origin.current.y + gesture.dy);
      }
    },
    onPanResponderTerminationRequest: () => false,
  }), [minimized, moveTo]);

  return (
    <Animated.View
      pointerEvents="box-none"
      {...responder.panHandlers}
      style={[
        StyleSheet.absoluteFillObject,
        minimized ? {
          top,
          right: EDGE_GAP,
          bottom: undefined,
          left: undefined,
          width: MINI_WIDTH,
          height: MINI_HEIGHT,
          transform: position.getTranslateTransform(),
        } : null,
        { zIndex: 20 },
      ]}
    >
      {children}
    </Animated.View>
  );
}