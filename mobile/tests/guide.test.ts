import { describe, expect, it } from 'vitest';
import { normalizeGuidePayload } from '../src/guide/guideApi';
import { guideReducer, initialGuideState } from '../src/guide/guideReducer';
import {
  getDefaultGuidePhrases,
  getLocalQuickOptions,
  getOfflineFallbackAnswer,
  LOCAL_QUICK_OPTIONS,
} from '../src/guide/localScripts';
import { getPracticeTourPhrases, GUIDED_PRACTICE_PATH } from '../src/guide/practiceTours';
import { isForbiddenGuideTarget } from '../src/guide/safety';
import { createShakeDetector } from '../src/guide/shakeDetector';
import { shouldOfferGuideTransition } from '../src/guide/guideTransitions';
import type { GuideScreenId } from '../src/guide/types';

describe('isForbiddenGuideTarget', () => {
  it('blocks all forbidden patterns case-insensitively', () => {
    const forbiddenIds = [
      'confirm_send',
      'CONFIRM_BUTTON',
      'sign_tx',
      'switch_env',
      'login_google',
      'operator_pay',
      'credentials_input',
      'cred_box',
      'send_button',
      'submit_form',
      'logout_btn',
      'env_toggle',
      '',
      '   ',
    ];

    for (const id of forbiddenIds) {
      expect(isForbiddenGuideTarget(id), `Expected "${id}" to be forbidden`).toBe(true);
    }
  });

  it('allows safe UI targets and form fields', () => {
    const safeIds = [
      'charge_amount_input',
      'charge_reference_input',
      'pocket_name_input',
      'pocket_amount_input',
      'home_available_balance',
      'history_list',
      'cash_amount_input',
    ];

    for (const id of safeIds) {
      expect(isForbiddenGuideTarget(id), `Expected "${id}" to be allowed`).toBe(false);
    }
  });
});

