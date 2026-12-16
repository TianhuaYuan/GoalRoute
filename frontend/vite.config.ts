import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig(({ mode }) => {
  // loadEnv 同时合并容器注入的 process.env（前缀 VITE_）。
  const env = loadEnv(mode, '.', 'VITE_');
  const dataSource = mode === 'api' ? 'api' : env.VITE_DATA_SOURCE ?? 'mock';
  const proxyTarget = env.VITE_API_PROXY_TARGET ?? 'http://backend:8000';
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    define: {
      __DATA_SOURCE__: JSON.stringify(dataSource === 'api' ? 'api' : 'mock'),
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '/api': { target: proxyTarget, changeOrigin: true, ws: true },
      },
    },
  };
});
