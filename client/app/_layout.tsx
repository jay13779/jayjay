import '../global.css';
// Buffer polyfill for xlsx library in React Native
import { Buffer } from 'buffer';
global.Buffer = global.Buffer || Buffer;

import { Stack } from 'expo-router';
import { AuthProvider } from '@/contexts/AuthContext';
import { Provider } from '@/components/Provider';
import { WebOnlyColorSchemeUpdater } from '@/components/ColorSchemeUpdater';

export default function RootLayout() {
  return (
    <Provider>
      <AuthProvider>
        <WebOnlyColorSchemeUpdater />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="login" />
        </Stack>
      </AuthProvider>
    </Provider>
  );
}
