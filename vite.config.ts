import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        worker: resolve(__dirname, 'worker.html'),
      },
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'firebase-vendor': ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/storage'],
          'map-vendor': ['leaflet', 'react-leaflet'],
          'charts-vendor': ['recharts'],
          'export-vendor': ['xlsx', 'html2canvas'],
          'qr-vendor': ['qrcode', 'html5-qrcode'],
        },
      },
    },
  },
});
