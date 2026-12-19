import React from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { type EnvMode, getPalette } from '../theme/tokens';

export interface PoppyFlowerSvgProps {
  env?: EnvMode;
  size?: number;
  width?: number;
  height?: number;
}

/**
 * Exact poppy flower emblem ported verbatim from Amapolas-A37/ui.cjs `flower()`.
 * Purple poppy in práctica mode, red poppy in real mode.
 */
export const PoppyFlowerSvg: React.FC<PoppyFlowerSvgProps> = ({
  env = 'practica',
  size = 48,
  width,
  height,
}) => {
  const { petal, accent } = getPalette(env);
  const w = width ?? size;
  const h = height ?? Math.round((w * 104) / 124);

  return (
    <Svg width={w} height={h} viewBox="-62 -52 124 104" accessible={false}>
      <G rotation={-11}>
        <Path
          d="M0 0 Q-3 -39 10 -41 Q22 -46 33 -37 Q52 -30 50 -7 Q52 16 32 25 Q22 31 8 20Z"
          fill={petal}
        />
        <Path
          d="M-1 -1 Q-26 -43 -36 -26 Q-48 -26 -48 -14 Q-60 -2 -48 4 Q-49 12 -29 13 L-9 12Z"
          fill={petal}
        />
        <Path
          d="M-7 -2 Q-43 9 -39 26 Q-37 35 -24 35 Q-13 46 1 39 Q17 39 13 21 L9 5Z"
          fill={accent}
        />
        <Path
          d="M-4 6 Q17 -21 45 -9 Q38 16 24 16 L4 13Z"
          fill={accent}
        />
        <Path
          d="M-13 0Q-7 -14 7 -10Q18 -7 12 6Q7 15 -8 11Q-16 7 -13 0"
          fill="#180f0b"
        />
      </G>
    </Svg>
  );
};

export interface PoppyPlantSvgProps {
  env?: EnvMode;
  size?: number;
  width?: number;
  height?: number;
}

const SHADE_VEINS: readonly [number, number][] = [
  [-88, -26],
  [-77, -44],
  [-65, -64],
  [-43, -75],
  [-25, -81],
  [-6, -79],
  [9, -86],
  [25, -78],
  [33, -52],
];

const STAMENS = Array.from({ length: 10 }, (_, j) => {
  const a = -2.83 + j * 0.19;
  return {
    xx: -3 + 20 * Math.cos(a),
    yy: -1 + 21 * Math.sin(a),
  };
});

/**
 * Exact full poppy plant botanical illustration ported verbatim from Amapolas-A37/ui.cjs `plant()`.
 */
export const PoppyPlantSvg: React.FC<PoppyPlantSvgProps> = ({
  env = 'practica',
  size = 150,
  width,
  height,
}) => {
  const { petal, accent, shade, leaf, stem } = getPalette(env);
  const w = width ?? size;
  const h = height ?? Math.round((w * 250) / 150);

  return (
    <Svg width={w} height={h} viewBox="-105 -102 150 250" accessible={false}>
      <G>
        <Path
          d="M0 0 Q32 43 5 140"
          fill="none"
          stroke={stem}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <Path
          d="M11 107 Q-4 89 -27 79 Q-44 71 -49 57 Q-54 43 -67 37 Q-33 42 -21 59 Q-12 70 11 107 M11 108 Q-6 96 -29 108 Q-42 116 -59 113 L-87 118 Q-69 88 -46 89 Q-21 88 11 108 M16 79 Q25 64 25 49 Q25 22 34 7 L34 48 Q27 61 16 79"
          fill={leaf}
        />
        <Path
          d="M11 107 Q-19 72 -61 40 M11 107 Q-34 91 -80 114 M16 79L32 26 M-24 71L-29 53 M-13 86L-32 76 M-33 100L-49 109 M-42 102L-60 97"
          fill="none"
          stroke={stem}
          strokeWidth={1.1}
          strokeLinecap="round"
        />
        <Path
          d="M0 5 Q-29 20 -58 7 L-80 -4 Q-99 -11 -89 -27 Q-94 -44 -77 -47 Q-75 -70 -48 -74 Q-26 -93 -6 -80 Q9 -98 26 -86 Q34 -81 34 -68 L34 -32 Q25 -8 0 5"
          fill={petal}
        />
        <Path
          d="M0 5 Q-24 -40 -7 -80 Q13 -96 27 -84 Q34 -78 34 -67 L34 -32 Q26 -12 0 5 M0 5 Q-11 16 -39 11 Q-62 7 -81 -6 Q-45 1 -25 -2 Q-65 -23 -77 -46 Q-55 -26 0 5"
          fill={accent}
        />
        <G opacity={0.25}>
          {SHADE_VEINS.map(([a, b], idx) => (
            <Path
              key={idx}
              d={`M0 4 Q${a * 0.67} ${b * 0.44} ${a} ${b}`}
              fill="none"
              stroke={shade}
              strokeWidth={0.9}
              strokeLinecap="round"
            />
          ))}
        </G>
        <Path
          d="M-22 -7 Q-14 -23 6 -19 Q12 5 -1 6 Q-12 6 -22 -7"
          fill="#20200e"
        />
        {STAMENS.map(({ xx, yy }, idx) => (
          <React.Fragment key={idx}>
            <Path
              d={`M-3 0 L${xx} ${yy}`}
              fill="none"
              stroke="#201708"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
            <Circle cx={xx} cy={yy} r={1.6} fill="#171408" />
          </React.Fragment>
        ))}
      </G>
    </Svg>
  );
};
