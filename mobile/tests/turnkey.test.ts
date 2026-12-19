import { describe, expect, it } from 'vitest';
import {
  buildTurnkeyProviderConfig,
  isTurnkeyWalletKitConfigured,
  STELLAR_XLM_ACCOUNT_PARAMS,
} from '../src/auth/turnkeyConfig';

describe('Turnkey WalletKit Stellar Ed25519 config', () => {
  it('defines STELLAR_XLM_ACCOUNT_PARAMS with CURVE_ED25519, BIP32 Stellar path, and ADDRESS_FORMAT_XLM', () => {
    expect(STELLAR_XLM_ACCOUNT_PARAMS).toEqual({
      curve: 'CURVE_ED25519',
      pathFormat: 'PATH_FORMAT_BIP32',
      path: "m/44'/148'/0'/0'/0",
      addressFormat: 'ADDRESS_FORMAT_XLM',
    });
  });

  it('detects when Turnkey WalletKit env keys are present vs missing', () => {
    expect(isTurnkeyWalletKitConfigured({})).toBe(false);
    expect(
      isTurnkeyWalletKitConfigured({
        EXPO_PUBLIC_TURNKEY_ORG_ID: 'org-123',
      }),
    ).toBe(false);
    expect(
      isTurnkeyWalletKitConfigured({
        EXPO_PUBLIC_TURNKEY_ORG_ID: 'org-123',
        EXPO_PUBLIC_TURNKEY_AUTH_PROXY_CONFIG_ID: 'proxy-cfg-456',
      }),
    ).toBe(true);
  });

  it('builds a Google-OAuth-only TurnkeyProviderConfig with Stellar XLM wallet creation', () => {
    const config = buildTurnkeyProviderConfig({
      EXPO_PUBLIC_TURNKEY_ORG_ID: 'org-123',
      EXPO_PUBLIC_TURNKEY_AUTH_PROXY_CONFIG_ID: 'proxy-cfg-456',
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'google-web-client.apps.googleusercontent.com',
      EXPO_PUBLIC_OAUTH_REDIRECT_URI: 'amapolas://oauth',
    });

    expect(config.organizationId).toBe('org-123');
    expect(config.authProxyConfigId).toBe('proxy-cfg-456');
    expect(config.auth?.passkey).toBe(false);
    expect(config.auth?.otp?.email).toBe(false);
    expect(config.auth?.otp?.sms).toBe(false);
    expect(config.auth?.oauth?.appScheme).toBe('amapolas');
    expect(config.auth?.oauth?.google?.primaryClientId?.webClientId).toBe(
      'google-web-client.apps.googleusercontent.com',
    );
    expect(config.auth?.createSuborgParams?.oauth?.customWallet?.walletAccounts).toEqual([
      STELLAR_XLM_ACCOUNT_PARAMS,
    ]);
  });
});
