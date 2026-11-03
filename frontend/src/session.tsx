import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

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
    if (entered) {
      sessionStorage.setItem(STORAGE_KEY, '1');
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // 会话存储不可用时只保留内存中的演示身份，仍然不写口令。
  }
}

interface SessionApi {
  entered: boolean;
  enter: () => void;
  leave: () => void;
}

const SessionContext = createContext<SessionApi | null>(null);

export function DemoSessionProvider({ children }: { children: ReactNode }) {
  const [entered, setEntered] = useState(readEntered);

  const api = useMemo<SessionApi>(
    () => ({
      entered,
      enter: () => {
        writeEntered(true);
        setEntered(true);
      },
      leave: () => {
        writeEntered(false);
        setEntered(false);
      },
    }),
    [entered],
  );

  return <SessionContext.Provider value={api}>{children}</SessionContext.Provider>;
}

export function useDemoSession(): SessionApi {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('演示会话尚未就绪');
  }
  return value;
}
