import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { Networks, Transaction, TransactionBuilder } from '@stellar/stellar-base';
import { TurnkeyProvider, useTurnkey } from '@turnkey/react-native-wallet-kit';
import {
  buildTurnkeyProviderConfig,
  isTurnkeyWalletKitConfigured,
  readTurnkeyEnv,
  STELLAR_XLM_ACCOUNT_PARAMS,
  TurnkeyProviderMode,
} from './turnkeyConfig';
import {
  completeBackendAuthSession,
  GoogleAuthInput,
  logoutLocalSession,
  PersistedSession,
  signInWithGoogle,
  signStellarTestnetXdr,
} from './turnkeyWallet';

export {
  STELLAR_XLM_ACCOUNT_PARAMS,
  isTurnkeyWalletKitConfigured,
  buildTurnkeyProviderConfig,
  type TurnkeyProviderMode,
};

export interface TurnkeyBridgeContextValue {
  providerMode: TurnkeyProviderMode;
  loginWithGoogleWallet: (input?: GoogleAuthInput) => Promise<PersistedSession | null>;
  signXdrWithWallet: (xdr: string, session: PersistedSession) => Promise<string>;
  logoutWallet: () => Promise<void>;
}

const TurnkeyBridgeContext = createContext<TurnkeyBridgeContextValue | null>(null);

function findStellarAccount(
  wallets: Array<{
    walletId: string;
    accounts?: Array<{ address: string; addressFormat?: string }>;
  }>,
): { walletId: string; address: string } | null {
  for (const wallet of wallets) {
    const accounts = wallet.accounts ?? [];
    for (const acc of accounts) {
      if (
        acc.addressFormat === 'ADDRESS_FORMAT_XLM' ||
        (typeof acc.address === 'string' && /^G[A-Z2-7]{55}$/.test(acc.address))
      ) {
        return { walletId: wallet.walletId, address: acc.address };
      }
    }
  }
  return null;
}

function TurnkeyWalletKitBridge({ children }: { children: React.ReactNode }) {
  const turnkey = useTurnkey();

  const signXdrWithWallet = useCallback(
    async (xdr: string, session: PersistedSession): Promise<string> => {
      const parsed = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
      if (!(parsed instanceof Transaction)) {
        throw new Error(
          'Solo se permite firmar transacciones estándar de Stellar Testnet.',
        );
      }

      if (!turnkey.httpClient) {
        throw new Error('Cliente Turnkey no inicializado para firmar.');
      }

      const payloadHex = parsed.hash().toString('hex');
      const sigResult = await turnkey.httpClient.signRawPayload({
        organizationId: session.turnkeySubOrgId,
        signWith: session.stellarPublicKey,
        payload: payloadHex,
        encoding: 'PAYLOAD_ENCODING_HEXADECIMAL',
        hashFunction: 'HASH_FUNCTION_NOT_APPLICABLE',
      });

      const rawSigHex = `${sigResult.r}${sigResult.s}`;
      const rawSigBytes = Buffer.from(rawSigHex, 'hex');
      if (rawSigBytes.length !== 64) {
        throw new Error(
          'Firma Ed25519 inválida devuelta por Turnkey (se esperaban 64 bytes).',
        );
      }

      parsed.addSignature(
        session.stellarPublicKey,
        rawSigBytes.toString('base64'),
      );
      return parsed.toXDR();
    },
    [turnkey],
  );

  const loginWithGoogleWallet = useCallback(
    async (input: GoogleAuthInput = {}): Promise<PersistedSession | null> => {
      if (input.cancelled) {
        return null;
      }

      const envCfg = readTurnkeyEnv();
      await turnkey.handleGoogleOauth({
        ...(envCfg.googleWebClientId
          ? { primaryClientId: { webClientId: envCfg.googleWebClientId } }
          : {}),
      });

      const activeSession = await turnkey.getSession();
      const refreshedUser = await turnkey.refreshUser().catch(() => turnkey.user);

      let wallets = await turnkey.fetchWallets();
      let xlm = findStellarAccount(wallets);

      if (!xlm) {
        await turnkey.createWallet({
          walletName: 'Amapolas Stellar Wallet',
          accounts: [STELLAR_XLM_ACCOUNT_PARAMS],
        });
        wallets = await turnkey.fetchWallets();
        xlm = findStellarAccount(wallets);
      }

      if (!xlm) {
        throw new Error(
          'No se pudo obtener o crear una cuenta Stellar (ADDRESS_FORMAT_XLM) en Turnkey.',
        );
      }

      const turnkeySubOrgId =
        activeSession?.organizationId || turnkey.session?.organizationId;
      if (!turnkeySubOrgId) {
        throw new Error('Turnkey no devolvió un subOrganizationId activo.');
      }

      const googleSub =
        input.googleSub ||
        refreshedUser?.userId ||
        activeSession?.userId ||
        turnkeySubOrgId;
      const displayName =
        input.displayName ||
        refreshedUser?.userName ||
        'Emprendedora Amapolas';

      return completeBackendAuthSession(
        {
          googleSub,
          displayName,
          turnkeySubOrgId,
          turnkeyWalletId: xlm.walletId,
          stellarPublicKey: xlm.address,
          env: input.env ?? 'real',
        },
        signXdrWithWallet,
      );
    },
    [turnkey, signXdrWithWallet],
  );

  const logoutWallet = useCallback(async () => {
    // Revoke local Turnkey session ONLY — NEVER delete the user's wallet.
    await turnkey.logout().catch(() => {});
    await logoutLocalSession();
  }, [turnkey]);

  const value = useMemo<TurnkeyBridgeContextValue>(
    () => ({
      providerMode: 'turnkey_wallet_kit',
      loginWithGoogleWallet,
      signXdrWithWallet,
      logoutWallet,
    }),
    [loginWithGoogleWallet, signXdrWithWallet, logoutWallet],
  );

  return (
    <TurnkeyBridgeContext.Provider value={value}>
      {children}
    </TurnkeyBridgeContext.Provider>
  );
}

function DemoKeystoreBridge({ children }: { children: React.ReactNode }) {
  const value = useMemo<TurnkeyBridgeContextValue>(
    () => ({
      providerMode: 'pilot_demo_keystore',
      loginWithGoogleWallet: (input?: GoogleAuthInput) => signInWithGoogle(input),
      signXdrWithWallet: (xdr: string, session: PersistedSession) =>
        signStellarTestnetXdr(xdr, session),
      logoutWallet: () => logoutLocalSession(),
    }),
    [],
  );

  return (
    <TurnkeyBridgeContext.Provider value={value}>
      {children}
    </TurnkeyBridgeContext.Provider>
  );
}

export function TurnkeyBridgeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const configured = isTurnkeyWalletKitConfigured();

  const providerConfig = useMemo(
    () => (configured ? buildTurnkeyProviderConfig() : null),
    [configured],
  );

  if (configured && providerConfig) {
    return (
      <TurnkeyProvider config={providerConfig}>
        <TurnkeyWalletKitBridge>{children}</TurnkeyWalletKitBridge>
      </TurnkeyProvider>
    );
  }

  return <DemoKeystoreBridge>{children}</DemoKeystoreBridge>;
}

export function useTurnkeyBridge(): TurnkeyBridgeContextValue {
  const ctx = useContext(TurnkeyBridgeContext);
  if (!ctx) {
    throw new Error('useTurnkeyBridge debe usarse dentro de TurnkeyBridgeProvider');
  }
  return ctx;
}
