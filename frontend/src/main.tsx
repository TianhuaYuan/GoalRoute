import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Toaster } from 'sonner';
import { TooltipProvider } from './components/ui/tooltip';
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
    <TooltipProvider delayDuration={250}>
      <DemoSessionProvider>
        <StoreProvider>
          <BrowserRouter>
            <AppRoutes />
            <Toaster
              theme={dark ? 'dark' : 'light'}
              position="bottom-right"
              offset={{ bottom: 88, right: 24 }}
              visibleToasts={3}
              richColors
              closeButton
              toastOptions={{ duration: 3200 }}
            />
          </BrowserRouter>
        </StoreProvider>
      </DemoSessionProvider>
    </TooltipProvider>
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
