import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as api from './api/client';
import { DATA_SOURCE } from './data/source';
import { DEMO_USER_LABEL } from './labels';
import type { DataSource, OperationResult } from './store';

const STORAGE_KEY = 'goalroute.demo.entered';

function readEntered(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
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
  const [checking, setChecking] = useState(isApi);
  const [userLabel, setUserLabel] = useState(isApi ? '当前账号' : DEMO_USER_LABEL);

  useEffect(() => {
    if (!isApi) return;
    let cancelled = false;
    api
      .me()
      .then((user) => {
        if (cancelled) return;
        setUserLabel(`${user.displayName} <${user.email}>`);
        setEntered(true);
      })
      .catch(() => {
        if (!cancelled) setEntered(false);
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
        if (isApi) {
          try {
            await api.logout();
          } catch {
            // 退出失败不阻断本地登出；下一次 me() 会再判一次。
          }
        }
        writeEntered(false);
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
