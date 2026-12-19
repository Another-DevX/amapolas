import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as Linking from 'expo-linking';
import { AmapolasApiClient } from '../api/client';
import { EnvMode } from '../theme/tokens';
import { evaluateDeepLink } from './deepLinkGuard';
import {
  GoogleAuthInput,
  loadPersistedSession,
  PersistedSession,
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
  apiClient: AmapolasApiClient | null;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const { providerMode, loginWithGoogleWallet, logoutWallet } = useTurnkeyBridge();
  const [session, setSession] = useState<PersistedSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [envDiscrepancyError, setEnvDiscrepancyError] = useState<string | null>(null);

  const env: EnvMode = session?.env ?? 'practica';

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

  const clearEnvDiscrepancy = useCallback(() => {
    setEnvDiscrepancyError(null);
  }, []);

  const reportEnvDiscrepancy = useCallback((message: string) => {
    setEnvDiscrepancyError(message);
  }, []);

  const apiClient = useMemo(() => {
    if (!session) return null;
    return new AmapolasApiClient({
      userId: session.userId,
      env: session.env,
    });
  }, [session]);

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
