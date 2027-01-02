import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Cable,
  Check,
  Cloud,
  Compass,
  Cpu,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  RefreshCw,
  Settings2,
  Sparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import * as api from '../../api/client';
import { messageOf, type ConnectionTestDto, type ModelSettingsDto } from '../../api/client';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { cn } from '../../lib/utils';
import { useDemoSession } from '../../session';
import { formatTimestamp } from '../../utils/format';

export type ModelPresetId =
  | 'deepseek'
  | 'qwen'
  | 'kimi'
  | 'glm'
  | 'siliconflow'
  | 'ollama'
  | 'openai'
  | 'builtin-demo';

export interface ModelPreset {
  id: ModelPresetId;
  name: string;
  tag: string;
  provider: 'openai' | 'mock';
  baseUrl: string;
  modelName: string;
  altModelName?: string;
  altModelHint?: string;
  requiresApiKey: boolean;
  defaultLocalKey?: string;
  description: string;
  hostHint: string;
  icon: LucideIcon;
}

export const MODEL_PRESETS: readonly ModelPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek R1/V3',
    tag: '高性价比推理',
    provider: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    modelName: 'deepseek-chat',
    altModelName: 'deepseek-reasoner',
    altModelHint: '可切 deepseek-reasoner',
    requiresApiKey: true,
    description: '日常拆解与深度推演兼顾',
    hostHint: 'api.deepseek.com',
    icon: Sparkles,
  },
  {
    id: 'qwen',
    name: '阿里云通义千问 Qwen',
    tag: '中文综合主力',
    provider: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    modelName: 'qwen-plus',
    requiresApiKey: true,
    description: '中文理解稳健，综合排期首选',
    hostHint: 'dashscope.aliyuncs.com',
    icon: Cloud,
  },
  {
    id: 'kimi',
    name: 'Moonshot Kimi',
    tag: '长文规划擅长',
    provider: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    modelName: 'moonshot-v1-8k',
    requiresApiKey: true,
    description: '长文档与课程大纲梳理清晰',
    hostHint: 'api.moonshot.cn',
    icon: Compass,
  },
  {
    id: 'glm',
    name: '智谱 GLM',
    tag: '国产稳健直连',
    provider: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    modelName: 'glm-4-plus',
    requiresApiKey: true,
    description: '国内低延迟直连，输出稳定',
    hostHint: 'open.bigmodel.cn',
    icon: Layers,
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    tag: '聚合高速节点',
    provider: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    modelName: 'deepseek-ai/DeepSeek-V3',
    requiresApiKey: true,
    description: '一站聚合多款热门开源模型',
    hostHint: 'api.siliconflow.cn',
    icon: Zap,
  },
  {
    id: 'ollama',
    name: '本地 Ollama',
    tag: '离线隐私零费用',
    provider: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    modelName: 'qwen2.5:14b',
    requiresApiKey: false,
    defaultLocalKey: 'ollama',
    description: '纯本机运行，数据不出设备',
    hostHint: 'localhost:11434',
    icon: HardDrive,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    tag: '国际标准接口',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    modelName: 'gpt-4o-mini',
    requiresApiKey: true,
    description: '标准兼容协议，多语言均衡',
    hostHint: 'api.openai.com',
    icon: Globe,
  },
  {
    id: 'builtin-demo',
    name: '内置演示引擎',
    tag: '免密钥立即可用',
    provider: 'mock',
    baseUrl: '',
    modelName: '',
    requiresApiKey: false,
    description: '本地规则即时排期，无需联网',
    hostHint: '内置本地引擎',
    icon: Cpu,
  },
] as const;

const PROVIDER_OPTIONS = [
  { value: 'mock', label: '本地规则规划' },
  { value: 'openai', label: 'OpenAI 兼容接口' },
];

const SOURCE_LABEL: Record<string, string> = {
  database: '数据库',
  environment: '环境变量',
  default: '默认值',
};

const KEY_STATE_LABEL: Record<string, string> = {
  database: '已保存',
  environment: '来自环境变量',
  missing: '未配置',
  undecryptable: '已失效',
};

interface FormState {
  provider: string;
  baseUrl: string;
  modelName: string;
  timeoutSeconds: string;
  apiKey: string;
}

