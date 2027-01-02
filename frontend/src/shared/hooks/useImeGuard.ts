import {
  useCallback,
  useEffect,
  useRef,
  type CompositionEvent as ReactCompositionEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

/**
 * Safari 在部分中文输入法（如拼音、五笔）下会先触发 `compositionend`
 * 再于同一帧或数毫秒内派发 `Enter` / `Escape` 的 `keydown`，此时
 * `event.isComposing` 已变为 `false`。60ms 冷却窗口可精准拦截该误触。
 */
export const SAFARI_IME_COOLDOWN_MS = 60;

export type ImeKeyEvent = KeyboardEvent | ReactKeyboardEvent<Element>;

export interface ImeGuardApi {
  /** 判定当前键盘事件是否处于 CJK 输入法组合选词周期或 Safari 冷却窗内 */
  isImeEvent: (event: ImeKeyEvent) => boolean;
  /** 可选绑定到具体输入元素的组合开始回调（配合全局捕获监听做双保险） */
  onCompositionStart: (event?: ReactCompositionEvent<Element>) => void;
  /** 可选绑定到具体输入元素的组合结束回调 */
  onCompositionEnd: (event?: ReactCompositionEvent<Element>) => void;
}

/**
 * 全站统一中文 / CJK 输入法防误触守卫。
 * 同时覆盖：
 * 1. 标准 `nativeEvent.isComposing`
 * 2. 捕获阶段追踪的 `composingRef`
 * 3. 历史/跨浏览器 IME Process 键码 `keyCode === 229` 与 `key === 'Process'`
 * 4. Safari `compositionend` 后 60ms 内 `Enter` / `Escape` 冷却窗口
 */
export function useImeGuard(): ImeGuardApi {
  const composingRef = useRef(false);
  const lastCompositionEndRef = useRef<number | null>(null);

  const markCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);

  const markCompositionEnd = useCallback(() => {
    composingRef.current = false;
    lastCompositionEndRef.current = performance.now();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.addEventListener('compositionstart', markCompositionStart, true);
    window.addEventListener('compositionend', markCompositionEnd, true);
    return () => {
      window.removeEventListener('compositionstart', markCompositionStart, true);
      window.removeEventListener('compositionend', markCompositionEnd, true);
    };
  }, [markCompositionStart, markCompositionEnd]);

  const isImeEvent = useCallback((event: ImeKeyEvent): boolean => {
    const native = 'nativeEvent' in event ? event.nativeEvent : event;
    if (native.isComposing || composingRef.current) return true;
    // MDN 明确建议兼容 Process 键码 229
    if (native.keyCode === 229 || native.key === 'Process') return true;
    if (
      (native.key === 'Enter' || native.key === 'Escape') &&
      lastCompositionEndRef.current !== null &&
      performance.now() - lastCompositionEndRef.current < SAFARI_IME_COOLDOWN_MS
    ) {
      return true;
    }
    return false;
  }, []);

  return {
    isImeEvent,
    onCompositionStart: markCompositionStart,
    onCompositionEnd: markCompositionEnd,
  };
}
