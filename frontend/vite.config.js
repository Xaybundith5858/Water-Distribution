import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import { fileURLToPath, URL } from 'node:url';

// mode "test" is the second stack: UI 5211 -> API 3211 -> water_plant_test
export default defineConfig(({ mode }) => {
  const isTest = mode === 'test';
  return {
    // own dependency cache per stack: run side by side they overwrote each other's (504 Outdated Optimize Dep, blank page)
    cacheDir: isTest ? 'node_modules/.vite-test' : 'node_modules/.vite',
    plugins: [vue(), vuetify({ autoImport: true })],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: isTest ? 5211 : 5210,
      strictPort: true,
      proxy: { '/api': `http://localhost:${isTest ? 3211 : 3210}` },
    },
  };
});