interface Notice {
  tone: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

const EMPTY_FORM: FormState = {
  provider: 'mock',
  baseUrl: '',
  modelName: '',
  timeoutSeconds: '30',
  apiKey: '',
};

function formFrom(settings: ModelSettingsDto): FormState {
  return {
    provider: settings.provider === 'openai' ? 'openai' : 'mock',
    baseUrl: settings.baseUrl,
    modelName: settings.modelName,
    timeoutSeconds: String(settings.timeoutSeconds),
    apiKey: '',
  };
}

function matchPresetId(form: FormState): ModelPresetId | null {
  if (form.provider === 'mock') return 'builtin-demo';
  const normalized = form.baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  if (!normalized) return null;
  if (normalized.includes('api.deepseek.com')) return 'deepseek';
  if (normalized.includes('dashscope.aliyuncs.com')) return 'qwen';
  if (normalized.includes('api.moonshot.cn')) return 'kimi';
  if (normalized.includes('open.bigmodel.cn')) return 'glm';
  if (normalized.includes('api.siliconflow.cn')) return 'siliconflow';
  if (normalized.includes('localhost:11434') || normalized.includes('127.0.0.1:11434')) {
    return 'ollama';
  }
  if (normalized.includes('api.openai.com')) return 'openai';
  return null;
}

function validateForm(
  form: FormState,
  settings: ModelSettingsDto | null,
  clearKey: boolean,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const timeout = Number(form.timeoutSeconds);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 120) {
    errors.timeoutSeconds = '超时需为 1–120 之间的整数秒。';
  }
  if (form.provider === 'openai') {
    const baseUrl = form.baseUrl.trim();
    if (!baseUrl) errors.baseUrl = '填写 Base URL。';
    else if (!/^https?:\/\//i.test(baseUrl)) {
      errors.baseUrl = 'Base URL 需以 http:// 或 https:// 开头。';
    }
    if (!form.modelName.trim()) errors.modelName = '填写模型名。';
    const reusableKey = clearKey
      ? settings?.envDefaults.apiKeyConfigured
      : settings?.apiKeyConfigured && settings.apiKeyState !== 'undecryptable';
    if (!form.apiKey.trim() && !reusableKey) errors.apiKey = '填写 API 密钥。';
  }
  return errors;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-[13.5px]">
      <dt className="text-[var(--gr-text-muted)]">{label}</dt>
      <dd className="m-0 font-medium text-[var(--gr-text)] tabular-nums">{children}</dd>
    </div>
  );
}

interface PresetGridProps {
  activePresetId: ModelPresetId | null;
  effectivePresetId: ModelPresetId | null;
  activeModelName: string;
  isDemoMode: boolean;
  disabled?: boolean;
  onSelectPreset: (preset: ModelPreset) => void;
  onSelectDeepSeekVariant: (modelName: 'deepseek-chat' | 'deepseek-reasoner') => void;
}

