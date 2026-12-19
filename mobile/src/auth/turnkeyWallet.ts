import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Keypair, Networks, Transaction, TransactionBuilder } from '@stellar/stellar-base';
import {
  AccountMismatchError,
  ApiRequestError,
  EnvDiscrepancyError,
  getDefaultApiBaseUrl,
  parseErrorEnvelope,
} from '../api/client';
import { EnvMode } from '../theme/tokens';

const SESSION_KEY = 'amapolas_session_v1';
const PENDING_SIGNUP_KEY = 'amapolas_pending_signup_v1';
const BOUND_GOOGLE_SUB_KEY = 'amapolas_bound_google_sub_v1';
const DEMO_SIGNER_SEED_REF_KEY = 'amapolas_demo_keystore_ref_v1';

/**
 * Only non-secret identifiers are persisted in the session record.
 * NEVER store seed phrases, mnemonics, or raw private keys in session, logs, or backend.
 */
export interface PersistedSession {
  userId: string;
  googleSub: string;
  turnkeySubOrgId: string;
  turnkeyWalletId: string;
  stellarPublicKey: string;
  env: EnvMode;
  displayName: string;
}

export interface PendingSignupState {
  googleSub: string;
  displayName: string;
  startedAt: string;
  turnkeySubOrgId?: string;
}

export interface GoogleAuthInput {
  /** Simulated or real Google OAuth `sub` claim (never use email as primary key). */
  googleSub?: string;
  displayName?: string;
  cancelled?: boolean;
  simulateTimeout?: boolean;
  env?: EnvMode;
}

export function isTurnkeyConfigured(): boolean {
  return Boolean(
    process.env.EXPO_PUBLIC_TURNKEY_ORG_ID &&
      process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID &&
      process.env.EXPO_PUBLIC_TURNKEY_AUTH_PROXY_URL,
  );
}

/**
 * Derives a deterministic Ed25519 Stellar Testnet keypair in memory for pilot demo
 * when Turnkey external credentials are not yet provisioned.
 * Uses a device-keystore-scoped opaque entropy ref (never a seed phrase, never logged).
 */
async function deriveDemoKeypair(googleSub: string): Promise<Keypair> {
  let deviceSalt = await SecureStore.getItemAsync(DEMO_SIGNER_SEED_REF_KEY);
  if (!deviceSalt) {
    const randomBytes = await Crypto.getRandomBytesAsync(32);
    deviceSalt = Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    await SecureStore.setItemAsync(DEMO_SIGNER_SEED_REF_KEY, deviceSalt);
  }
  const digestHex = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `amapolas:ed25519:testnet:${googleSub}:${deviceSalt}`,
  );
  const raw32 = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    raw32[i] = parseInt(digestHex.slice(i * 2, i * 2 + 2), 16);
  }
  return Keypair.fromRawEd25519Seed(Buffer.from(raw32));
}

export async function loadPersistedSession(): Promise<PersistedSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PersistedSession;
  } catch {
    return null;
  }
}

export async function getPendingSignup(): Promise<PendingSignupState | null> {
  const raw = await SecureStore.getItemAsync(PENDING_SIGNUP_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingSignupState;
  } catch {
    return null;
  }
}

export interface ResolvedWalletIdentity {
  googleSub: string;
  displayName: string;
  turnkeySubOrgId: string;
  turnkeyWalletId: string;
  stellarPublicKey: string;
  env?: EnvMode;
}

/**
 * Persists and registers a resolved Google + Turnkey Stellar identity with the Amapolas backend.
 * Enforces single-account binding (never merges or replaces a linked wallet).
 */
