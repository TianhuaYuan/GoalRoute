import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router';
import { Toaster } from 'sonner';
import { AppRoutes } from './App';
import { ApiStoreProvider } from './api/store';
import { DATA_SOURCE } from './data/source';
import { DemoStoreProvider } from './mock/store';
import { DemoSessionProvider } from './session';
import { ThemeModeProvider, useThemeMode } from './theme';
import './index.css';
import './workspace.css';
import './studio.css';

dayjs.locale('zh-cn');

const StoreProvider = DATA_SOURCE === 'api' ? ApiStoreProvider : DemoStoreProvider;

function ThemedRoot() {
  const { dark } = useThemeMode();
  return (
    <>
      <DemoSessionProvider>
        <StoreProvider>
          <BrowserRouter>
            <AppRoutes />
            <AppToaster dark={dark} />
          </BrowserRouter>
        </StoreProvider>
      </DemoSessionProvider>
    </>
  );
}

/** `/v2` 自带跟随皮肤的 Toaster；同一页面只保留一个，否则每条提示会重复弹出两次。 */
function AppToaster({ dark }: { dark: boolean }) {
  const { pathname } = useLocation();
  if (pathname === '/v2' || pathname === '/v2/') return null;
  return (
    <Toaster
      theme={dark ? 'dark' : 'light'}
      position="bottom-right"
      /* 方案预览底部的确认条是 sticky 的（56–64px），toast 统一离底 72px，不压住主按钮。 */
      offset={{ bottom: 72 }}
      richColors
      closeButton
      toastOptions={{ duration: 3200 }}
    />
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
