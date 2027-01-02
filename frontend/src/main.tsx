import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Toaster } from 'sonner';
import { AppRoutes } from './App';
import { TooltipProvider } from './components/ui/tooltip';
import { DemoSessionProvider } from './session';
import { ThemeModeProvider, useThemeMode } from './theme';
import './index.css';

dayjs.locale('zh-cn');

function ThemedRoot() {
  const { dark } = useThemeMode();
  return (
    <TooltipProvider delayDuration={250}>
      <DemoSessionProvider>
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
