import { App as AntdApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { AppRoutes } from './App';
import { DemoStoreProvider } from './mock/store';
import { DemoSessionProvider } from './session';
import './index.css';

dayjs.locale('zh-cn');

const root = document.getElementById('root');
if (!root) {
  throw new Error('缺少根节点');
}

createRoot(root).render(
  <StrictMode>
    <ConfigProvider locale={zhCN}>
      <AntdApp>
        <DemoSessionProvider>
          <DemoStoreProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </DemoStoreProvider>
        </DemoSessionProvider>
      </AntdApp>
    </ConfigProvider>
  </StrictMode>,
);
