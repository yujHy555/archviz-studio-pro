import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5182,
    open: false,
    watch: {
      ignored: ['**/reference/**'],
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
  },
});
