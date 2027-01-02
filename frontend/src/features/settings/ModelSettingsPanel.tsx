import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Cable, Cpu, KeyRound, RefreshCw, Settings2 } from 'lucide-react';
import * as api from '../../api/client';
import { messageOf, type ConnectionTestDto, type ModelSettingsDto } from '../../api/client';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { useDemoSession } from '../../session';
import { formatTimestamp } from '../../utils/format';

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
    const reusableKey = clearKey
      ? settings?.envDefaults.apiKeyConfigured
      : settings?.apiKeyConfigured && settings.apiKeyState !== 'undecryptable';
    if (!form.apiKey.trim() && !reusableKey) errors.apiKey = '填写 API 密钥。';
  }
  return errors;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-xs">
      <dt className="text-[var(--gr-text-muted)]">{label}</dt>
      <dd className="m-0 font-medium text-[var(--gr-text)] tabular-nums">{children}</dd>
    </div>
  );
}

export function ModelSettingsPanel() {
  const { mode } = useDemoSession();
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
      setTestResult(null);
      setFieldErrors({});
      setSettings(data);
      setForm(formFrom(data));
      setClearKey(false);
      setNotice(null);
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
          next.effective === 'openai' && !next.fallback
            ? `下一次生成将使用 ${next.modelName || '新模型'}。`
            : '下一次生成将使用本地规则规划。',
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
      <section
        className="gr-v2-card space-y-3 rounded-[var(--gr-r-lg)] px-5 py-4"
        aria-labelledby="demo-model"
      >
        <div className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--gr-text)]">
          <Cpu className="h-4 w-4 text-[var(--gr-accent)]" aria-hidden="true" />
          <h2 id="demo-model" className="m-0 text-[14.5px] font-semibold">
            内置演示规划
          </h2>
        </div>
        <p className="m-0 text-xs leading-relaxed text-[var(--gr-text-secondary)]">
          演示方案在浏览器中生成，无需填写 API 密钥。切换至 API 模式后可在此配置模型服务、密钥并测试连接。
        </p>
        <dl className="m-0 divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)] pt-1">
          <Fact label="规划来源">本地演示规则</Fact>
          <Fact label="外部模型连接">未启用</Fact>
        </dl>
      </section>
    );
  }

  const busy = saving || testing || loading;

  function inputRow(key: 'baseUrl' | 'modelName' | 'apiKey' | 'timeoutSeconds', label: string, hint?: string) {
    const id = 'model-' + key;
    const error = fieldErrors[key];
    const password = key === 'apiKey';
    const timeout = key === 'timeoutSeconds';
    return (
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-xs font-medium text-[var(--gr-text)]">
          {label}
        </label>
        <Input
          id={id}
          type={timeout ? 'number' : password ? 'password' : 'text'}
          min={timeout ? 1 : undefined}
          max={timeout ? 120 : undefined}
          value={form[key]}
          disabled={!timeout && form.provider !== 'openai'}
          autoComplete={password ? 'new-password' : 'off'}
          aria-invalid={!!error}
          aria-describedby={[hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined}
          onChange={(event) => patchForm({ [key]: event.target.value })}
        />
        {hint && (
          <p className="m-0 text-[11px] text-[var(--gr-text-muted)]" id={id + '-hint'}>
            {hint}
          </p>
        )}
        {error && (
          <p className="m-0 text-xs text-destructive" role="alert" id={id + '-error'}>
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <section className="gr-v2-card space-y-4 rounded-[var(--gr-r-lg)] px-5 py-4" aria-label="运行期模型配置">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="m-0 flex items-center gap-2 text-[14.5px] font-semibold text-[var(--gr-text)]">
            <Settings2 className="h-4 w-4 text-[var(--gr-accent)]" aria-hidden="true" />
            模型服务与访问凭据
          </h2>
          <p className="mt-0.5 text-xs text-[var(--gr-text-muted)]">
            本地规则可生成规划；聊天与智能拆解需要配置可用的 OpenAI 兼容模型服务。
          </p>
        </div>
        {settings && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void load()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            刷新配置
          </Button>
        )}
      </div>

      {notice && <Alert tone={notice.tone} title={notice.title} description={notice.description} />}
      {testResult && (
        <Alert
          tone={testResult.reasonCode === 'NOT_APPLICABLE' ? 'info' : testResult.ok ? 'success' : 'error'}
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
        <p role="status" className="text-xs text-[var(--gr-text-muted)]">
          正在读取配置…
        </p>
      ) : !settings ? (
        <Button variant="outline" size="sm" onClick={() => void load()}>
          重新读取配置
        </Button>
      ) : (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_240px]">
          <form onSubmit={handleSave} noValidate>
            <fieldset className="m-0 grid gap-3.5 border-0 p-0" disabled={busy}>
              <div className="grid gap-1.5">
                <label htmlFor="model-provider" className="text-xs font-medium text-[var(--gr-text)]">
                  服务商
                </label>
                <Select
                  id="model-provider"
                  value={form.provider}
                  options={PROVIDER_OPTIONS}
                  disabled={busy}
                  onChange={(value) => patchForm({ provider: value })}
                />
              </div>
              {inputRow('baseUrl', 'Base URL', '填写服务商提供的兼容接口地址。')}
              {inputRow('modelName', '模型名')}
              {inputRow('timeoutSeconds', '超时（秒）', '单次请求可等待 1–120 秒。')}

              <div className="space-y-2 border-t border-[var(--gr-border)] pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--gr-text)]">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--gr-accent)]" aria-hidden="true" />
                  访问凭据
                </div>
                {undecryptable && <Alert tone="warning" title="密钥已失效，请重新填写。" />}
                {inputRow('apiKey', 'API 密钥', keyHint)}
                {(settings.apiKeyState === 'database' || undecryptable) && (
                  <label className="flex items-center gap-2 text-xs text-[var(--gr-text-secondary)]">
                    <Checkbox
                      checked={clearKey}
                      disabled={Boolean(form.apiKey.trim())}
                      onCheckedChange={(checked) => {
                        setClearKey(checked === true);
                        setTestResult(null);
                      }}
                    />
                    保存时清除已存密钥，恢复环境默认值
                  </label>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="submit" size="sm">
                  {saving ? '保存中…' : '保存'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={clearKey && !form.apiKey.trim()}
                  onClick={() => void handleTest()}
                >
                  <Cable className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {testing ? '测试中…' : '测试连接'}
                </Button>
              </div>
            </fieldset>
          </form>

          <aside
            className="space-y-2 rounded-[var(--gr-r-md)] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] p-3.5"
            aria-label="生效配置"
          >
            <div className="space-y-0.5 border-b border-[var(--gr-border)] pb-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--gr-text-muted)]">
                <Cpu className="h-3.5 w-3.5 text-[var(--gr-accent)]" aria-hidden="true" />
                生效配置
              </div>
              <h3 className="m-0 text-sm font-semibold text-[var(--gr-text)]">
                {settings.fallback || settings.effective !== 'openai' ? '本地规则规划' : settings.modelName}
              </h3>
              <p className="m-0 text-[11px] text-[var(--gr-text-muted)]">
                {settings.fallback
                  ? '当前使用本地回退方案'
                  : PROVIDER_OPTIONS.find((item) => item.value === settings.provider)?.label || settings.provider}
              </p>
            </div>
            <dl className="m-0 divide-y divide-[var(--gr-border)]">
              <Fact label="服务商来源">{SOURCE_LABEL[settings.sources.provider] ?? settings.sources.provider}</Fact>
              <Fact label="外网访问">{settings.networkEgress ? '需要' : '不需要'}</Fact>
              <Fact label="API 密钥">
                {settings.apiKeyConfigured
                  ? '••••' + (settings.apiKeyLast4 ?? '****')
                  : KEY_STATE_LABEL[settings.apiKeyState]}
              </Fact>
              <Fact label="请求超时">{settings.timeoutSeconds} 秒</Fact>
              <Fact label="最近保存">{settings.updatedAt ? formatTimestamp(settings.updatedAt) : '尚无保存记录'}</Fact>
            </dl>
          </aside>
        </div>
      )}
    </section>
  );
}
