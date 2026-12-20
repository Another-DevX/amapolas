import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useSession } from '../auth/SessionContext';
import { LucideIcon } from '../components/LucideIcon';
import { getPalette, LAYOUT } from '../theme/tokens';
import { hapticLight } from '../utils/haptics';
import { useFlowerGuide } from './FlowerGuideContext';
import type { PracticeCheckpoint } from './practiceTours';

export interface CheckpointHelpButtonProps {
  checkpoint: PracticeCheckpoint;
  accessibilityLabel?: string;
}

/**
 * Quiet `?` help button that opens the contextual Ask / Guide menu
 * WITHOUT switching into Practice Mode directly. Inside the menu,
 * the user can ask by voice/text in Real mode or explicitly tap "Entrar a modo práctica".
 */
export function CheckpointHelpButton({
  accessibilityLabel = 'Abrir ayuda y preguntas',
}: CheckpointHelpButtonProps) {
  const { env } = useSession();
  const { openGuide } = useFlowerGuide();
  const palette = getPalette(env);

  const handlePress = () => {
    hapticLight();
    openGuide();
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
      <LucideIcon name="CircleHelp" size={24} color={palette.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: LAYOUT.minTouchTarget,
    height: LAYOUT.minTouchTarget,
    borderRadius: LAYOUT.minTouchTarget / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
