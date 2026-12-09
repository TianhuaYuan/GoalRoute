import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { listAgentSessions } from '../api/client';
import type { AgentSessionDto } from '../api/adapter';

export const CONVERSATIONS_CHANGED = 'goalroute:conversations-changed';

export function RecentConversations() {
  const location = useLocation();
  const [items, setItems] = useState<AgentSessionDto[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let sequence = 0;
    function refresh() {
      const request = ++sequence;
      void listAgentSessions(20, 0).then(page => {
        if (current && request === sequence) { setItems(page.items); setFailed(false); setLoading(false); }
      }).catch(() => { if (current && request === sequence) { setItems([]); setFailed(true); setLoading(false); } });
    }
    refresh();
    window.addEventListener(CONVERSATIONS_CHANGED, refresh);
    return () => { current = false; window.removeEventListener(CONVERSATIONS_CHANGED, refresh); };
  }, [attempt]);
  const params = new URLSearchParams(location.search);
  const selected = params.get('session') || (location.pathname === '/assistant/chat' && params.get('new') !== '1' && params.get('history') !== '1'
    ? items.find(item => item.goalId === null)?.sessionId : undefined);
  return <section className="studio-recent" aria-label="最近对话" aria-busy={loading}>
    <div className="studio-rail-label">最近对话<Link className="studio-recent-all" to="/assistant/chat?history=1">全部</Link></div>
    {loading ? <p>正在读取对话…</p> : failed ? <button type="button" className="studio-recent-retry" onClick={() => { setLoading(true); setAttempt(value => value + 1); }}>对话加载失败，重试</button> :
      items.length === 0 ? <p>对话会保存在这里</p> : <ul>{items.map(item => {
        const path = item.goalId ? `/goals/${encodeURIComponent(item.goalId)}/sessions` : '/assistant/chat';
        return <li key={item.sessionId}><Link to={`${path}?session=${encodeURIComponent(item.sessionId)}`}
          aria-current={selected === item.sessionId ? 'page' : undefined} title={item.title || '未命名对话'}>{item.title || '未命名对话'}</Link></li>;
      })}</ul>}
  </section>;
}
