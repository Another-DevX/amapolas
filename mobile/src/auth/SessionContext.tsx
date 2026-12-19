import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as Linking from 'expo-linking';
import { AmapolasApiClient } from '../api/client';
import { EnvMode } from '../theme/tokens';
import { evaluateDeepLink } from './deepLinkGuard';
import {
  clearAllLocalSessionData,
  completeBackendAuthSession,
  GoogleAuthInput,
  loadPersistedSession,
  PersistedSession,
  persistSession,
} from './turnkeyWallet';
import { TurnkeyProviderMode, useTurnkeyBridge } from './TurnkeyBridge';

export interface SessionContextValue {
  session: PersistedSession | null;
  isLoading: boolean;
  env: EnvMode;
  providerMode: TurnkeyProviderMode;
  envDiscrepancyError: string | null;
  clearEnvDiscrepancy: () => void;
  reportEnvDiscrepancy: (message: string) => void;
  signIn: (input?: GoogleAuthInput) => Promise<PersistedSession | null>;
  signOut: () => Promise<void>;
  switchEnv: (nextEnv: EnvMode) => Promise<void>;
  resetFlow: () => Promise<void>;
  apiClient: AmapolasApiClient | null;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const { providerMode, loginWithGoogleWallet, signXdrWithWallet, logoutWallet } =
    useTurnkeyBridge();
  const [session, setSession] = useState<PersistedSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [envDiscrepancyError, setEnvDiscrepancyError] = useState<string | null>(null);

  const env: EnvMode = session?.env ?? 'real';

  useEffect(() => {
    let mounted = true;
    loadPersistedSession()
      .then((stored) => {
        if (mounted) {
          setSession(stored);
        }
      })
      .finally(() => {
        if (mounted) {
          setIsLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Deep-link guard: block test links from activating real mode
  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url) return;
      const check = evaluateDeepLink(url, env);
      if (!check.allowed) {
        setEnvDiscrepancyError(
          check.reason || 'Discrepancia de entorno detectada en el enlace.',
        );
      }
    };

    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => handleUrl(event.url));
    return () => sub.remove();
  }, [env]);

  const signIn = useCallback(
    async (input?: GoogleAuthInput) => {
      const next = await loginWithGoogleWallet(input);
      if (next) {
        setSession(next);
        setEnvDiscrepancyError(null);
      }
      return next;
    },
    [loginWithGoogleWallet],
  );

  const signOut = useCallback(async () => {
    await logoutWallet();
    setSession(null);
  }, [logoutWallet]);

  const switchEnv = useCallback(
    async (nextEnv: EnvMode) => {
      if (!session || session.env === nextEnv) return;
      const optimistic: PersistedSession = { ...session, env: nextEnv };
      setSession(optimistic);
      setEnvDiscrepancyError(null);
      await persistSession(optimistic).catch(() => {});

      try {
        const synced = await completeBackendAuthSession(
          {
            googleSub: session.googleSub,
            displayName: session.displayName,
            turnkeySubOrgId: session.turnkeySubOrgId,
            turnkeyWalletId: session.turnkeyWalletId,
            stellarPublicKey: session.stellarPublicKey,
            env: nextEnv,
          },
          signXdrWithWallet,
        );
        setSession(synced);
      } catch {
        // Keep optimistic local env switch if backend is unreachable
      }
    },
    [session, signXdrWithWallet],
  );

  const apiClient = useMemo(() => {
    if (!session) return null;
    return new AmapolasApiClient({
      userId: session.userId,
      env: session.env,
    });
  }, [session]);

  const resetFlow = useCallback(async () => {
    try {
      await apiClient?.resetDemo();
    } catch {
      // Best-effort backend demo reset
    }
    await logoutWallet().catch(() => {});
    await clearAllLocalSessionData();
    setSession(null);
    setEnvDiscrepancyError(null);
  }, [apiClient, logoutWallet]);

  const clearEnvDiscrepancy = useCallback(() => {
    setEnvDiscrepancyError(null);
  }, []);

  const reportEnvDiscrepancy = useCallback((message: string) => {
    setEnvDiscrepancyError(message);
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      isLoading,
      env,
      providerMode,
      envDiscrepancyError,
      clearEnvDiscrepancy,
      reportEnvDiscrepancy,
      signIn,
      signOut,
      switchEnv,
      resetFlow,
      apiClient,
    }),
    [
      session,
      isLoading,
      env,
      providerMode,
      envDiscrepancyError,
      clearEnvDiscrepancy,
      reportEnvDiscrepancy,
      signIn,
      signOut,
      switchEnv,
      resetFlow,
      apiClient,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession debe usarse dentro de SessionProvider');
  }
  return ctx;
}