export async function completeBackendAuthSession(
  identity: ResolvedWalletIdentity,
  signXdr: (xdr: string, session: PersistedSession) => Promise<string> = signStellarTestnetXdr,
): Promise<PersistedSession> {
  const env: EnvMode = identity.env ?? 'real';

  const boundSub = await SecureStore.getItemAsync(BOUND_GOOGLE_SUB_KEY);
  if (boundSub && boundSub !== identity.googleSub) {
    throw new AccountMismatchError(
      'Esta cuenta de Google es distinta a la wallet vinculada en este teléfono. No se fusionarán saldos ni se reemplazará la wallet.',
    );
  }

  const baseUrl = getDefaultApiBaseUrl().replace(/\/$/, '');
  const authRes = await fetch(`${baseUrl}/auth/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Env': env,
    },
    body: JSON.stringify({
      googleSub: identity.googleSub,
      displayName: identity.displayName,
      turnkeySuborgId: identity.turnkeySubOrgId,
      turnkeyWalletId: identity.turnkeyWalletId,
      stellarPublicKey: identity.stellarPublicKey,
      env,
    }),
  });

  const authText = await authRes.text();
  let authJson: unknown = null;
  if (authText) {
    try {
      authJson = JSON.parse(authText);
    } catch {
      authJson = { message: authText };
    }
  }

  if (!authRes.ok) {
    const { code, message } = parseErrorEnvelope(authJson, authRes.status);
    if (code === 'ACCOUNT_MISMATCH') {
      throw new AccountMismatchError(message);
    }
    if (code === 'ENV_DISCREPANCY') {
      throw new EnvDiscrepancyError(message);
    }
    throw new ApiRequestError(authRes.status, code, message);
  }

  const authData = authJson as {
    user: {
      id: string;
      displayName: string;
      turnkeySuborgId: string;
      turnkeyWalletId: string;
      stellarPublicKey: string;
      env: EnvMode;
    };
    needsTrustline?: boolean;
    trustlineXdr?: string | null;
  };

  if (!authData?.user?.id) {
    throw new Error('Respuesta inválida del servidor al registrar sesión.');
  }

  const session: PersistedSession = {
    userId: authData.user.id,
    googleSub: identity.googleSub,
    turnkeySubOrgId: authData.user.turnkeySuborgId || identity.turnkeySubOrgId,
    turnkeyWalletId: authData.user.turnkeyWalletId || identity.turnkeyWalletId,
    stellarPublicKey: authData.user.stellarPublicKey || identity.stellarPublicKey,
    env: authData.user.env || env,
    displayName: authData.user.displayName || identity.displayName,
  };

  if (authData.needsTrustline && authData.trustlineXdr) {
    try {
      const signedTrustlineXdr = await signXdr(authData.trustlineXdr, session);
      await fetch(`${baseUrl}/wallet/activate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': session.userId,
          'X-Env': session.env,
        },
        body: JSON.stringify({ signedTrustlineXdr }),
      });
    } catch {
      // Best-effort on-chain activation; account remains usable if Horizon is temporarily slow
    }
  }

  await SecureStore.setItemAsync(BOUND_GOOGLE_SUB_KEY, identity.googleSub);
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
  await SecureStore.deleteItemAsync(PENDING_SIGNUP_KEY);

  return session;
}

/**
 * Single "Continuar con Google" flow (demo keystore fallback).
 * - Cancel -> returns null (user stays logged out).
 * - Timeout -> saves pending signup state so next attempt recovers instead of duplicating.
 * - Different Google account -> throws AccountMismatchError (never merges or replaces wallet).
 * - Valid callback -> resumes existing wallet or creates one on first entry.
 */
