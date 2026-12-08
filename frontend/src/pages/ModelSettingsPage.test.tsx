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
  it('从对话进入时提供返回原会话的入口', async () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);
    render(<StoreContext.Provider value={makeStore('api')}>
      <MemoryRouter initialEntries={[{ pathname: '/settings/model', state: { returnTo: '/goals/g1/sessions?session=s1' } }]}>
        <ModelSettingsPage />
      </MemoryRouter>
    </StoreContext.Provider>);
    expect(screen.getByRole('link', { name: '返回原对话' }).getAttribute('href')).toBe('/goals/g1/sessions?session=s1');
    expect(await screen.findByText('本地规则可生成规划；聊天回复需要配置可用的模型服务。')).toBeTruthy();
  });
  it('允许返回尚未创建的新对话', () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);
    render(<StoreContext.Provider value={makeStore('api')}>
      <MemoryRouter initialEntries={[{ pathname: '/settings/model', state: { returnTo: '/goals/g1/sessions?new=1' } }]}>
        <ModelSettingsPage />
      </MemoryRouter>
    </StoreContext.Provider>);
    expect(screen.getByRole('link', { name: '返回原对话' }).getAttribute('href')).toBe('/goals/g1/sessions?new=1');
  });
  it('不接受站外地址作为返回对话入口', () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);
    render(<StoreContext.Provider value={makeStore('api')}>
      <MemoryRouter initialEntries={[{ pathname: '/settings/model', state: { returnTo: 'https://example.com' } }]}>
        <ModelSettingsPage />
      </MemoryRouter>
    </StoreContext.Provider>);
    expect(screen.queryByRole('link', { name: '返回原对话' })).toBeNull();
  });
  it('演示模式下说明不可用，不请求后端', () => {
    renderPage('mock');

    expect(screen.getByRole('heading', { name: '内置演示规划' })).toBeTruthy();
    expect(screen.queryByLabelText('API 密钥')).toBeNull();
    expect(screen.queryByRole('button', { name: '测试连接' })).toBeNull();
    expect(mocks.getModelSettings).not.toHaveBeenCalled();
  });

  it('加载后展示生效状态与密钥末四位', async () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);

    renderPage();

    expect(await screen.findByText('gpt-4o-mini')).toBeTruthy();
    expect(screen.getByText('••••1234')).toBeTruthy();
    expect(screen.getByText('需要')).toBeTruthy();
    expect(screen.getAllByText('已保存 ••••1234，留空不修改')).toHaveLength(1);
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

  it('本地规则规划的连接检查显示无需联网', async () => {
    mocks.getModelSettings.mockResolvedValue({ ...savedSettings, provider: 'mock', effective: 'deterministic' });
    mocks.testModelConnection.mockResolvedValue({
      ok: false, reasonCode: 'NOT_APPLICABLE', message: '本地规划可直接使用。', latencyMs: 0,
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: '测试连接' }));
    expect(await screen.findByText('本地规划无需网络连接')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mocks.saveModelSettings).not.toHaveBeenCalled();
  });

  it('表单校验拦截缺失的 Base URL、模型名与密钥', async () => {
    mocks.getModelSettings.mockResolvedValue(emptySettings);

    renderPage();
    await screen.findByLabelText('Base URL');

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(screen.getByText('填写 Base URL。')).toBeTruthy();
    expect(screen.getByText('填写模型名。')).toBeTruthy();
    expect(screen.getByText('填写 API 密钥。')).toBeTruthy();
    expect(mocks.saveModelSettings).not.toHaveBeenCalled();
  });

  it('Base URL 协议不合法时拒绝保存', async () => {
    mocks.getModelSettings.mockResolvedValue(emptySettings);

    renderPage();
    await screen.findByLabelText('Base URL');
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'api.example.com' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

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
    expect(screen.getByRole('heading', { name: 'gpt-4o-mini' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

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
    expect(screen.getByRole('heading', { name: 'gpt-4.1-mini' })).toBeTruthy();
    expect((screen.getByLabelText('API 密钥') as HTMLInputElement).value).toBe('');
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
