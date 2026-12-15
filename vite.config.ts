import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  build: {
    // 3D-näkymä (Three.js, ~570 kB) on erillinen, laiskasti ladattava paketti;
    // pääpaketti pysyy pienenä, joten raja nostetaan sen kokoiseksi
    chunkSizeWarningLimit: 600,
  },
});