export async function signInWithGoogle(
  input: GoogleAuthInput = {},
): Promise<PersistedSession | null> {
  if (input.cancelled) {
    return null;
  }

  const pending = await getPendingSignup();
  const googleSub = input.googleSub || pending?.googleSub || 'google-sub-amapolas-pilot-001';
  const displayName = input.displayName || pending?.displayName || 'Emprendedora Amapolas';
  const env: EnvMode = input.env ?? 'real';

  // Enforce: different Google account must never merge balances or replace linked wallet
  const boundSub = await SecureStore.getItemAsync(BOUND_GOOGLE_SUB_KEY);
  if (boundSub && boundSub !== googleSub) {
    throw new AccountMismatchError(
      'Esta cuenta de Google es distinta a la wallet vinculada en este teléfono. No se fusionarán saldos ni se reemplazará la wallet.',
    );
  }

  // Record pending signup before network/Turnkey step so timeout can be recovered
  if (!pending) {
    const nextPending: PendingSignupState = {
      googleSub,
      displayName,
      startedAt: new Date().toISOString(),
    };
    await SecureStore.setItemAsync(PENDING_SIGNUP_KEY, JSON.stringify(nextPending));
  }

  if (input.simulateTimeout) {
    throw new Error('Tiempo de espera agotado. Vuelve a intentar para recuperar tu registro pendiente.');
  }

  let stellarPublicKey: string;
  let turnkeySubOrgId: string;
  let turnkeyWalletId: string;

  if (isTurnkeyConfigured()) {
    // Turnkey Auth Proxy + Google OAuth -> Ed25519 ADDRESS_FORMAT_XLM
    const proxyUrl = process.env.EXPO_PUBLIC_TURNKEY_AUTH_PROXY_URL!;
    const orgId = process.env.EXPO_PUBLIC_TURNKEY_ORG_ID!;
    const res = await fetch(`${proxyUrl.replace(/\/$/, '')}/v1/oauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        organizationId: orgId,
        googleSub,
        addressFormat: 'ADDRESS_FORMAT_XLM',
        curve: 'CURVE_ED25519',
      }),
    });
    if (!res.ok) {
      throw new Error(`Turnkey Auth Proxy error (${res.status})`);
    }
    const data = (await res.json()) as {
      subOrganizationId: string;
      walletId: string;
      stellarPublicKey: string;
    };
    turnkeySubOrgId = data.subOrganizationId;
    turnkeyWalletId = data.walletId;
    stellarPublicKey = data.stellarPublicKey;
  } else {
    // Hackathon pilot demo fallback: deterministic Ed25519 G... address backed by Android Keystore
    const kp = await deriveDemoKeypair(googleSub);
    stellarPublicKey = kp.publicKey();
    turnkeySubOrgId = pending?.turnkeySubOrgId || `suborg_${googleSub.slice(-12)}`;
    turnkeyWalletId = `wallet_xlm_${stellarPublicKey.slice(0, 10)}`;
  }

  const baseUrl = getDefaultApiBaseUrl().replace(/\/$/, '');
  const authRes = await fetch(`${baseUrl}/auth/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Env': env,
    },
    body: JSON.stringify({
      googleSub,
      displayName,
      turnkeySuborgId: turnkeySubOrgId,
      turnkeyWalletId,
      stellarPublicKey,
      env,
    }),
  });

  const authText = await authRes.text();
  let authJson: unknown = null;
  if (authText) {
    try {
      authJson = JSON.parse(authText);
    } catch {
      authJson = { message: authText };
    }
  }

  if (!authRes.ok) {
    const { code, message } = parseErrorEnvelope(authJson, authRes.status);
    if (code === 'ACCOUNT_MISMATCH') {
      throw new AccountMismatchError(message);
    }
    if (code === 'ENV_DISCREPANCY') {
      throw new EnvDiscrepancyError(message);
    }
    throw new ApiRequestError(authRes.status, code, message);
  }

  const authData = authJson as {
    user: {
      id: string;
      displayName: string;
      turnkeySuborgId: string;
      turnkeyWalletId: string;
      stellarPublicKey: string;
      env: EnvMode;
    };
    needsTrustline?: boolean;
    trustlineXdr?: string | null;
  };

  if (!authData?.user?.id) {
    throw new Error('Respuesta inválida del servidor al registrar sesión.');
  }

  const session: PersistedSession = {
    userId: authData.user.id,
    googleSub,
    turnkeySubOrgId: authData.user.turnkeySuborgId || turnkeySubOrgId,
    turnkeyWalletId: authData.user.turnkeyWalletId || turnkeyWalletId,
    stellarPublicKey: authData.user.stellarPublicKey || stellarPublicKey,
    env: authData.user.env || env,
    displayName: authData.user.displayName || displayName,
  };

  if (authData.needsTrustline && authData.trustlineXdr) {
    try {
      const signedTrustlineXdr = await signStellarTestnetXdr(
        authData.trustlineXdr,
        session,
      );
      await fetch(`${baseUrl}/wallet/activate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': session.userId,
          'X-Env': session.env,
        },
        body: JSON.stringify({ signedTrustlineXdr }),
      });
    } catch {
      // Best-effort on-chain activation
    }
  }

  await SecureStore.setItemAsync(BOUND_GOOGLE_SUB_KEY, googleSub);
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
  await SecureStore.deleteItemAsync(PENDING_SIGNUP_KEY);

  return session;
}

/**
 * Signs a verified Stellar Testnet XDR on the user's device / Turnkey wallet.
 * The backend NEVER has signing authority for the user's wallet.
 */
export async function signStellarTestnetXdr(
  xdr: string,
  session: PersistedSession,
): Promise<string> {
  const parsed = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  if (!(parsed instanceof Transaction)) {
    throw new Error('Solo se permite firmar transacciones estándar de Stellar Testnet.');
  }

  if (isTurnkeyConfigured()) {
    const proxyUrl = process.env.EXPO_PUBLIC_TURNKEY_AUTH_PROXY_URL!;
    const res = await fetch(`${proxyUrl.replace(/\/$/, '')}/v1/sign/raw-payload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subOrganizationId: session.turnkeySubOrgId,
        walletId: session.turnkeyWalletId,
        signWith: session.stellarPublicKey,
        payloadHex: parsed.hash().toString('hex'),
      }),
    });
    if (!res.ok) {
      throw new Error(`Error firmando con Turnkey (${res.status})`);
    }
    const data = (await res.json()) as { signatureHex: string };
    parsed.addSignature(
      session.stellarPublicKey,
      Buffer.from(data.signatureHex, 'hex').toString('base64'),
    );
    return parsed.toXDR();
  }

  const kp = await deriveDemoKeypair(session.googleSub);
  parsed.sign(kp);
  return parsed.toXDR();
}

export async function persistSession(session: PersistedSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

/**
 * Logout revokes local session credentials ONLY.
 * Does NOT delete the wallet record on the backend or unbind the wallet.
 */
export async function logoutLocalSession(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}

/**
 * Full local reset for "Reiniciar flujo" demo mode.
 */
export async function clearAllLocalSessionData(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(SESSION_KEY).catch(() => {}),
    SecureStore.deleteItemAsync(BOUND_GOOGLE_SUB_KEY).catch(() => {}),
    SecureStore.deleteItemAsync(PENDING_SIGNUP_KEY).catch(() => {}),
  ]);
}
