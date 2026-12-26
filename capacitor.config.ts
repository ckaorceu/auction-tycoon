import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ckaorceu.auctiontycoon',
  appName: '拍卖大亨',
  webDir: 'dist',
  backgroundColor: '#14100c',
  android: {
    allowMixedContent: false,
    backgroundColor: '#14100c',
  },
};

export default config;
