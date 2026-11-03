import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 单测固定走 api 数据源，避免依赖 VITE_DATA_SOURCE 环境变量。
export default defineConfig({
  plugins: [react()],
  define: { __DATA_SOURCE__: JSON.stringify('api') },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
