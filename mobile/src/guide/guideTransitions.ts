import type { GuideScreenId } from './types';

export interface GuideTransitionContext {
  previousScreenId: GuideScreenId;
  nextScreenId: GuideScreenId;
  hadActiveSignal: boolean;
  inPracticeTour: boolean;
  hasPendingNavPointer: boolean;
}

/**
 * After the user follows a guide signal and the screen changes, the old
 * instruction is finished. Offer an explicit "continue or stop here" choice
 * instead of leaving the previous bubble/pointer hanging in an undefined state.
 */
export function shouldOfferGuideTransition(context: GuideTransitionContext): boolean {
  if (context.previousScreenId === context.nextScreenId) {
    return false;
  }
  if (context.inPracticeTour || context.hasPendingNavPointer) {
    return false;
  }
  return context.hadActiveSignal;
}
