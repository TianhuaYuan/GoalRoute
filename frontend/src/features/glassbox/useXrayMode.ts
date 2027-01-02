import { useCallback, useEffect, useState } from 'react';

function readDocumentXray(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function writeDocumentXray(next: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.xray = next ? 'true' : 'false';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'));
}

export interface UseXrayModeResult {
  xray: boolean;
  toggleXray: () => void;
  setXray: (next: boolean) => void;
}

export function useXrayMode(): UseXrayModeResult {
  const [xray, setXrayState] = useState<boolean>(readDocumentXray);

  const setXray = useCallback((next: boolean) => {
    writeDocumentXray(next);
    setXrayState(next);
  }, []);

  const toggleXray = useCallback(() => {
    const next = !readDocumentXray();
    writeDocumentXray(next);
    setXrayState(next);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    setXrayState(readDocumentXray());

    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            setXrayState(readDocumentXray());
          })
        : null;

    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        !event.shiftKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.key.toLowerCase() !== 'x'
      ) {
        return;
      }
      if (isEditableTarget(event.target)) return;

      event.preventDefault();
      const next = !readDocumentXray();
      writeDocumentXray(next);
      setXrayState(next);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      observer?.disconnect();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return { xray, toggleXray, setXray };
}
