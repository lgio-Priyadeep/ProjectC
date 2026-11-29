import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    watch: { ignored: ['**/.agent-browser/**'] },
  },
  build: {
    chunkSizeWarningLimit: 1500,
  },
});
