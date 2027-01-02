import { useEffect, useState } from 'react';

function readDocumentXray(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

/**
 * 轻量监听 `document.documentElement.dataset.xray === 'true'`（快捷键 `⇧X` 掀开引擎盖），
 * 用于在不打扰默认人话界面的前提下，实时渐进披露 AG-UI / A2UI 协议帧与底层求解参数。
 */
export function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(readDocumentXray);

  useEffect(() => {
    setXray(readDocumentXray());
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      setXray(readDocumentXray());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });
    return () => observer.disconnect();
  }, []);

  return xray;
}
