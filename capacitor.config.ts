import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.altyo.outdoor',
  appName: 'ALTYO',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
