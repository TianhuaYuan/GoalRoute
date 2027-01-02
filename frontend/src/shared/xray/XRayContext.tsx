import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import { useImeGuard } from '../hooks/useImeGuard';

export const XRAY_TRIGGER_LABEL = '查看排期依据 (⇧X)';
export const XRAY_EXIT_LABEL = '退出透视 (⇧X)';

export interface XRayContextValue {
  xrayEnabled: boolean;
  toggleXRay: () => void;
  setXRayEnabled: (next: boolean) => void;
  scanNonce: number;
}

const DEFAULT_XRAY_CONTEXT: XRayContextValue = {
  xrayEnabled: false,
  toggleXRay: () => {},
  setXRayEnabled: () => {},
  scanNonce: 0,
};

const XRayContext = createContext<XRayContextValue>(DEFAULT_XRAY_CONTEXT);

function isEditableNode(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    return true;
  }
  const editableAncestor = target.closest('[contenteditable]');
  if (editableAncestor) {
    const attr = editableAncestor.getAttribute('contenteditable');
    if (attr === '' || attr === 'true' || attr === 'plaintext-only') {
      return true;
    }
  }
  return false;
}

function isShiftXShortcut(event: KeyboardEvent): boolean {
  if (!event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  if (event.repeat) {
    return false;
  }
  return event.key.toLowerCase() === 'x' || event.code === 'KeyX';
}

export function XRayProvider({ children }: { children: ReactNode }): JSX.Element {
  const { isImeEvent } = useImeGuard();
  const [state, setState] = useState<{ enabled: boolean; scanNonce: number }>({
    enabled: false,
    scanNonce: 0,
  });

  const setXRayEnabled = useCallback((next: boolean) => {
    setState((prev) => {
      if (prev.enabled === next) return prev;
      return {
        enabled: next,
        scanNonce: next ? prev.scanNonce + 1 : prev.scanNonce,
      };
    });
  }, []);

  const toggleXRay = useCallback(() => {
    setState((prev) => {
      const next = !prev.enabled;
      return {
        enabled: next,
        scanNonce: next ? prev.scanNonce + 1 : prev.scanNonce,
      };
    });
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (state.enabled) {
      root.dataset.xray = 'true';
    } else {
      delete root.dataset.xray;
    }
  }, [state.enabled]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.xray;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeEvent(event)) return;
      if (!isShiftXShortcut(event)) return;
      if (isEditableNode(event.target) || isEditableNode(document.activeElement)) {
        return;
      }
      event.preventDefault();
      toggleXRay();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isImeEvent, toggleXRay]);

  const value = useMemo<XRayContextValue>(
    () => ({
      xrayEnabled: state.enabled,
      toggleXRay,
      setXRayEnabled,
      scanNonce: state.scanNonce,
    }),
    [state.enabled, state.scanNonce, toggleXRay, setXRayEnabled],
  );

  return <XRayContext.Provider value={value}>{children}</XRayContext.Provider>;
}

export function useXRay(): XRayContextValue {
  return useContext(XRayContext);
}
