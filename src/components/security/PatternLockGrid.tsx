import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line } from 'react-native-svg';
import { useAppTheme } from '@/theme/ThemeProvider';

interface PatternLockGridProps {
  size?: number;
  error?: boolean;
  disabled?: boolean;
  onComplete: (pattern: number[]) => void;
}

interface Point {
  x: number;
  y: number;
}

const HIT_RADIUS = 30;

function getMidpointNode(from: number, to: number): number | null {
  const fromRow = Math.floor(from / 3);
  const fromCol = from % 3;
  const toRow = Math.floor(to / 3);
  const toCol = to % 3;

  if ((fromRow + toRow) % 2 === 0 && (fromCol + toCol) % 2 === 0) {
    const midRow = (fromRow + toRow) / 2;
    const midCol = (fromCol + toCol) / 2;
    const midIndex = midRow * 3 + midCol;
    if (midIndex !== from && midIndex !== to) {
      return midIndex;
    }
  }
  return null;
}

export function PatternLockGrid({
  size = 264,
  error = false,
  disabled = false,
  onComplete,
}: PatternLockGridProps) {
  const { colors } = useAppTheme();
  const [selectedNodes, setSelectedNodes] = useState<number[]>([]);
  const [pointer, setPointer] = useState<Point | null>(null);
  const activeNodesRef = useRef<number[]>([]);
  const shakeX = useSharedValue(0);

  useEffect(() => {
    if (error) {
      shakeX.value = withSequence(
        withTiming(-10, { duration: 45 }),
        withTiming(10, { duration: 45 }),
        withTiming(-8, { duration: 45 }),
        withTiming(8, { duration: 45 }),
        withTiming(0, { duration: 45 })
      );
    }
  }, [error, shakeX]);

  const gridStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const nodeCenters = useMemo<Point[]>(() => {
    const padding = size * 0.16;
    const step = (size - padding * 2) / 2;
    const points: Point[] = [];
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        points.push({
          x: padding + col * step,
          y: padding + row * step,
        });
      }
    }
    return points;
  }, [size]);

  const trySelectNodeAt = useCallback(
    (x: number, y: number) => {
      if (disabled) return;
      setPointer({ x, y });

      for (let i = 0; i < nodeCenters.length; i += 1) {
        const center = nodeCenters[i];
        const dx = x - center.x;
        const dy = y - center.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance <= HIT_RADIUS && !activeNodesRef.current.includes(i)) {
          const next = [...activeNodesRef.current];
          const last = next[next.length - 1];
          if (last !== undefined) {
            const mid = getMidpointNode(last, i);
            if (mid !== null && !next.includes(mid)) {
              next.push(mid);
            }
          }
          next.push(i);
          activeNodesRef.current = next;
          setSelectedNodes(next);
          break;
        }
      }
    },
    [disabled, nodeCenters]
  );

  const handleBegin = useCallback(
    (x: number, y: number) => {
      if (disabled) return;
      activeNodesRef.current = [];
      setSelectedNodes([]);
      trySelectNodeAt(x, y);
    },
    [disabled, trySelectNodeAt]
  );

  const handleFinalize = useCallback(() => {
    const completed = [...activeNodesRef.current];
    setPointer(null);
    if (completed.length > 0) {
      onComplete(completed);
    }
    setTimeout(() => {
      activeNodesRef.current = [];
      setSelectedNodes([]);
    }, 220);
  }, [onComplete]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .runOnJS(true)
        .enabled(!disabled)
        .onBegin((event) => {
          handleBegin(event.x, event.y);
        })
        .onUpdate((event) => {
          trySelectNodeAt(event.x, event.y);
        })
        .onFinalize(() => {
          handleFinalize();
        }),
    [disabled, handleBegin, trySelectNodeAt, handleFinalize]
  );

  const strokeColor = error ? colors.expense : colors.primaryLight;
  const activeColor = error ? colors.expense : colors.primary;
  const lastNode =
    selectedNodes.length > 0 ? nodeCenters[selectedNodes[selectedNodes.length - 1]] : null;

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        style={[{ width: size, height: size }, gridStyle]}
        className="items-center justify-center rounded-3xl bg-card-light/60 dark:bg-card-dark/60"
      >
        <Svg width={size} height={size}>
          {/* Linhas entre os nós selecionados */}
          {selectedNodes.map((nodeIndex, idx) => {
            if (idx === 0) return null;
            const prev = nodeCenters[selectedNodes[idx - 1]];
            const curr = nodeCenters[nodeIndex];
            return (
              <Line
                key={`seg-${idx}`}
                x1={prev.x}
                y1={prev.y}
                x2={curr.x}
                y2={curr.y}
                stroke={strokeColor}
                strokeWidth={5}
                strokeLinecap="round"
              />
            );
          })}

          {/* Linha dinâmica até o dedo do usuário */}
          {lastNode && pointer ? (
            <Line
              x1={lastNode.x}
              y1={lastNode.y}
              x2={pointer.x}
              y2={pointer.y}
              stroke={strokeColor}
              strokeOpacity={0.6}
              strokeWidth={4}
              strokeLinecap="round"
            />
          ) : null}

          {/* Os 9 pontos da grade 3x3 */}
          {nodeCenters.map((center, index) => {
            const isSelected = selectedNodes.includes(index);
            return (
              <React.Fragment key={`node-${index}`}>
                <Circle
                  cx={center.x}
                  cy={center.y}
                  r={isSelected ? 22 : 16}
                  fill={isSelected ? activeColor : colors.background}
                  fillOpacity={isSelected ? 0.16 : 0.9}
                  stroke={isSelected ? activeColor : colors.border}
                  strokeWidth={2}
                />
                <Circle
                  cx={center.x}
                  cy={center.y}
                  r={isSelected ? 8 : 6}
                  fill={isSelected ? activeColor : colors.textMuted}
                />
              </React.Fragment>
            );
          })}
        </Svg>
      </Animated.View>
    </GestureDetector>
  );
}
