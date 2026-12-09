import { useState } from 'react';
import * as api from '../api/client';
import { Button } from './ui/button';
import { Input } from './ui/input';
import './assistant-preferences.css';
import { ATTENTION_REFRESH_EVENT } from '../hooks/useGoalAttention';

export function AssistantPreferences({ onSaved }: { onSaved: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    setBusy(true); setNotice('');
    try {
      const result = await api.getAssistantPreferences();
      setDays(String(result.effectiveDueSoonDays));
      setLoaded(true);
    } catch (error) { setNotice(`读取失败：${api.messageOf(error)}`); }
    finally { setBusy(false); }
  }

  async function save(value: number | null) {
    setBusy(true); setNotice('');
    try {
      const result = await api.updateAssistantPreferences(value);
      setDays(String(result.effectiveDueSoonDays));
      setNotice('提醒范围已保存。');
      window.dispatchEvent(new Event(ATTENTION_REFRESH_EVENT));
      onSaved();
    } catch (error) { setNotice(`保存失败：${api.messageOf(error)}`); }
    finally { setBusy(false); }
  }

  const valid = /^\d+$/.test(days) && Number(days) <= 30;
  return <details className="assistant-preferences" onToggle={event => {
    if (event.currentTarget.open && !loaded && !busy) void load();
  }}>
    <summary>提醒设置</summary>
    <div className="assistant-preferences__body">
      <p>提前多少天显示近期到期任务？设为 0 时只提示今天到期。受阻和逾期提示不受影响。</p>
      {loaded && <>
        <label htmlFor="assistant-due-days">提前天数（0–30）</label>
        <Input id="assistant-due-days" type="number" min="0" max="30" step="1" value={days} disabled={busy}
          onChange={event => setDays(event.target.value)} />
        <div className="assistant-preferences__actions">
          <Button type="button" disabled={busy || !valid} onClick={() => void save(Number(days))}>保存</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void save(null)}>恢复默认</Button>
        </div>
      </>}
      {!loaded && !busy && notice && <Button type="button" variant="outline" onClick={() => void load()}>重试</Button>}
      {busy && <p role="status">正在处理…</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  </details>;
}
