import React from 'react';
import { PoppyFlowerSvg } from '../components/BotanicalArt';
import { type EnvMode } from '../theme/tokens';

export interface PoppyIconProps {
  env?: EnvMode;
  size?: number;
}

/**
 * Poppy emblem used in the Flower Guide badge and brand header.
 * Delegates to the exact botanical PoppyFlowerSvg from Amapolas-A37/ui.cjs.
 */
export const PoppyIcon: React.FC<PoppyIconProps> = ({
  env = 'practica',
  size = 44,
}) => {
  return <PoppyFlowerSvg env={env} size={size} />;
};
