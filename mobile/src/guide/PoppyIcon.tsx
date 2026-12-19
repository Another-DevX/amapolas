import React from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';

export interface PoppyIconProps {
  size?: number;
  petalColor?: string;
  centerColor?: string;
}

export const PoppyIcon: React.FC<PoppyIconProps> = ({
  size = 34,
  petalColor = '#DC2626',
  centerColor = '#1C1917',
}) => {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
      <G>
        {/* Top petal */}
        <Path
          d="M32 6C22 6 16 14 18 24C20 30 26 32 32 32C38 32 44 30 46 24C48 14 42 6 32 6Z"
          fill={petalColor}
        />
        {/* Bottom petal */}
        <Path
          d="M32 58C22 58 16 50 18 40C20 34 26 32 32 32C38 32 44 34 46 40C48 50 42 58 32 58Z"
          fill={petalColor}
        />
        {/* Left petal */}
        <Path
          d="M6 32C6 22 14 16 24 18C30 20 32 26 32 32C32 38 30 44 24 46C14 48 6 42 6 32Z"
          fill={petalColor}
          opacity={0.92}
        />
        {/* Right petal */}
        <Path
          d="M58 32C58 22 50 16 40 18C34 20 32 26 32 32C32 38 34 44 40 46C50 48 58 42 58 32Z"
          fill={petalColor}
          opacity={0.92}
        />
        {/* Dark poppy center */}
        <Circle cx={32} cy={32} r={9} fill={centerColor} />
        {/* Golden stamen dots */}
        <Circle cx={29} cy={29} r={1.6} fill="#FBBF24" />
        <Circle cx={35} cy={29} r={1.6} fill="#FBBF24" />
        <Circle cx={29} cy={35} r={1.6} fill="#FBBF24" />
        <Circle cx={35} cy={35} r={1.6} fill="#FBBF24" />
        <Circle cx={32} cy={32} r={1.8} fill="#FDE68A" />
      </G>
    </Svg>
  );
};
