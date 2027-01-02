import { createContext, useCallback, useContext, useEffect, useState, type RefCallback } from 'react';

/** Containers narrower than 480px (notably the 380px docked copilot) switch to single-column stacking. */
export const NARROW_CONTAINER_BREAKPOINT = 480;

/**
 * Shared narrow-layout context provided by `AssistantChatWorkspace` so every embedded
 * generative/approval/plan card adapts synchronously in both real browsers and JSDOM.
 */
export const NarrowContainerContext = createContext<boolean | null>(null);

function readElementWidth(node: HTMLElement | null): number {
  if (!node) return 0;
  const rectWidth = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect().width : 0;
  if (Number.isFinite(rectWidth) && rectWidth > 0) return rectWidth;
  if (Number.isFinite(node.clientWidth) && node.clientWidth > 0) return node.clientWidth;
  return 0;
}

/**
 * Measures an element's inline width via `ResizeObserver` and derives `isNarrow` (`< 480px`).
 * When width cannot be measured (0 in JSDOM without mocked layout), falls back to `fallbackNarrow`.
 */
export function useMeasuredNarrow(fallbackNarrow = false): {
  ref: RefCallback<HTMLElement>;
  width: number | null;
  isNarrow: boolean;
} {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState<number | null>(null);

  const ref = useCallback<RefCallback<HTMLElement>>((element) => {
    setNode(element);
    if (!element) {
      setWidth(null);
      return;
    }
    const initialWidth = readElementWidth(element);
    if (initialWidth > 0) {
      setWidth(initialWidth);
    }
  }, []);

  useEffect(() => {
    if (!node) return;
    const syncWidth = (candidate?: number) => {
      const measured =
        typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0
          ? candidate
          : readElementWidth(node);
      if (measured > 0) {
        setWidth(measured);
      }
    };

    syncWidth();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const boxWidth =
        entry?.contentRect?.width ??
        (Array.isArray(entry?.borderBoxSize) ? entry.borderBoxSize[0]?.inlineSize : undefined);
      syncWidth(boxWidth);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  const isNarrow = width !== null ? width < NARROW_CONTAINER_BREAKPOINT : fallbackNarrow;
  return { ref, width, isNarrow };
}

/**
 * Consumes narrow layout state inside cards:
 * 1. Explicit `override` prop wins when provided.
 * 2. Card's own measured container width (`< 480px`) wins when measurable (> 0).
 * 3. Falls back to `NarrowContainerContext` from `AssistantChatWorkspace`, else `false`.
 */
export function useNarrowContainer(override?: boolean): {
  ref: RefCallback<HTMLElement>;
  isNarrow: boolean;
} {
  const ctxNarrow = useContext(NarrowContainerContext);
  const { ref, width, isNarrow: measuredNarrow } = useMeasuredNarrow(ctxNarrow ?? false);

  if (typeof override === 'boolean') {
    return { ref, isNarrow: override };
  }
  if (width !== null) {
    return { ref, isNarrow: measuredNarrow };
  }
  return { ref, isNarrow: ctxNarrow ?? false };
}
