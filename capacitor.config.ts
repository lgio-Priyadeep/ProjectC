import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pantrypanic.arcade',
  appName: 'Pantry Panic',
  webDir: 'dist',
  backgroundColor: '#100e16',
  plugins: {
    SystemBars: { style: 'DARK' },
  },
};

export default config;
