import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';

/**
 * The web assets are served from https://localhost (Android) and
 * capacitor://localhost (iOS); both origins are allowed by the API's CORS
 * policy. All API traffic goes to VITE_API_URL, which must be https in
 * release builds (cleartext is disabled; see docs/BUILD.md for local dev).
 */
const config: CapacitorConfig = {
  appId: 'app.nextwatt',
  appName: 'NEXTWATT',
  webDir: 'dist',
  android: { allowMixedContent: false },
  server: { androidScheme: 'https' },
  plugins: {
    Keyboard: { resize: KeyboardResize.Native, resizeOnFullScreen: true },
    SplashScreen: { launchShowDuration: 0, backgroundColor: '#07322E' },
    LocalNotifications: { iconColor: '#F3CD7A' },
  },
};

export default config;
