import type { TurnkeyProviderConfig } from '@turnkey/react-native-wallet-kit';

/**
 * Stellar Ed25519 (XLM) account parameters for Turnkey sub-organization wallet creation.
 * Matches SPEC.md: Curve CURVE_ED25519, BIP32 path m/44'/148'/0'/0'/0, ADDRESS_FORMAT_XLM.
 */
export const STELLAR_XLM_ACCOUNT_PARAMS = {
  curve: 'CURVE_ED25519',
  pathFormat: 'PATH_FORMAT_BIP32',
  path: "m/44'/148'/0'/0'/0",
  addressFormat: 'ADDRESS_FORMAT_XLM',
} as const;

export type TurnkeyProviderMode = 'turnkey_wallet_kit' | 'pilot_demo_keystore';

export interface TurnkeyEnvConfig {
  organizationId?: string;
  authProxyConfigId?: string;
  authProxyUrl?: string;
  googleWebClientId?: string;
  oauthRedirectUri?: string;
}

export function readTurnkeyEnv(
  env: Record<string, string | undefined> = process.env,
): TurnkeyEnvConfig {
  return {
    organizationId: env.EXPO_PUBLIC_TURNKEY_ORG_ID?.trim() || undefined,
    authProxyConfigId: env.EXPO_PUBLIC_TURNKEY_AUTH_PROXY_CONFIG_ID?.trim() || undefined,
    authProxyUrl: env.EXPO_PUBLIC_TURNKEY_AUTH_PROXY_URL?.trim() || undefined,
    googleWebClientId: env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || undefined,
    oauthRedirectUri: env.EXPO_PUBLIC_OAUTH_REDIRECT_URI?.trim() || 'amapolas://oauth',
  };
}

export function isTurnkeyWalletKitConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const cfg = readTurnkeyEnv(env);
  return Boolean(cfg.organizationId && cfg.authProxyConfigId);
}

/**
 * Builds the TurnkeyProviderConfig configured strictly for Google OAuth
 * and automatic Stellar Ed25519 (ADDRESS_FORMAT_XLM) wallet creation.
 */
export function buildTurnkeyProviderConfig(
  env: Record<string, string | undefined> = process.env,
): TurnkeyProviderConfig {
  const cfg = readTurnkeyEnv(env);
  const redirectUri = cfg.oauthRedirectUri || 'amapolas://oauth';
  const appScheme = redirectUri.includes('://') ? redirectUri.split('://')[0] : 'amapolas';

  return {
    organizationId: cfg.organizationId || '',
    authProxyConfigId: cfg.authProxyConfigId,
    ...(cfg.authProxyUrl ? { authProxyUrl: cfg.authProxyUrl } : {}),
    auth: {
      otp: {
        email: false,
        sms: false,
      },
      passkey: false,
      oauth: {
        appScheme,
        redirectUri,
        google: {
          ...(cfg.googleWebClientId
            ? {
                primaryClientId: {
                  webClientId: cfg.googleWebClientId,
                },
              }
            : {}),
          redirectUri,
        },
      },
      createSuborgParams: {
        oauth: {
          subOrgName: 'Amapolas Pilot Sub-Org',
          customWallet: {
            walletName: 'Amapolas Stellar Wallet',
            walletAccounts: [STELLAR_XLM_ACCOUNT_PARAMS],
          },
        },
      },
      autoRefreshSession: true,
    },
    autoRefreshManagedState: true,
    autoFetchWalletKitConfig: true,
  };
}
