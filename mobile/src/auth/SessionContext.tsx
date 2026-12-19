import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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
  isSwitchingEnv: boolean;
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
  const queryClient = useQueryClient();
  const { providerMode, loginWithGoogleWallet, signXdrWithWallet, logoutWallet } =
    useTurnkeyBridge();
  const [session, setSession] = useState<PersistedSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSwitchingEnv, setIsSwitchingEnv] = useState(false);
  const [envDiscrepancyError, setEnvDiscrepancyError] = useState<string | null>(null);

  const env: EnvMode = session?.env ?? 'real';

  useEffect(() => {
    let mounted = true;
    loadPersistedSession()
      .then(async (stored) => {
        if (!mounted) return;
        if (stored && stored.env !== 'real') {
          try {
            const realSession = await completeBackendAuthSession(
              {
                googleSub: stored.googleSub,
                displayName: stored.displayName,
                turnkeySubOrgId: stored.turnkeySubOrgId,
                turnkeyWalletId: stored.turnkeyWalletId,
                stellarPublicKey: stored.stellarPublicKey,
                env: 'real',
              },
              signXdrWithWallet,
            );
            if (mounted) {
              setSession(realSession);
            }
            return;
          } catch {
            // Fall back to stored session if backend is temporarily unreachable
          }
        }
        setSession(stored);
      })
      .finally(() => {
        if (mounted) {
          setIsLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, [signXdrWithWallet]);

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
      if (!session || session.env === nextEnv || isSwitchingEnv) return;
      setIsSwitchingEnv(true);
      setEnvDiscrepancyError(null);
      await queryClient.cancelQueries().catch(() => {});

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
        // Atomic update: userId and env always change together
        setSession(synced);
        queryClient.removeQueries();
      } catch {
        // Keep local env switch if backend is unreachable
        const fallback: PersistedSession = { ...session, env: nextEnv };
        setSession(fallback);
        await persistSession(fallback).catch(() => {});
        queryClient.removeQueries();
      } finally {
        setIsSwitchingEnv(false);
      }
    },
    [isSwitchingEnv, queryClient, session, signXdrWithWallet],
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
      isSwitchingEnv,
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
      isSwitchingEnv,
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
