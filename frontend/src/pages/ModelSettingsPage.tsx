import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Cable, Cpu, KeyRound, RefreshCw, Settings2 } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import * as api from '../api/client';
import { messageOf } from '../api/client';
import type { ConnectionTestDto, ModelSettingsDto } from '../api/client';
import { PageContainer } from '../components/PageContainer';
import '../studio-forms.css';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { useDemoStore } from '../store';
import { formatTimestamp } from '../utils/format';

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
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

export function ModelSettingsPage() {
  const { mode } = useDemoStore();
  const location = useLocation();
  const returnTo = typeof location.state?.returnTo === 'string' &&
    /^\/(?:assistant\/chat|goals\/[A-Za-z0-9_-]+\/sessions)\?(?:session=[A-Za-z0-9_-]+|new=1)$/.test(location.state.returnTo)
    ? location.state.returnTo : null;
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
  const keyHint = settings?.apiKeyState === 'environment'
    ? '使用环境变量中的密钥，留空可继续使用。'
    : settings?.apiKeyConfigured
    ? `已保存 ••••${settings.apiKeyLast4 ?? '****'}，留空不修改`
    : undecryptable
      ? '已保存的密钥无法解密，请重新填写'
      : '尚未配置 API 密钥';

  if (mode !== 'api') {
    return (
      <PageContainer title="模型配置" meta="当前工作区使用演示数据。">
        <section className="sf-page sf-demo" aria-labelledby="demo-model">
          <span className="sf-symbol"><Cpu aria-hidden="true" /></span>
          <div><h2 id="demo-model">内置演示规划</h2>
            <p>演示方案在浏览器中生成，无需填写 API 密钥。</p>
          </div>
          <dl className="sf-facts">
            <Fact label="规划来源">本地演示规则</Fact>
            <Fact label="外部模型连接">未启用</Fact>
          </dl>
          <p>使用 API 工作区后，可在此配置模型、保存密钥并测试连接。</p>
        </section>
      </PageContainer>
    );
  }

  const busy = saving || testing || loading;
  function inputRow(key: 'baseUrl' | 'modelName' | 'apiKey' | 'timeoutSeconds', label: string, hint?: string) {
    const id = 'model-' + key;
    const error = fieldErrors[key];
    const password = key === 'apiKey';
    const timeout = key === 'timeoutSeconds';
    return (
      <div className="sf-row">
        <label htmlFor={id}>{label}</label>
        <div className="sf-control">
          <Input id={id} type={timeout ? 'number' : password ? 'password' : 'text'}
            min={timeout ? 1 : undefined} max={timeout ? 120 : undefined}
            value={form[key]} disabled={!timeout && form.provider !== 'openai'}
            autoComplete={password ? 'new-password' : 'off'}
            aria-invalid={!!error}
            aria-describedby={[hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined}
            onChange={event => patchForm({ [key]: event.target.value })} />
          {hint && <p className="sf-hint" id={id + '-hint'}>{hint}</p>}
          {error && <p className="sf-error" role="alert" id={id + '-error'}>{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <PageContainer title="模型配置" meta="管理对话和规划所使用的模型服务与凭据。">
      <div className="sf-page sf-stack">
        {returnTo && <Button asChild variant="outline" className="justify-self-start"><Link to={returnTo} state={location.state?.returnState}>返回原对话</Link></Button>}
        {notice && <Alert tone={notice.tone} title={notice.title} description={notice.description} />}
        {testResult && <Alert tone={testResult.reasonCode === 'NOT_APPLICABLE' ? 'info' : testResult.ok ? 'success' : 'error'}
          title={testResult.reasonCode === 'NOT_APPLICABLE' ? '本地规划无需网络连接' : testResult.ok ? `连接成功（${testResult.latencyMs} ms）` : `连接失败：${testResult.reasonCode}`}
          description={testResult.message} />}
        {loading ? <p role="status">正在读取配置…</p> : !settings ? (
          <Button variant="outline" className="justify-self-start" onClick={() => void load()}>重新读取配置</Button>
        ) : (
          <>
            <nav className="sf-jumps" aria-label="模型配置页内导航">
              <a href="#model-edit">编辑配置</a><a href="#model-current">生效配置</a>
            </nav>
            <div className="sf-layout">
              <form onSubmit={handleSave} noValidate>
                <fieldset id="model-edit" className="sf-stack" disabled={busy}>
                  <section className="sf-group">
                    <h2><Settings2 aria-hidden="true" />模型服务</h2>
                    <p className="sf-hint">本地规则可生成规划；聊天回复需要配置可用的模型服务。</p>
                    <div className="sf-row"><label htmlFor="model-provider">服务商</label>
                      <Select id="model-provider" value={form.provider} options={PROVIDER_OPTIONS}
                        disabled={busy} onChange={value => patchForm({ provider: value })} />
                    </div>
                    {inputRow('baseUrl', 'Base URL', '填写服务商提供的兼容接口地址。')}
                    {inputRow('modelName', '模型名')}
                    {inputRow('timeoutSeconds', '超时（秒）', '单次请求可等待 1–120 秒。')}
                  </section>
                  <section className="sf-group">
                    <h2><KeyRound aria-hidden="true" />访问凭据</h2>
                    {undecryptable && <Alert tone="warning" title="密钥已失效，请重新填写。" />}
                    {inputRow('apiKey', 'API 密钥', keyHint)}
                    {(settings.apiKeyState === 'database' || undecryptable) && (
                      <label className="sf-check">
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
                  </section>
                  <div className="sf-actions">
                    <Button type="submit">{saving ? '保存中…' : '保存'}</Button>
                    <Button variant="outline" type="button" disabled={clearKey && !form.apiKey.trim()}
                      onClick={() => void handleTest()}><Cable aria-hidden="true" />{testing ? '测试中…' : '测试连接'}</Button>
                  </div>
                </fieldset>
              </form>
              <aside id="model-current" className="sf-summary" aria-label="生效配置">
                <div className="sf-summary-head">
                  <h2><Cpu aria-hidden="true" />生效配置</h2>
                  <h3>{settings.fallback || settings.effective !== 'openai' ? '本地规则规划' : settings.modelName}</h3>
                  <p>{settings.fallback ? '当前使用本地回退方案' : PROVIDER_OPTIONS.find(item => item.value === settings.provider)?.label || settings.provider}</p>
                </div>
                <dl className="sf-facts">
                  <Fact label="服务商来源">{SOURCE_LABEL[settings.sources.provider] ?? settings.sources.provider}</Fact>
                  <Fact label="外网访问">{settings.networkEgress ? '需要' : '不需要'}</Fact>
                  <Fact label="API 密钥">{settings.apiKeyConfigured ? '••••' + (settings.apiKeyLast4 ?? '****') : KEY_STATE_LABEL[settings.apiKeyState]}</Fact>
                  <Fact label="请求超时">{settings.timeoutSeconds} 秒</Fact>
                  <Fact label="最近保存">{settings.updatedAt ? formatTimestamp(settings.updatedAt) : '尚无保存记录'}</Fact>
                </dl>
                <div className="sf-actions">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>
                    <RefreshCw aria-hidden="true" />刷新配置
                  </Button>
                </div>
              </aside>
            </div>
          </>
        )}
      </div>
    </PageContainer>
  );
}
