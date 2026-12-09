import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as api from './api/client';
import { DATA_SOURCE } from './data/source';
import { DEMO_USER_LABEL } from './labels';
import type { DataSource, OperationResult } from './store';
import { clearChatDrafts } from './chat-drafts';
import { clearGoalChatLocations } from './goal-chat-location';
import { clearConfirmationKeys } from './confirmation-keys';

const STORAGE_KEY = 'goalroute.demo.entered';
/** API 模式下的「可能已登录」标记：登录成功才写。没有它就不发 /auth/me，避免首屏 401。 */
const API_FLAG_KEY = 'goalroute.api.entered';

function readEntered(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function readApiFlag(): boolean {
  try {
    return localStorage.getItem(API_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function writeApiFlag(entered: boolean) {
  try {
    if (entered) localStorage.setItem(API_FLAG_KEY, '1');
    else localStorage.removeItem(API_FLAG_KEY);
  } catch {
    // 存储不可用时保守地当作未登录：宁可多一次手动登录，也不在控制台刷 401。
  }
}

function writeEntered(entered: boolean) {
  try {
    if (entered) sessionStorage.setItem(STORAGE_KEY, '1');
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // 会话存储不可用时只保留内存中的身份。
  }
}

interface SessionApi {
  mode: DataSource;
  entered: boolean;
  checking: boolean;
  userLabel: string;
  signIn: (email: string, password: string) => Promise<OperationResult>;
  signUp: (email: string, password: string) => Promise<OperationResult>;
  enter: () => void;
  leave: () => Promise<void>;
}

const SessionContext = createContext<SessionApi | null>(null);

export function DemoSessionProvider({ children }: { children: ReactNode }) {
  const isApi = DATA_SOURCE === 'api';
  const [entered, setEntered] = useState(() => (isApi ? false : readEntered()));
  const [checking, setChecking] = useState(() => isApi && readApiFlag());
  const [userLabel, setUserLabel] = useState(isApi ? '当前账号' : DEMO_USER_LABEL);

  useEffect(() => {
    // 没有登录标记时直接判定未登录：首屏不请求 /auth/me，控制台不会出现预期内的 401。
    if (!isApi || !readApiFlag()) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    api
      .me()
      .then((user) => {
        if (cancelled) return;
        setUserLabel(`${user.displayName} <${user.email}>`);
        setEntered(true);
        writeApiFlag(true);
      })
      .catch(() => {
        if (cancelled) return;
        writeApiFlag(false);
        setEntered(false);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isApi]);

  const value = useMemo<SessionApi>(() => {
    const adopt = (user: api.AuthUserDto) => {
      setUserLabel(`${user.displayName} <${user.email}>`);
      setEntered(true);
      writeApiFlag(true);
    };
    return {
      mode: DATA_SOURCE,
      entered,
      checking,
      userLabel,
      signIn: async (email, password) => {
        try {
          adopt(await api.login(email, password));
          return { ok: true, message: `已登录：${email}` };
        } catch (caught) {
          return { ok: false, message: api.messageOf(caught) };
        }
      },
      signUp: async (email, password) => {
        try {
          adopt(await api.register(email, password, email.split('@')[0] ?? 'Dev'));
          return { ok: true, message: `已注册并登录：${email}` };
        } catch (caught) {
          return { ok: false, message: api.messageOf(caught) };
        }
      },
      enter: () => {
        writeEntered(true);
        setEntered(true);
      },
      leave: async () => {
        clearChatDrafts();
        clearGoalChatLocations();
        clearConfirmationKeys();
        if (isApi) {
          try {
            await api.logout();
          } catch {
            // 退出失败不阻断本地登出；下一次 me() 会再判一次。
          }
        }
        writeEntered(false);
        writeApiFlag(false);
        setEntered(false);
        setUserLabel(isApi ? '当前账号' : DEMO_USER_LABEL);
      },
    };
  }, [entered, checking, userLabel, isApi]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useDemoSession(): SessionApi {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('会话尚未就绪');
  }
  return value;
}
