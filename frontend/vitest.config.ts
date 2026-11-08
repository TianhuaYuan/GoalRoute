import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 单测固定走 api 数据源，避免依赖 VITE_DATA_SOURCE 环境变量。
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  define: { __DATA_SOURCE__: JSON.stringify('api') },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    // 时区固定，避免换机器/换 CI 后日期相关断言漂移。
    env: { TZ: 'Asia/Shanghai' },
    // 页面级用例要挂载 antd Table/Modal，CI 上单条可超过默认 5s（本地约 3s）。
    // 放宽超时只给渲染留余量，不改变断言本身。
    testTimeout: 20000,
  },
});
