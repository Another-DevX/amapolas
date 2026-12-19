import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { type EnvMode } from '../theme/tokens';
import { PoppyFlowerSvg } from './BotanicalArt';

export interface QrCodeSvgProps {
  value: string;
  env?: EnvMode;
  size?: number;
  fgColor?: string;
  bgColor?: string;
  accessibilityLabel?: string;
}

/**
 * Pure react-native-svg deterministic 29x29 QR matrix renderer with centered
 * PoppyFlowerSvg emblem matching Amapolas-A37/ui.cjs `qr()`.
 */
export function QrCodeSvg({
  value,
  env = 'practica',
  size = 240,
  fgColor = '#151910',
  bgColor = '#FFFFFF',
  accessibilityLabel = 'Código QR de pago',
}: QrCodeSvgProps) {
  const grid = useMemo(() => buildDeterministicMatrix(value, 29), [value]);
  const padding = 16;
  const innerSize = size - padding * 2;
  const cellSize = innerSize / grid.length;
  const flowerSize = Math.round(size * 0.17);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.card,
        {
          width: size,
          height: size,
          backgroundColor: bgColor,
          padding,
        },
      ]}
    >
      <Svg
        width={innerSize}
        height={innerSize}
        viewBox={`0 0 ${innerSize} ${innerSize}`}
      >
        <Rect x={0} y={0} width={innerSize} height={innerSize} fill={bgColor} />
        {grid.map((row, rIdx) =>
          row.map((filled, cIdx) =>
            filled ? (
              <Rect
                key={`${rIdx}-${cIdx}`}
                x={cIdx * cellSize}
                y={rIdx * cellSize}
                width={cellSize + 0.25}
                height={cellSize + 0.25}
                fill={fgColor}
              />
            ) : null,
          ),
        )}
      </Svg>

      <View
        style={[
          styles.centerBadge,
          {
            width: flowerSize + 10,
            height: flowerSize + 10,
            borderRadius: (flowerSize + 10) / 2,
            backgroundColor: bgColor,
          },
        ]}
        pointerEvents="none"
      >
        <PoppyFlowerSvg env={env} size={flowerSize} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  centerBadge: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

function buildDeterministicMatrix(input: string, dim: number): boolean[][] {
  const matrix: boolean[][] = Array.from({ length: dim }, () =>
    Array.from({ length: dim }, () => false),
  );

  const drawFinder = (top: number, left: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        const row = matrix[top + r];
        if (row) row[left + c] = isBorder || isCenter;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, dim - 7);
  drawFinder(dim - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < dim; r++) {
    for (let c = 0; c < dim; c++) {
      const inFinder =
        (r < 8 && c < 8) ||
        (r < 8 && c >= dim - 8) ||
        (r >= dim - 8 && c < 8);
      if (inFinder) continue;

      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      const row = matrix[r];
      if (row) row[c] = (hash & 1) === 1;
    }
  }

  return matrix;
}
