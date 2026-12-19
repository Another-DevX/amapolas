import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/SessionContext';
import { FlowerGuideOverlay, FlowerGuideProvider } from '@/guide';
import { getPalette } from '@/theme/tokens';

export default function AppGroupLayout() {
  const { session, isLoading, env, switchEnv } = useSession();
  const palette = getPalette(env);

  if (isLoading) {
    return (
      <View style={[styles.loader, { backgroundColor: palette.bg }]}>
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <FlowerGuideProvider>
      <View style={styles.root}>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
        <FlowerGuideOverlay
          env={session.env}
          userId={session.userId}
          onSwitchEnv={(nextEnv) => void switchEnv(nextEnv)}
        />
      </View>
    </FlowerGuideProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
