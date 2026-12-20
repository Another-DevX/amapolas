import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
import { Buffer } from 'buffer';

if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = Buffer;
}

import React, { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { useFonts } from 'expo-font';
import {
  Gelasio_400Regular,
  Gelasio_500Medium,
  Gelasio_600SemiBold,
  Gelasio_700Bold,
} from '@expo-google-fonts/gelasio';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
} from '@expo-google-fonts/manrope';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '../src/auth/SessionContext';
import { TurnkeyBridgeProvider } from '../src/auth/TurnkeyBridge';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Gelasio_400Regular,
    Gelasio_500Medium,
    Gelasio_600SemiBold,
    Gelasio_700Bold,
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
  });

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 10_000,
          },
        },
      }),
  );

  if (!fontsLoaded && !fontError) {
    return <View style={{ flex: 1, backgroundColor: '#fffbf5' }} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <QueryClientProvider client={queryClient}>
        <TurnkeyBridgeProvider>
          <SessionProvider>
            <Slot />
          </SessionProvider>
        </TurnkeyBridgeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
