import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

export interface QrCodeSvgProps {
  value: string;
  size?: number;
  fgColor?: string;
  bgColor?: string;
  accessibilityLabel?: string;
}

/**
 * Pure react-native-svg deterministic 21x21 QR-style matrix renderer
 * (zero native QR dependencies required for Expo Dev Client).
 */
export function QrCodeSvg({
  value,
  size = 200,
  fgColor = '#0F291A',
  bgColor = '#FFFFFF',
  accessibilityLabel = 'Código QR de pago',
}: QrCodeSvgProps) {
  const grid = useMemo(() => buildDeterministicMatrix(value, 21), [value]);
  const cellSize = size / grid.length;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{
        width: size,
        height: size,
        backgroundColor: bgColor,
        padding: 8,
        borderRadius: 12,
      }}
    >
      <Svg width={size - 16} height={size - 16} viewBox={`0 0 ${size} ${size}`}>
        <Rect x={0} y={0} width={size} height={size} fill={bgColor} />
        {grid.map((row, rIdx) =>
          row.map((filled, cIdx) =>
            filled ? (
              <Rect
                key={`${rIdx}-${cIdx}`}
                x={cIdx * cellSize}
                y={rIdx * cellSize}
                width={cellSize + 0.2}
                height={cellSize + 0.2}
                fill={fgColor}
              />
            ) : null,
          ),
        )}
      </Svg>
    </View>
  );
}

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
