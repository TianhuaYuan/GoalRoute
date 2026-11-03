import type { DataSource } from '../store';

/** 构建期常量，由 `vite.config.ts` 的 `define` 注入。默认 mock。 */
export const DATA_SOURCE: DataSource = __DATA_SOURCE__ === 'api' ? 'api' : 'mock';

export const IS_API = DATA_SOURCE === 'api';
