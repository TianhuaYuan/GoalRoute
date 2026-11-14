import { useEffect, useState } from 'react';

/**
 * 断点钩子：只在需要「换结构」而不是「换样式」时用（看板堆叠、任务表卡片化）。
 * 纯样式差异仍交给 CSS 媒体查询，避免多一层订阅。
 * 无 matchMedia 的环境（jsdom / 老浏览器）按 false 处理，即保持桌面版式。
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);

  return matches;
}
