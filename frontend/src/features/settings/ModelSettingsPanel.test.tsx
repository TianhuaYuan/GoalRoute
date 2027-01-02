import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModelSettingsDto } from '../../api/client';
import { MODEL_PRESETS, ModelSettingsPanel } from './ModelSettingsPanel';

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

    // 演示态支持浏览 8 枚国产/主流模型预设卡片，且默认高亮内置演示引擎「当前使用」
    expect(MODEL_PRESETS).toHaveLength(8);
    for (const preset of MODEL_PRESETS) {
      expect(screen.getByText(preset.name)).toBeTruthy();
    }
    const grid = screen.getByTestId('model-presets-grid');
    expect(grid.className).toContain('@[820px]:grid-cols-4');
    expect(grid.className).toContain('@[480px]:grid-cols-2');
    const demoCard = screen.getByText('内置演示引擎').closest('button');
    expect(demoCard?.getAttribute('data-effective')).toBe('true');
    expect(demoCard?.textContent).toContain('当前使用');
    expect(demoCard?.className).toContain('motion-safe:hover:-translate-y-[1px]');
    const countBadge = screen.getByTestId('preset-count-badge');
    expect(countBadge.className).toContain('whitespace-nowrap');
    expect(countBadge.className).toContain('shrink-0');

    fireEvent.click(screen.getByText('DeepSeek R1/V3'));
    expect(screen.getByTestId('demo-preset-preview').textContent).toContain('https://api.deepseek.com/v1');
    expect(screen.getByTestId('deepseek-variant-bar')).toBeTruthy();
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

  it('API 模式下渲染全部 8 枚国产/主流预设，点击 DeepSeek 与推理版快切自动回填并可测连', async () => {
    mocks.getModelSettings.mockResolvedValue(emptySettings);
    mocks.testModelConnection.mockResolvedValue({
      ok: true,
      reasonCode: 'OK',
      message: '模型响应正常。',
      httpStatus: 200,
      latencyMs: 84,
      missingFields: null,
    });

    render(<ModelSettingsPanel />);
    const baseUrlInput = (await screen.findByLabelText('Base URL')) as HTMLInputElement;
    const modelNameInput = screen.getByLabelText('模型名') as HTMLInputElement;
    const apiKeyInput = screen.getByLabelText('API 密钥') as HTMLInputElement;

    // 全部 8 枚预设均完整渲染
    for (const preset of MODEL_PRESETS) {
      expect(screen.getByText(preset.name)).toBeTruthy();
      expect(screen.getByText(preset.tag)).toBeTruthy();
    }

    // 点击 DeepSeek R1/V3
    fireEvent.click(screen.getByText('DeepSeek R1/V3'));
    expect(baseUrlInput.value).toBe('https://api.deepseek.com/v1');
    expect(modelNameInput.value).toBe('deepseek-chat');
    expect(screen.getByText(/填入 API 密钥后即可点击测试连接或保存/)).toBeTruthy();

    // 快切至推理版 deepseek-reasoner
    fireEvent.click(screen.getByRole('button', { name: /R1 深度推理/ }));
    expect(modelNameInput.value).toBe('deepseek-reasoner');

    // 填写占位凭据并测试连接
    const demoPlaceholder = 'demo-placeholder';
    fireEvent.change(apiKeyInput, { target: { value: demoPlaceholder } });
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));

    await waitFor(() => {
      expect(mocks.testModelConnection).toHaveBeenCalledWith({
        provider: 'openai',
        baseUrl: 'https://api.deepseek.com/v1',
        modelName: 'deepseek-reasoner',
        timeoutSeconds: 30,
        apiKey: demoPlaceholder,
      });
    });
    expect(await screen.findByText('连接成功（84 ms）')).toBeTruthy();

    // 不破坏手动修改任意字段的能力
    fireEvent.change(modelNameInput, { target: { value: 'deepseek-v3-custom' } });
    expect(modelNameInput.value).toBe('deepseek-v3-custom');
  });

  it('API 模式下点击通义千问、本地 Ollama 与内置演示引擎自动回填并支持直接保存', async () => {
    mocks.getModelSettings.mockResolvedValue(emptySettings);
    mocks.saveModelSettings.mockResolvedValue({
      ...savedSettings,
      provider: 'openai',
      baseUrl: 'http://localhost:11434/v1',
      modelName: 'qwen2.5:14b',
      apiKeyLast4: 'lama',
    });

    render(<ModelSettingsPanel />);
    const baseUrlInput = (await screen.findByLabelText('Base URL')) as HTMLInputElement;
    const modelNameInput = screen.getByLabelText('模型名') as HTMLInputElement;
    const apiKeyInput = screen.getByLabelText('API 密钥') as HTMLInputElement;

    // 1. 点击阿里云通义千问 Qwen
    fireEvent.click(screen.getByText('阿里云通义千问 Qwen'));
    expect(baseUrlInput.value).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1');
    expect(modelNameInput.value).toBe('qwen-plus');

    // 2. 点击本地 Ollama（自动回填地址、模型与本地占位凭据，可直接保存）
    const localPlaceholder = 'ollama';
    fireEvent.click(screen.getByText('本地 Ollama'));
    expect(baseUrlInput.value).toBe('http://localhost:11434/v1');
    expect(modelNameInput.value).toBe('qwen2.5:14b');
    expect(apiKeyInput.value).toBe(localPlaceholder);

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(mocks.saveModelSettings).toHaveBeenCalledWith({
        provider: 'openai',
        baseUrl: 'http://localhost:11434/v1',
        modelName: 'qwen2.5:14b',
        timeoutSeconds: 30,
        apiKey: localPlaceholder,
        clearApiKey: false,
      });
    });

    // 3. 点击内置演示引擎，自动切换为 mock 并清空外部字段
    mocks.saveModelSettings.mockResolvedValue({
      ...savedSettings,
      provider: 'mock',
      baseUrl: '',
      modelName: '',
      effective: 'deterministic',
      fallback: false,
      networkEgress: false,
    });
    fireEvent.click(screen.getByText('内置演示引擎'));
    expect(baseUrlInput.value).toBe('');
    expect(modelNameInput.value).toBe('');
    expect(baseUrlInput.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(mocks.saveModelSettings).toHaveBeenLastCalledWith({
        provider: 'mock',
        baseUrl: '',
        modelName: '',
        timeoutSeconds: 30,
        apiKey: null,
        clearApiKey: false,
      });
    });
  });
});
