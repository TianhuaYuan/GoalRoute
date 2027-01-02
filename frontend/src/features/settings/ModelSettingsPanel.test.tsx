import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModelSettingsDto } from '../../api/client';
import { ModelSettingsPanel } from './ModelSettingsPanel';

const mocks = vi.hoisted(() => ({
  getModelSettings: vi.fn(),
  saveModelSettings: vi.fn(),
  testModelConnection: vi.fn(),
  mode: 'api' as 'api' | 'mock',
}));

vi.mock('../../session', () => ({
  useDemoSession: () => ({ mode: mocks.mode }),
}));

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    getModelSettings: mocks.getModelSettings,
    saveModelSettings: mocks.saveModelSettings,
    testModelConnection: mocks.testModelConnection,
  };
});

beforeAll(() => {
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
  mocks.mode = 'api';
});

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

describe('ModelSettingsPanel', () => {
  it('演示模式下说明不可用，不请求后端', () => {
    mocks.mode = 'mock';
    render(<ModelSettingsPanel />);

    expect(screen.getByRole('heading', { name: '内置演示规划' })).toBeTruthy();
    expect(screen.queryByLabelText('API 密钥')).toBeNull();
    expect(screen.queryByRole('button', { name: '测试连接' })).toBeNull();
    expect(mocks.getModelSettings).not.toHaveBeenCalled();
  });

  it('加载后展示生效状态与密钥末四位', async () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);
    render(<ModelSettingsPanel />);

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
    render(<ModelSettingsPanel />);

    expect(await screen.findByText('密钥已失效，请重新填写。')).toBeTruthy();
  });

  it('表单校验拦截缺失的 Base URL、模型名与密钥', async () => {
    mocks.getModelSettings.mockResolvedValue(emptySettings);
    render(<ModelSettingsPanel />);
    await screen.findByLabelText('Base URL');

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(screen.getByText('填写 Base URL。')).toBeTruthy();
    expect(screen.getByText('填写模型名。')).toBeTruthy();
    expect(screen.getByText('填写 API 密钥。')).toBeTruthy();
    expect(mocks.saveModelSettings).not.toHaveBeenCalled();
  });

  it('保存成功后提示已生效并刷新当前状态', async () => {
    mocks.getModelSettings.mockResolvedValue(savedSettings);
    mocks.saveModelSettings.mockResolvedValue({
      ...savedSettings,
      modelName: 'gpt-4.1-mini',
    });

    render(<ModelSettingsPanel />);
    await screen.findByLabelText('Base URL');
    fireEvent.change(screen.getByLabelText('模型名'), { target: { value: 'gpt-4.1-mini' } });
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
    expect(screen.getByRole('heading', { name: 'gpt-4.1-mini' })).toBeTruthy();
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

    render(<ModelSettingsPanel />);
    await screen.findByLabelText('Base URL');
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));

    expect(await screen.findByText('连接失败：AUTH_FAILED')).toBeTruthy();
    expect(screen.getByText('认证失败（401/403），请检查 API Key 是否有效。')).toBeTruthy();
  });
});
