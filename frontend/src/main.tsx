import { App as AntdApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Toaster } from 'sonner';
import { AppRoutes } from './App';
import { ApiStoreProvider } from './api/store';
import { DATA_SOURCE } from './data/source';
import { DemoStoreProvider } from './mock/store';
import { DemoSessionProvider } from './session';
import { buildTheme, ThemeModeProvider, useThemeMode } from './theme';
import './index.css';

dayjs.locale('zh-cn');

const StoreProvider = DATA_SOURCE === 'api' ? ApiStoreProvider : DemoStoreProvider;

function ThemedRoot() {
  const { dark } = useThemeMode();
  return (
    <ConfigProvider locale={zhCN} theme={buildTheme(dark)}>
      <AntdApp>
        <Toaster
          theme={dark ? 'dark' : 'light'}
          position="bottom-right"
          richColors
          closeButton
          toastOptions={{ duration: 3200 }}
        />
        <DemoSessionProvider>
          <StoreProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </StoreProvider>
        </DemoSessionProvider>
      </AntdApp>
    </ConfigProvider>
  );
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('缺少根节点');
}

createRoot(root).render(
  <StrictMode>
    <ThemeModeProvider>
      <ThemedRoot />
    </ThemeModeProvider>
  </StrictMode>,
);