describe('guideReducer', () => {
  it('ignores stale/late responses with mismatched requestId', () => {
    let state = guideReducer(initialGuideState, {
      type: 'REGISTER_SCREEN',
      screenId: 'charge',
      allowedTargets: ['charge_amount_input'],
      allowedFields: ['charge_amount'],
    });

    state = guideReducer(state, { type: 'START_REQUEST', requestId: 1 });
    state = guideReducer(state, { type: 'START_REQUEST', requestId: 2 });

    // Late response for request 1 arrives after request 2 started
    const afterLate = guideReducer(state, {
      type: 'RECEIVE_RESPONSE',
      requestId: 1,
      responseText: 'Respuesta tardía que debe ignorarse',
      pointerTargetId: 'charge_amount_input',
      source: 'ollama',
    });

    expect(afterLate).toBe(state);
    expect(afterLate.responseText).toBeNull();
    expect(afterLate.status).toBe('thinking');

    // Current response for request 2 is accepted
    const afterCurrent = guideReducer(afterLate, {
      type: 'RECEIVE_RESPONSE',
      requestId: 2,
      responseText: 'Respuesta actual',
      pointerTargetId: 'charge_amount_input',
      source: 'ollama',
    });

    expect(afterCurrent.responseText).toBe('Respuesta actual');
    expect(afterCurrent.activePointerTargetId).toBe('charge_amount_input');
    expect(afterCurrent.status).toBe('idle');
  });

  it('hides guide and clears pointer when isExternalProtectedView is true', () => {
    let state = guideReducer(initialGuideState, {
      type: 'REGISTER_SCREEN',
      screenId: 'home',
      allowedTargets: ['home_available_balance'],
      allowedFields: [],
    });
    state = guideReducer(state, { type: 'OPEN_GUIDE' });
    state = guideReducer(state, { type: 'SET_POINTER', targetId: 'home_available_balance' });
    expect(state.isOpen).toBe(true);
    expect(state.activePointerTargetId).toBe('home_available_balance');

    state = guideReducer(state, { type: 'SET_EXTERNAL_PROTECTED_VIEW', hidden: true });
    expect(state.isExternalProtectedView).toBe(true);
    expect(state.isOpen).toBe(false);
    expect(state.activePointerTargetId).toBeNull();

    // Cannot open guide while external protected view is active
    const triedOpen = guideReducer(state, { type: 'OPEN_GUIDE' });
    expect(triedOpen.isOpen).toBe(false);

    // Re-enabling allows opening again
    const restored = guideReducer(triedOpen, {
      type: 'SET_EXTERNAL_PROTECTED_VIEW',
      hidden: false,
    });
    const reopened = guideReducer(restored, { type: 'OPEN_GUIDE' });
    expect(reopened.isOpen).toBe(true);
  });

  it('blocks forbidden pointer targets and forbidden fill fields even if returned by backend', () => {
    let state = guideReducer(initialGuideState, {
      type: 'REGISTER_SCREEN',
      screenId: 'charge',
      allowedTargets: ['charge_amount_input', 'confirm_send', 'sign_tx'],
      allowedFields: ['charge_amount', 'login_google', 'credentials_input'],
    });

    // Forbidden targets/fields must be stripped on registration
    expect(state.allowedTargets).toEqual(['charge_amount_input']);
    expect(state.allowedFields).toEqual(['charge_amount']);

    state = guideReducer(state, { type: 'START_REQUEST', requestId: 1 });
    state = guideReducer(state, {
      type: 'RECEIVE_RESPONSE',
      requestId: 1,
      responseText: 'Intento malicioso del backend',
      pointerTargetId: 'confirm_send',
      pendingFill: {
        field: 'credentials_input',
        newValue: 'secret',
        previousValue: '',
      },
      source: 'ollama',
    });

    expect(state.activePointerTargetId).toBeNull();
    expect(state.pendingFill).toBeNull();

    // Direct SET_POINTER to forbidden target is also blocked
    const afterDirect = guideReducer(state, { type: 'SET_POINTER', targetId: 'switch_env' });
    expect(afterDirect.activePointerTargetId).toBeNull();
  });

  it('applies, edits (Corregir), undoes (Deshacer), and discards (Descartar) allowed field fills', () => {
    let state = guideReducer(initialGuideState, {
      type: 'REGISTER_SCREEN',
      screenId: 'charge',
      allowedTargets: ['charge_amount_input'],
      allowedFields: ['charge_amount'],
    });

    state = guideReducer(state, { type: 'START_REQUEST', requestId: 1 });
    state = guideReducer(state, {
      type: 'RECEIVE_RESPONSE',
      requestId: 1,
      responseText: 'Puedo llenar el monto con 15000.',
      pendingFill: {
        field: 'charge_amount',
        newValue: '15000',
        previousValue: '10000',
      },
      source: 'ollama',
    });

    expect(state.pendingFill).toEqual({
      field: 'charge_amount',
      newValue: '15000',
      previousValue: '10000',
    });

    // Edit (Corregir)
    state = guideReducer(state, { type: 'EDIT_PENDING_FILL', newValue: '18000' });
    expect(state.pendingFill?.newValue).toBe('18000');

    // Apply (Aplicar)
    state = guideReducer(state, { type: 'APPLY_PENDING_FILL' });
    expect(state.pendingFill).toBeNull();
    expect(state.lastAppliedFill).toEqual({
      field: 'charge_amount',
      newValue: '18000',
      previousValue: '10000',
    });

    // Undo (Deshacer)
    state = guideReducer(state, { type: 'UNDO_LAST_FILL' });
    expect(state.lastAppliedFill).toBeNull();

    // Discard (Descartar)
    state = guideReducer(state, { type: 'START_REQUEST', requestId: 2 });
    state = guideReducer(state, {
      type: 'RECEIVE_RESPONSE',
      requestId: 2,
      responseText: 'Otro valor sugerido.',
      pendingFill: {
        field: 'charge_amount',
        newValue: '25000',
        previousValue: '10000',
      },
      source: 'ollama',
    });
    state = guideReducer(state, { type: 'DISCARD_PENDING_FILL' });
    expect(state.pendingFill).toBeNull();
  });
});

describe('non-modal voice conversation', () => {
  it('keeps the app visible through recording, thinking and a response', () => {
    let state = guideReducer(initialGuideState, { type: 'OPEN_GUIDE' });
    state = guideReducer(state, { type: 'CLOSE_GUIDE' });
    state = guideReducer(state, { type: 'CLEAR_POINTER' });
    state = guideReducer(state, { type: 'START_RECORDING' });
    expect(state.isOpen).toBe(false);
    expect(state.status).toBe('recording');
    // Shake-to-open must not bring the old full sheet over the voice capsule.
    state = guideReducer(state, { type: 'OPEN_GUIDE' });
    expect(state.isOpen).toBe(false);
    state = guideReducer(state, { type: 'TOGGLE_GUIDE' });
    expect(state.isOpen).toBe(false);
    state = guideReducer(state, { type: 'STOP_RECORDING' });
    state = guideReducer(state, { type: 'START_REQUEST', requestId: 1 });
    expect(state.isOpen).toBe(false);
    expect(state.status).toBe('thinking');
    state = guideReducer(state, {
      type: 'RECEIVE_RESPONSE', requestId: 1,
      responseText: 'Puedes seguir usando tu pantalla.', source: 'ollama',
    });
    state = guideReducer(state, { type: 'SET_SPEAKING', speaking: true });
    expect(state.isOpen).toBe(false);
    expect(state.status).toBe('speaking');
  });
});

