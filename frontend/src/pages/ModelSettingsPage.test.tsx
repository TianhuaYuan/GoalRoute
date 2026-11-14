import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModelSettingsDto } from '../api/client';
import { StoreContext, type StoreApi } from '../store';
import { ModelSettingsPage } from './ModelSettingsPage';

const mocks = vi.hoisted(() => ({
  getModelSettings: vi.fn(),
  saveModelSettings: vi.fn(),
  testModelConnection: vi.fn(),
}));

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  return {
    ...actual,
    getModelSettings: mocks.getModelSettings,
    saveModelSettings: mocks.saveModelSettings,
    testModelConnection: mocks.testModelConnection,
  };
});

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
  if (!window.ResizeObserver) {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function makeStore(mode: 'mock' | 'api'): StoreApi {
  return { mode, loading: false, error: null } as unknown as StoreApi;
}

function renderPage(mode: 'mock' | 'api' = 'api') {
  return render(
    <StoreContext.Provider value={makeStore(mode)}>
      <MemoryRouter initialEntries={['/settings/model']}>
        <ModelSettingsPage />
      </MemoryRouter>
    </StoreContext.Provider>,
  );
}

const savedSettings: ModelSettingsDto = {
  provider: 'openai',
  baseUrl: 'https://api.example.com/v1',
  modelName: 'gpt-4o-mini',
  timeoutSeconds: 30,
  apiKeyConfigured: true,
  apiKeyState: 'database',
  apiKeyLast4: '1234',
  apiKeySource: 'database',
  sources: {
    provider: 'database',
    baseUrl: 'database',
    modelName: 'database',
    apiKey: 'database',
    timeoutSeconds: 'environment',
  },
  effective: 'openai',
  fallback: false,
  fallbackReason: null,
  networkEgress: true,
  envDefaults: {
    provider: 'mock',
    baseUrl: '',
    modelName: '',
    timeoutSeconds: 30,
    apiKeyConfigured: false,
  },
  updatedAt: '2026-11-14T08:00:00Z',
  updatedByUserId: 1,
};

const emptySettings: ModelSettingsDto = {
  ...savedSettings,
  baseUrl: '',
  modelName: '',
  apiKeyConfigured: false,
  apiKeyState: 'missing',
  apiKeyLast4: null,
  apiKeySource: 'default',
  effective: 'openai',
  fallback: true,
  fallbackReason: 'openai provider requires a base URL, a model name and an API key.',
  updatedAt: null,
  updatedByUserId: null,
};

describe('ModelSettingsPage', () => {
  it('Mock 数据源下说明不可用，不请求后端', () => {
    renderPage('mock');

    expect(screen.getByText('当前是 Mock 数据源，模型配置页不可用。')).toBeTruthy();
    expect(mocks.getModelSettings).not.toHaveBeenCalled();
  });

  it('加载后展示生效状态与密钥末四位', async () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);

    renderPage();

    expect(await screen.findByText('gpt-4o-mini')).toBeTruthy();
    expect(screen.getByText('••••1234')).toBeTruthy();
    expect(screen.getByText('会调用外部接口')).toBeTruthy();
    expect(screen.getAllByText('已保存 ••••1234，留空表示保持不变')).toHaveLength(1);
  });

  it('密钥无法解密时提示重新填写', async () => {
    mocks.getModelSettings.mockResolvedValue({
      ...savedSettings,
      apiKeyConfigured: false,
      apiKeyState: 'undecryptable',
      apiKeyLast4: null,
      fallback: true,
      fallbackReason: 'openai provider requires a base URL, a model name and an API key.',
    });

    renderPage();

    expect(await screen.findByText('密钥已失效，请重新填写。')).toBeTruthy();
  });

  it('表单校验拦截缺失的 Base URL、模型名与密钥', async () => {
    mocks.getModelSettings.mockResolvedValue(emptySettings);

    renderPage();
    await screen.findByLabelText('Base URL');

    fireEvent.click(screen.getByRole('button', { name: '保存并生效' }));

    expect(screen.getByText('请填写 Base URL。')).toBeTruthy();
    expect(screen.getByText('请填写模型名。')).toBeTruthy();
    expect(screen.getByText('请填写 API Key。')).toBeTruthy();
    expect(mocks.saveModelSettings).not.toHaveBeenCalled();
  });

  it('Base URL 协议不合法时拒绝保存', async () => {
    mocks.getModelSettings.mockResolvedValue(emptySettings);

    renderPage();
    await screen.findByLabelText('Base URL');
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'api.example.com' } });

    fireEvent.click(screen.getByRole('button', { name: '保存并生效' }));

    expect(screen.getByText('Base URL 需以 http:// 或 https:// 开头。')).toBeTruthy();
    expect(mocks.saveModelSettings).not.toHaveBeenCalled();
  });

  it('保存成功后提示已生效并刷新当前状态', async () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);
    mocks.saveModelSettings.mockResolvedValue({
      ...savedSettings,
      modelName: 'gpt-4.1-mini',
      baseUrl: 'https://api.example.com/v1',
    });

    renderPage();
    await screen.findByLabelText('Base URL');
    fireEvent.change(screen.getByLabelText('模型名'), { target: { value: 'gpt-4.1-mini' } });

    fireEvent.click(screen.getByRole('button', { name: '保存并生效' }));

    await waitFor(() => {
      expect(mocks.saveModelSettings).toHaveBeenCalledWith({
        provider: 'openai',
        baseUrl: 'https://api.example.com/v1',
        modelName: 'gpt-4.1-mini',
        timeoutSeconds: 30,
        apiKey: null,
        clearApiKey: false,
      });
    });
    expect(await screen.findByText('已保存并生效')).toBeTruthy();
    expect(screen.getByText('下一次生成将使用 gpt-4.1-mini。')).toBeTruthy();
    expect((screen.getByLabelText('API Key') as HTMLInputElement).value).toBe('');
  });

  it('测试连接失败时展示可读原因', async () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);
    mocks.testModelConnection.mockResolvedValue({
      ok: false,
      reasonCode: 'AUTH_FAILED',
      message: '认证失败（401/403），请检查 API Key 是否有效。',
      httpStatus: 401,
      latencyMs: 120,
      missingFields: null,
    });

    renderPage();
    await screen.findByLabelText('Base URL');

    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));

    expect(await screen.findByText('连接失败：AUTH_FAILED')).toBeTruthy();
    expect(screen.getByText('认证失败（401/403），请检查 API Key 是否有效。')).toBeTruthy();
  });
});
