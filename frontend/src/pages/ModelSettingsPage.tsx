import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Info, KeyRound, RefreshCw, Save, Wifi } from 'lucide-react';
import * as api from '../api/client';
import { messageOf } from '../api/client';
import type { ConnectionTestDto, ModelSettingsDto } from '../api/client';
import { PageContainer } from '../components/PageContainer';
import { MOCK_MODE_LABEL } from '../labels';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import { useDemoStore } from '../store';
import { formatTimestamp } from '../utils/format';

const PROVIDER_OPTIONS = [
  { value: 'mock', label: '本地确定性 planner（mock）' },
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
    else if (!/^https?:\/\//i.test(baseUrl)) errors.baseUrl = 'Base URL 需以 http:// 或 https:// 开头。';
    if (!form.modelName.trim()) errors.modelName = '填写模型名。';
    const reusableKey =
      settings?.apiKeyConfigured === true &&
      settings.apiKeyState !== 'undecryptable' &&
      !clearKey;
    if (!form.apiKey.trim() && !reusableKey) errors.apiKey = '填写 API 密钥。';
  }
  return errors;
}

function StatusRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-border/60 pb-2 last:border-0 last:pb-0">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="mt-0.5 block text-sm text-foreground">{children}</span>
    </div>
  );
}

export function ModelSettingsPage() {
  const { mode } = useDemoStore();
  const [settings, setSettings] = useState<ModelSettingsDto | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestDto | null>(null);
  const [clearKey, setClearKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    if (mode !== 'api') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getModelSettings();
      setSettings(data);
      setForm(formFrom(data));
      setClearKey(false);
      setNotice(null);
    } catch (error) {
      setNotice({ tone: 'error', title: '读取模型配置失败', description: messageOf(error) });
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void load();
  }, [load]);

  function patchForm(patch: Partial<FormState>) {
    setForm((current) => ({ ...current, ...patch }));
    setFieldErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key];
      return next;
    });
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
      setNotice({
        tone: 'success',
        title: '已保存并生效',
        description:
          next.provider === 'openai'
            ? `下一次生成将使用 ${next.modelName || '新模型'}。`
            : '下一次生成将使用本地确定性 planner，不会发出网络请求。',
      });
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

  const undecryptable = settings?.apiKeyState === 'undecryptable';
  const keyHint = settings?.apiKeyConfigured
    ? `已保存 ••••${settings.apiKeyLast4 ?? '****'}，留空不修改`
    : undecryptable
      ? '已保存的密钥无法解密，请重新填写'
      : '尚未配置 API 密钥';

  return (
    <PageContainer title="模型配置">
      {mode !== 'api' ? (
        <Alert tone="info" title={`当前是${MOCK_MODE_LABEL}`} description="模型配置要写后端，先切到 api 数据源再管理。" />
      ) : (
        <>
          <p className="mb-5 text-sm text-muted-foreground">规划任务用哪个模型。</p>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-4">
              {undecryptable ? (
                <Alert
                  tone="warning"
                  title="密钥已失效，请重新填写。"
                  description="已保存的密钥无法读取。在重新填写之前，生成会回落到本地确定性 planner。"
                />
              ) : null}
              {notice ? <Alert tone={notice.tone} title={notice.title} description={notice.description} /> : null}
              {testResult ? (
                <Alert
                  tone={testResult.ok ? 'success' : 'error'}
                  title={testResult.ok ? `连接成功（${testResult.latencyMs} ms）` : `连接失败：${testResult.reasonCode}`}
                  description={testResult.message}
                />
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">服务与密钥</CardTitle>
                </CardHeader>
                <form onSubmit={handleSave} noValidate>
                  <CardContent className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <Label htmlFor="model-provider">服务商</Label>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label="配置优先级说明"
                                className="text-muted-foreground transition-colors hover:text-foreground"
                              >
                                <Info className="size-3.5" aria-hidden="true" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[260px]">
                              数据库中的值优先于环境变量；清空内容即恢复 .env 默认值。
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                      <Select
                        value={form.provider}
                        options={PROVIDER_OPTIONS}
                        onChange={(value) => patchForm({ provider: value })}
                        ariaLabel="服务商"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="model-base-url">Base URL</Label>
                      <Input
                        id="model-base-url"
                        value={form.baseUrl}
                        onChange={(event) => patchForm({ baseUrl: event.target.value })}
                        placeholder="https://api.openai.com/v1"
                        autoComplete="off"
                        aria-invalid={Boolean(fieldErrors.baseUrl)}
                        aria-describedby={fieldErrors.baseUrl ? 'model-base-url-error' : undefined}
                        disabled={form.provider !== 'openai'}
                      />
                      <p className="text-xs text-muted-foreground">以 /v1 结尾</p>
                      {fieldErrors.baseUrl ? (
                        <p id="model-base-url-error" className="text-xs text-destructive" role="alert">
                          {fieldErrors.baseUrl}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="model-name">模型名</Label>
                      <Input
                        id="model-name"
                        value={form.modelName}
                        onChange={(event) => patchForm({ modelName: event.target.value })}
                        placeholder="gpt-4o-mini"
                        autoComplete="off"
                        aria-invalid={Boolean(fieldErrors.modelName)}
                        aria-describedby={fieldErrors.modelName ? 'model-name-error' : undefined}
                        disabled={form.provider !== 'openai'}
                      />
                      {fieldErrors.modelName ? (
                        <p id="model-name-error" className="text-xs text-destructive" role="alert">
                          {fieldErrors.modelName}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="model-api-key">API 密钥</Label>
                      <Input
                        id="model-api-key"
                        type="password"
                        value={form.apiKey}
                        onChange={(event) => patchForm({ apiKey: event.target.value })}
                        placeholder="输入新的 API 密钥"
                        autoComplete="new-password"
                        aria-invalid={Boolean(fieldErrors.apiKey)}
                        aria-describedby={fieldErrors.apiKey ? 'model-api-key-error' : undefined}
                        disabled={form.provider !== 'openai'}
                      />
                      {fieldErrors.apiKey ? (
                        <p id="model-api-key-error" className="text-xs text-destructive" role="alert">
                          {fieldErrors.apiKey}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <KeyRound className="size-3.5" aria-hidden="true" />
                          {keyHint}
                        </span>
                        {settings?.apiKeyConfigured ? (
                          <span className="inline-flex items-center gap-1.5">
                            <input
                              id="model-api-key-clear"
                              type="checkbox"
                              className="size-3.5 accent-primary"
                              checked={clearKey}
                              onChange={(event) => setClearKey(event.target.checked)}
                              disabled={Boolean(form.apiKey.trim())}
                            />
                            <Label htmlFor="model-api-key-clear" className="text-xs font-normal text-muted-foreground">
                              清除密钥
                            </Label>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="model-timeout">超时（秒）</Label>
                      <Input
                        id="model-timeout"
                        type="number"
                        min={1}
                        max={120}
                        value={form.timeoutSeconds}
                        onChange={(event) => patchForm({ timeoutSeconds: event.target.value })}
                        aria-invalid={Boolean(fieldErrors.timeoutSeconds)}
                        aria-describedby={
                          fieldErrors.timeoutSeconds ? 'model-timeout-error' : undefined
                        }
                        className="max-w-[140px]"
                      />
                      {fieldErrors.timeoutSeconds ? (
                        <p id="model-timeout-error" className="text-xs text-destructive" role="alert">
                          {fieldErrors.timeoutSeconds}
                        </p>
                      ) : null}
                    </div>
                  </CardContent>
                  <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
                    <Button type="button" variant="outline" onClick={() => void handleTest()} disabled={testing || saving}>
                      <Wifi aria-hidden="true" />
                      {testing ? '测试中…' : '测试连接'}
                    </Button>
                    <div className="flex items-center gap-2">
                      <Button type="button" variant="ghost" onClick={() => void load()} disabled={loading || saving}>
                        <RefreshCw aria-hidden="true" />
                        刷新
                      </Button>
                      <Button type="submit" disabled={saving || loading}>
                        <Save aria-hidden="true" />
                        {saving ? '保存中…' : '保存'}
                      </Button>
                    </div>
                  </CardFooter>
                </form>
              </Card>
            </div>

            <aside aria-label="模型配置说明" className="min-w-0 space-y-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-xs font-medium text-muted-foreground">当前使用</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {loading ? (
                    <p className="text-sm text-muted-foreground">正在读取配置…</p>
                  ) : settings ? (
                    <>
                      <StatusRow label="服务商">
                        {settings.provider === 'openai' ? 'OpenAI 兼容' : '本地确定性'}
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          · {SOURCE_LABEL[settings.sources.provider] ?? settings.sources.provider}
                        </span>
                      </StatusRow>
                      <StatusRow label="模型名">{settings.modelName || '—'}</StatusRow>
                      <StatusRow label="使用中">
                        <span className="inline-flex items-center gap-1.5">
                          {settings.fallback ? (
                            <Badge variant="destructive">走兜底</Badge>
                          ) : (
                            <Badge variant="secondary">正常</Badge>
                          )}
                        </span>
                      </StatusRow>
                      <StatusRow label="外网访问">{settings.networkEgress ? '需要' : '不需要'}</StatusRow>
                      <StatusRow label="API 密钥">
                        <span className="inline-flex items-center gap-1.5">
                          {settings.apiKeyConfigured ? (
                            <Badge variant="outline">••••{settings.apiKeyLast4 ?? '****'}</Badge>
                          ) : (
                            <Badge variant={undecryptable ? 'destructive' : 'secondary'}>
                              {KEY_STATE_LABEL[settings.apiKeyState] ?? '未配置'}
                            </Badge>
                          )}
                        </span>
                      </StatusRow>
                      <StatusRow label="超时">{settings.timeoutSeconds} 秒</StatusRow>
                      <StatusRow label="最近保存">
                        {settings.updatedAt ? formatTimestamp(settings.updatedAt) : '—'}
                      </StatusRow>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">配置不可用。</p>
                  )}
                </CardContent>
              </Card>
              <p className="px-1 text-xs leading-[1.6] text-muted-foreground">密钥不会显示明文。</p>
            </aside>
          </div>
        </>
      )}
    </PageContainer>
  );
}
