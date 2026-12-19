import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useSession } from '../auth/SessionContext';
import { LucideIcon } from '../components/LucideIcon';
import { getPalette } from '../theme/tokens';
import { hapticLight } from '../utils/haptics';
import { useFlowerGuide } from './FlowerGuideContext';
import type { PracticeCheckpoint } from './practiceTours';

export interface CheckpointHelpButtonProps {
  checkpoint: PracticeCheckpoint;
  accessibilityLabel?: string;
}

/**
 * Crisp `?` checkpoint button that activates Guided Practice Mode (purple palette)
 * and launches the animated, voice-narrated step-by-step tour for the current screen.
 */
export function CheckpointHelpButton({
  checkpoint,
  accessibilityLabel = 'Iniciar práctica guiada',
}: CheckpointHelpButtonProps) {
  const { env, switchEnv } = useSession();
  const { startPracticeTour } = useFlowerGuide();
  const palette = getPalette(env);

  const handlePress = () => {
    hapticLight();
    void switchEnv('practica');
    startPracticeTour(checkpoint);
  };

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: palette.light,
          borderColor: palette.line,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <LucideIcon name="CircleHelp" size={22} color={palette.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