function ModelPresetGrid({
  activePresetId,
  effectivePresetId,
  activeModelName,
  isDemoMode,
  disabled = false,
  onSelectPreset,
  onSelectDeepSeekVariant,
}: PresetGridProps) {
  const selectedPreset = useMemo(
    () => MODEL_PRESETS.find((item) => item.id === activePresetId) ?? null,
    [activePresetId],
  );

  return (
    <section
      aria-label="国产与主流模型一键预设"
      className="@container gr-v2-card space-y-4 rounded-[var(--gr-r-card)] p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="m-0 flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
            <Sparkles
              className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>国产与主流模型一键预设</span>
          </h3>
          <p className="m-0 text-[13.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
            {isDemoMode
              ? '浏览 8 套常用模型接入参数；切换至联网服务模式后点击卡片即可自动回填表单。'
              : '点击卡片自动填入兼容接口与推荐模型，依然支持在下方表单手动微调任意字段。'}
          </p>
        </div>
        <span
          data-testid="preset-count-badge"
          className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-text-secondary)] tabular-nums"
        >
          {isDemoMode ? '8 套预设预览' : '8 套一键预设'}
        </span>
      </div>

      {/* Responsive 4x2 above-the-fold grid on wide settings view; gracefully collapses to 2x4 when 380px copilot opens */}
      <div
        data-testid="model-presets-grid"
        className="grid grid-cols-1 gap-3 @[480px]:grid-cols-2 @[820px]:grid-cols-4"
      >
        {MODEL_PRESETS.map((preset) => {
          const isSelected = activePresetId === preset.id;
          const isEffective = effectivePresetId === preset.id;
          const isHighlighted = isSelected || isEffective;
          const Icon = preset.icon;

          const statusLabel = isEffective
            ? '当前使用'
            : isSelected
              ? isDemoMode
                ? '预览中'
                : '已选'
              : null;

          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              data-preset-id={preset.id}
              data-effective={isEffective ? 'true' : 'false'}
              onClick={() => onSelectPreset(preset)}
              className={cn(
                'group relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-[var(--gr-r-card)] border p-3.5 text-left transition-[transform,border-color,background-color,box-shadow] duration-150 ease-[var(--gr-ease-breath)]',
                'motion-safe:hover:-translate-y-[1px] motion-reduce:hover:translate-y-0',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]',
                'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0',
                isSelected
                  ? 'border-[var(--gr-accent-border)] bg-[var(--gr-nav-active)] hover:border-[var(--gr-accent)]'
                  : isEffective
                    ? 'border-[var(--gr-accent-border)] bg-[var(--bg-surface)] hover:border-[var(--gr-accent)]'
                    : 'border-[var(--gr-border)] bg-[var(--bg-elevated)] hover:border-[var(--gr-accent-border)] hover:bg-[var(--gr-surface-hover)] hover:shadow-[var(--gr-shadow-control)]',
              )}
              style={
                isHighlighted
                  ? {
                      boxShadow: 'inset 0 1px 0 var(--gr-accent), var(--gr-shadow-card)',
                    }
                  : undefined
              }
            >
              {/* Top 1px warm amber / terracotta micro-highlight on active or selected preset */}
              {isHighlighted && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px]"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent 0%, var(--gr-accent) 20%, var(--gr-accent) 80%, transparent 100%)',
                  }}
                />
              )}

              {/* Row 1: Icon + Preset Name */}
              <div className="flex items-center gap-2">
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0 transition-colors',
                    isHighlighted
                      ? 'text-[var(--gr-accent-text)]'
                      : 'text-[var(--gr-text-secondary)] group-hover:text-[var(--gr-text)]',
                  )}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate text-[14px] font-semibold leading-snug text-[var(--gr-text)]">
                  {preset.name}
                </span>
              </div>

              {/* Row 2: Positioning Tag + Current/Selected Status Pill */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span
                  className={cn(
                    'inline-flex items-center rounded-[var(--gr-r-xs)] px-2 py-0.5 text-[13px] font-medium leading-5',
                    isHighlighted
                      ? 'bg-[var(--gr-accent-soft)] text-[var(--gr-accent-text)]'
                      : 'bg-[var(--bg-surface)] text-[var(--gr-text-secondary)]',
                  )}
                >
                  {preset.tag}
                </span>
                {statusLabel && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--gr-accent-text)]">
                    {isEffective && (
                      <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                    )}
                    <span>{statusLabel}</span>
                  </span>
                )}
              </div>

              {/* Row 3: Concise model identifier */}
              <p className="m-0 truncate font-mono text-[13px] text-[var(--gr-text-muted)]">
                {preset.modelName ? `默认：${preset.modelName}` : '本地规则 · 免配置'}
              </p>

              {/* Row 4: Concise positioning copy */}
              <p className="m-0 text-[13px] leading-[1.5] text-[var(--gr-text-secondary)]">
                {preset.description}
                {preset.altModelHint ? `（${preset.altModelHint}）` : ''}
              </p>
            </button>
          );
        })}
      </div>

      {/* DeepSeek V3 / R1 reasoning variant quick-switch */}
      {activePresetId === 'deepseek' && (
        <div
          data-testid="deepseek-variant-bar"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-control)] border border-[var(--gr-accent-border)] bg-[var(--bg-elevated)] px-4 py-3"
        >
          <span className="text-[13px] font-medium text-[var(--gr-text-secondary)]">
            DeepSeek 模型版本快切
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { model: 'deepseek-chat', label: 'V3 对话主力 · deepseek-chat' },
                { model: 'deepseek-reasoner', label: 'R1 深度推理 · deepseek-reasoner' },
              ] as const
            ).map((variant) => {
              const active = activeModelName === variant.model;
              return (
                <button
                  key={variant.model}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => onSelectDeepSeekVariant(variant.model)}
                  className={cn(
                    'rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13px] font-medium transition-colors',
                    active
                      ? 'border-[var(--gr-accent-border)] bg-[var(--gr-accent-soft)] text-[var(--gr-accent-text)]'
                      : 'border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]',
                  )}
                >
                  {variant.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Demo mode read-only preview bar for the selected preset */}
      {isDemoMode && selectedPreset && (
        <div
          data-testid="demo-preset-preview"
          className="rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-4 py-3 text-[13.5px] leading-[1.6]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--gr-text)]">
              {selectedPreset.id === 'builtin-demo'
                ? `当前使用：${selectedPreset.name}`
                : `当前预览：${selectedPreset.name}`}
            </span>
            <span className="text-[13px] text-[var(--gr-text-secondary)]">
              {selectedPreset.requiresApiKey ? '联网模式下需填写 API 密钥' : '免云端 API 密钥'}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[13px] text-[var(--gr-text-muted)]">
            <span>接口：{selectedPreset.baseUrl || '内置本地规则引擎'}</span>
            <span>
              模型：
              {selectedPreset.id === 'deepseek'
                ? activeModelName || selectedPreset.modelName
                : selectedPreset.modelName || '本地规划引擎'}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

export function ModelSettingsPanel() {
  const { mode } = useDemoSession();
  const [settings, setSettings] = useState<ModelSettingsDto | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [presetHint, setPresetHint] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestDto | null>(null);
  const [clearKey, setClearKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  // Demo mode preview state
  const [demoPreviewId, setDemoPreviewId] = useState<ModelPresetId>('builtin-demo');
  const [demoDeepSeekModel, setDemoDeepSeekModel] = useState<'deepseek-chat' | 'deepseek-reasoner'>(
    'deepseek-chat',
  );

  const apiKeyInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    if (mode !== 'api') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getModelSettings();
      setTestResult(null);
      setFieldErrors({});
      setSettings(data);
      setForm(formFrom(data));
      setClearKey(false);
      setNotice(null);
      setPresetHint(null);
    } catch (error) {
      setSettings(null);
      setNotice({ tone: 'error', title: '读取模型配置失败', description: messageOf(error) });
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void load();
  }, [load]);

  function patchForm(patch: Partial<FormState>) {
    setTestResult(null);
    setNotice(null);
    setForm((current) => ({ ...current, ...patch }));
    setFieldErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key];
      return next;
    });
  }

  function handleSelectPreset(preset: ModelPreset) {
    if (mode !== 'api') {
      setDemoPreviewId(preset.id);
      if (preset.id === 'deepseek') {
        setDemoDeepSeekModel('deepseek-chat');
      }
      return;
    }

    const reusableKey = clearKey
      ? settings?.envDefaults.apiKeyConfigured
      : settings?.apiKeyConfigured && settings.apiKeyState !== 'undecryptable';

    const nextApiKey =
      preset.id === 'ollama'
        ? form.apiKey.trim() || (!reusableKey ? (preset.defaultLocalKey ?? 'ollama') : '')
        : form.apiKey === 'ollama'
          ? ''
          : form.apiKey;

    patchForm({
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      modelName: preset.modelName,
      apiKey: nextApiKey,
    });

    if (preset.provider === 'mock') {
      setPresetHint('已切换为内置演示引擎，免密钥立即可用，点击保存即可生效。');
      return;
    }

    if (preset.id === 'ollama') {
      setPresetHint(
        reusableKey
          ? '已填入本地 Ollama 地址与推荐模型，确认本机 Ollama 服务已启动后即可测试连接或保存。'
          : '已填入本地 Ollama 地址与推荐模型，并预填本地访问凭据，启动本机服务后即可测试连接或保存。',
      );
      return;
    }

    if (!nextApiKey.trim() && !reusableKey) {
      setPresetHint(`已填入「${preset.name}」接口与默认模型，填入 API 密钥后即可点击测试连接或保存。`);
      requestAnimationFrame(() => {
        apiKeyInputRef.current?.focus();
      });
    } else {
      setPresetHint(
        `已填入「${preset.name}」接口与默认模型，可直接点击测试连接或保存，也可在下方更换 API 密钥。`,
      );
    }
  }

  function handleSelectDeepSeekVariant(modelName: 'deepseek-chat' | 'deepseek-reasoner') {
    if (mode !== 'api') {
      setDemoDeepSeekModel(modelName);
      return;
    }
    patchForm({
      provider: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      modelName,
    });
    setPresetHint(
      modelName === 'deepseek-reasoner'
        ? '已切换为 DeepSeek 深度推理版（deepseek-reasoner），填入 API 密钥后即可测试连接或保存。'
        : '已切换为 DeepSeek 对话主力版（deepseek-chat），填入 API 密钥后即可测试连接或保存。',
    );
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    const errors = validateForm(form, settings, clearKey);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setNotice({ tone: 'error', title: '请先修正表单', description: '标红字段需要补齐后才能保存。' });
      return;
    }
    setSaving(true);
    setNotice(null);
    setTestResult(null);
    try {
      const next = await api.saveModelSettings({
        provider: form.provider,
        baseUrl: form.baseUrl.trim(),
        modelName: form.modelName.trim(),
        timeoutSeconds: Number(form.timeoutSeconds),
        apiKey: form.apiKey.trim() ? form.apiKey.trim() : null,
        clearApiKey: clearKey && !form.apiKey.trim(),
      });
      setSettings(next);
      setForm(formFrom(next));
      setClearKey(false);
      setPresetHint(null);
      setNotice({
        tone: 'success',
        title: '已保存并生效',
        description:
          next.effective === 'openai' && !next.fallback
            ? `下一次生成将使用 ${next.modelName || '新模型'}。`
            : '下一次生成将使用本地规则规划。',
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('goalroute:data-mutated'));
      }
    } catch (error) {
      setNotice({ tone: 'error', title: '保存失败', description: messageOf(error) });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await api.testModelConnection({
        provider: form.provider,
        baseUrl: form.baseUrl.trim(),
        modelName: form.modelName.trim(),
        timeoutSeconds: Number(form.timeoutSeconds) || undefined,
        apiKey: form.apiKey.trim() ? form.apiKey.trim() : null,
      });
      setTestResult(result);
    } catch (error) {
      setTestResult({
        ok: false,
        reasonCode: 'NETWORK_ERROR',
        message: messageOf(error),
        httpStatus: null,
        latencyMs: 0,
        missingFields: null,
      });
    } finally {
      setTesting(false);
    }
  }

  const activePresetId = useMemo(
    () => (mode === 'api' ? matchPresetId(form) : demoPreviewId),
    [mode, form, demoPreviewId],
  );

  const effectivePresetId = useMemo<ModelPresetId | null>(() => {
    if (mode !== 'api') return 'builtin-demo';
    if (!settings) return null;
    if (settings.fallback || settings.effective !== 'openai') return 'builtin-demo';
    return matchPresetId(formFrom(settings));
  }, [mode, settings]);

  const undecryptable = settings?.apiKeyState === 'undecryptable';
  const keyHint =
    settings?.apiKeyState === 'environment'
      ? '使用环境变量中的密钥，留空可继续使用。'
      : settings?.apiKeyConfigured
        ? `已保存 ••••${settings.apiKeyLast4 ?? '****'}，留空不修改`
        : undecryptable
          ? '已保存的密钥无法解密，请重新填写'
          : '尚未配置 API 密钥';

  if (mode !== 'api') {
    return (
      <div className="space-y-4">
        <ModelPresetGrid
          activePresetId={demoPreviewId}
          effectivePresetId="builtin-demo"
          activeModelName={demoDeepSeekModel}
          isDemoMode
          onSelectPreset={handleSelectPreset}
          onSelectDeepSeekVariant={handleSelectDeepSeekVariant}
        />

        <section
          className="gr-v2-card space-y-3 rounded-[var(--gr-r-card)] p-5 sm:p-6"
          aria-labelledby="demo-model"
        >
          <div className="flex items-center gap-2 text-[15.5px] font-semibold text-[var(--gr-text)]">
            <Cpu className="h-4 w-4 text-[var(--gr-accent-text)]" strokeWidth={1.5} aria-hidden="true" />
            <h2 id="demo-model" className="m-0 text-[15.5px] font-semibold">
              内置演示规划
            </h2>
          </div>
          <p className="m-0 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
            当前演示方案在浏览器本地即时生成，无需填写 API 密钥。切换至联网服务模式后，可点击上方任一模型预设一键填表并测试连接。
          </p>
          <dl className="m-0 divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)] pt-1">
            <Fact label="规划来源">本地演示规则</Fact>
            <Fact label="外部模型连接">未启用</Fact>
          </dl>
        </section>
      </div>
    );
  }

  const busy = saving || testing || loading;

  function inputRow(
    key: 'baseUrl' | 'modelName' | 'apiKey' | 'timeoutSeconds',
    label: string,
    hint?: string,
  ) {
    const id = 'model-' + key;
    const error = fieldErrors[key];
    const password = key === 'apiKey';
    const timeout = key === 'timeoutSeconds';
    return (
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-[13.5px] font-medium text-[var(--gr-text)]">
          {label}
        </label>
        <Input
          ref={password ? apiKeyInputRef : undefined}
          id={id}
          type={timeout ? 'number' : password ? 'password' : 'text'}
          min={timeout ? 1 : undefined}
          max={timeout ? 120 : undefined}
          value={form[key]}
          disabled={!timeout && form.provider !== 'openai'}
          autoComplete={password ? 'new-password' : 'off'}
          aria-invalid={!!error}
          aria-describedby={
            [hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined
          }
          className="h-10 text-[14.5px]"
          onChange={(event) => patchForm({ [key]: event.target.value })}
        />
        {hint && (
          <p className="m-0 text-[13px] leading-[1.5] text-[var(--gr-text-muted)]" id={id + '-hint'}>
            {hint}
          </p>
        )}
        {error && (
          <p className="m-0 text-[13px] leading-[1.5] text-destructive" role="alert" id={id + '-error'}>
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ModelPresetGrid
        activePresetId={activePresetId}
        effectivePresetId={effectivePresetId}
        activeModelName={form.modelName}
        isDemoMode={false}
        disabled={busy || !settings}
        onSelectPreset={handleSelectPreset}
        onSelectDeepSeekVariant={handleSelectDeepSeekVariant}
      />

      <section
        className="@container gr-v2-card space-y-5 rounded-[var(--gr-r-card)] p-5 sm:p-6"
        aria-label="运行期模型配置"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="m-0 flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              <Settings2
                className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>模型服务与访问凭据</span>
            </h2>
            <p className="m-0 text-[13.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
              本地规则可即时生成排期；深度对话与智能拆解可接入上方任意兼容模型服务。
            </p>
          </div>
          {settings && (
            <Button
              type="button"
              variant="outline"
              size="default"
              className="h-9 shrink-0 whitespace-nowrap px-3.5 text-[13.5px]"
              disabled={busy}
              onClick={() => void load()}
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>刷新配置</span>
            </Button>
          )}
        </div>

        {presetHint && <Alert tone="info" title={presetHint} />}
        {notice && <Alert tone={notice.tone} title={notice.title} description={notice.description} />}
        {testResult && (
          <Alert
            tone={
              testResult.reasonCode === 'NOT_APPLICABLE'
                ? 'info'
                : testResult.ok
                  ? 'success'
                  : 'error'
            }
            title={
              testResult.reasonCode === 'NOT_APPLICABLE'
                ? '本地规划无需网络连接'
                : testResult.ok
                  ? `连接成功（${testResult.latencyMs} ms）`
                  : `连接失败：${testResult.reasonCode}`
            }
            description={testResult.message}
          />
        )}

        {loading ? (
          <p role="status" className="text-[13.5px] text-[var(--gr-text-muted)]">
            正在读取配置…
          </p>
        ) : !settings ? (
          <Button
            variant="outline"
            size="default"
            className="h-9 px-3.5 text-[13.5px]"
            onClick={() => void load()}
          >
            重新读取配置
          </Button>
        ) : (
          <div className="grid gap-6 @[620px]:grid-cols-[minmax(0,1fr)_256px]">
            <form onSubmit={handleSave} noValidate>
              <fieldset className="m-0 grid gap-4 border-0 p-0" disabled={busy}>
                <div className="grid gap-1.5">
                  <label
                    htmlFor="model-provider"
                    className="text-[13.5px] font-medium text-[var(--gr-text)]"
                  >
                    服务商
                  </label>
                  <Select
                    id="model-provider"
                    value={form.provider}
                    options={PROVIDER_OPTIONS}
                    disabled={busy}
                    className="h-10 text-[14px]"
                    onChange={(value) => patchForm({ provider: value })}
                  />
                </div>
                {inputRow('baseUrl', 'Base URL', '填写服务商提供的兼容接口地址。')}
                {inputRow('modelName', '模型名')}
                {inputRow('timeoutSeconds', '超时（秒）', '单次请求可等待 1–120 秒。')}

                <div className="space-y-3 border-t border-[var(--gr-border)] pt-4">
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--gr-text)]">
                    <KeyRound
                      className="h-4 w-4 text-[var(--gr-accent-text)]"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span>访问凭据</span>
                  </div>
                  {undecryptable && <Alert tone="warning" title="密钥已失效，请重新填写。" />}
                  {inputRow('apiKey', 'API 密钥', keyHint)}
                  {(settings.apiKeyState === 'database' || undecryptable) && (
                    <label className="flex items-center gap-2.5 text-[13.5px] text-[var(--gr-text-secondary)]">
                      <Checkbox
                        checked={clearKey}
                        disabled={Boolean(form.apiKey.trim())}
                        onCheckedChange={(checked) => {
                          setClearKey(checked === true);
                          setTestResult(null);
                        }}
                      />
                      <span>保存时清除已存密钥，恢复环境默认值</span>
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5 pt-1">
                  <Button type="submit" size="default" className="h-9 px-4 text-[13.5px]">
                    {saving ? '保存中…' : '保存'}
                  </Button>
                  <Button
                    variant="outline"
                    size="default"
                    className="h-9 px-3.5 text-[13.5px]"
                    type="button"
                    disabled={clearKey && !form.apiKey.trim()}
                    onClick={() => void handleTest()}
                  >
                    <Cable className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>{testing ? '测试中…' : '测试连接'}</span>
                  </Button>
                </div>
              </fieldset>
            </form>

            <aside
              className="space-y-2.5 self-start rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-4"
              aria-label="生效配置"
            >
              <div className="space-y-1 border-b border-[var(--gr-border)] pb-3">
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-muted)]">
                  <Cpu
                    className="h-4 w-4 text-[var(--gr-accent-text)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>生效配置</span>
                </div>
                <h3 className="m-0 break-all text-[15px] font-semibold text-[var(--gr-text)]">
                  {settings.fallback || settings.effective !== 'openai'
                    ? '本地规则规划'
                    : settings.modelName}
                </h3>
                <p className="m-0 text-[13px] text-[var(--gr-text-secondary)]">
                  {settings.fallback
                    ? '当前使用本地回退方案'
                    : PROVIDER_OPTIONS.find((item) => item.value === settings.provider)?.label ||
                      settings.provider}
                </p>
              </div>
              <dl className="m-0 divide-y divide-[var(--gr-border)]">
                <Fact label="服务商来源">
                  {SOURCE_LABEL[settings.sources.provider] ?? settings.sources.provider}
                </Fact>
                <Fact label="外网访问">{settings.networkEgress ? '需要' : '不需要'}</Fact>
                <Fact label="API 密钥">
                  {settings.apiKeyConfigured
                    ? '••••' + (settings.apiKeyLast4 ?? '****')
                    : KEY_STATE_LABEL[settings.apiKeyState]}
                </Fact>
                <Fact label="请求超时">{settings.timeoutSeconds} 秒</Fact>
                <Fact label="最近保存">
                  {settings.updatedAt ? formatTimestamp(settings.updatedAt) : '尚无保存记录'}
                </Fact>
              </dl>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}