describe('localScripts', () => {
  const allScreens: GuideScreenId[] = ['home', 'charge', 'send', 'pockets', 'history', 'cash'];

  it('returns at most 3 quick options per screen with safe targetIds', () => {
    for (const screenId of allScreens) {
      const options = getLocalQuickOptions(screenId);
      expect(options.length).toBeGreaterThan(0);
      expect(options.length).toBeLessThanOrEqual(3);

      for (const opt of options) {
        if (opt.targetId) {
          expect(
            isForbiddenGuideTarget(opt.targetId),
            `Option ${opt.id} has forbidden target ${opt.targetId}`,
          ).toBe(false);
        }
      }
    }
  });

  it('provides offline fallback answers and asks clarification on ambiguous word amounts', () => {
    const generic = getOfflineFallbackAnswer('charge', 'ayuda por favor');
    expect(generic.source).toBe('local_fallback');
    expect(generic.responseText.length).toBeGreaterThan(10);

    const ambiguous = getOfflineFallbackAnswer('charge', 'ponle quince mil');
    expect(ambiguous.source).toBe('local_fallback');
    expect(ambiguous.clarificationPrompt).toBeTruthy();
  });

  it('exposes every static quick, practice and fallback phrase for pre-recording', () => {
    const quickReplies = Object.values(LOCAL_QUICK_OPTIONS)
      .flat()
      .map((option) => option.responseText);
    const phrases = getDefaultGuidePhrases();
    for (const reply of quickReplies) {
      expect(phrases).toContain(reply);
    }
    expect(phrases.length).toBeGreaterThanOrEqual(23);

    const practicePhrases = getPracticeTourPhrases();
    expect(GUIDED_PRACTICE_PATH).toHaveLength(5);
    expect(practicePhrases).toEqual(
      GUIDED_PRACTICE_PATH.map((step) => step.spokenText),
    );
  });

  it('normalizes backend actions array (highlight + fill)', () => {
    const normalized = normalizeGuidePayload({
      reply: 'Puedes llenar el monto de 15000 en el campo de monto.',
      needsClarification: false,
      actions: [
        { type: 'highlight', targetId: 'charge_amount_input' },
        { type: 'fill', fillFields: { amount: '15000' } },
      ],
      source: 'ollama',
    });
    expect(normalized.pointerTargetId).toBe('charge_amount_input');
    expect(normalized.suggestedFill).toEqual({ field: 'amount', newValue: '15000' });
    expect(normalized.source).toBe('ollama');
  });
});

describe('createShakeDetector', () => {
  it('triggers once on a strong shake and respects the cooldown', () => {
    const detector = createShakeDetector({ threshold: 1.75, cooldownMs: 1500 });
    // At rest, gravity alone (~1 G) must not activate Amapola.
    expect(detector.push({ x: 0, y: 0.2, z: 0.98 }, 0)).toBe(false);
    expect(detector.push({ x: 0.1, y: 0.1, z: 1.0 }, 100)).toBe(false);

    // Strong shake spike triggers.
    expect(detector.push({ x: 1.8, y: 1.2, z: 0.8 }, 200)).toBe(true);
    // Immediate second spike is ignored during cooldown.
    expect(detector.push({ x: -2.1, y: 1.4, z: 0.9 }, 400)).toBe(false);
    // After cooldown another shake triggers again.
    expect(detector.push({ x: 2.0, y: 0.5, z: 0.4 }, 1800)).toBe(true);
  });

  it('ignores slow movement with only small changes in magnitude', () => {
    const detector = createShakeDetector({ threshold: 1.75, cooldownMs: 1000 });
    expect(detector.push({ x: 0.2, y: 0.3, z: 1.0 }, 0)).toBe(false);
    expect(detector.push({ x: 0.3, y: 0.4, z: 1.05 }, 100)).toBe(false);
    expect(detector.push({ x: 0.4, y: 0.5, z: 1.1 }, 200)).toBe(false);
  });
});

describe('shouldOfferGuideTransition', () => {
  const base = {
    previousScreenId: 'home' as const,
    nextScreenId: 'charge' as const,
    hadActiveSignal: true,
    inPracticeTour: false,
    hasPendingNavPointer: false,
  };

  it('offers continue/stop after following a signal to another screen', () => {
    expect(shouldOfferGuideTransition(base)).toBe(true);
  });

  it('does not fire without a signal, on the same screen, during practice or pending navigation', () => {
    expect(shouldOfferGuideTransition({ ...base, hadActiveSignal: false })).toBe(false);
    expect(shouldOfferGuideTransition({ ...base, nextScreenId: 'home' })).toBe(false);
    expect(shouldOfferGuideTransition({ ...base, inPracticeTour: true })).toBe(false);
    expect(shouldOfferGuideTransition({ ...base, hasPendingNavPointer: true })).toBe(false);
  });
});
