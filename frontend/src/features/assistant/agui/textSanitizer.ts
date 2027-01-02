/**
 * 副驾文本净化与跨模块变更事件总线工具。
 *
 * 1. 自动剥离后端模拟模型附加的【模拟回复｜...】横幅，让对话正文保持干净自然；
 * 2. 正常视图下柔和隐藏内部快照版本号（如 `sv-7`），仅在 `data-xray="true"` 透视模式下展示；
 * 3. 提供 SSR 安全的 `goalroute:data-mutated` 全站刷新事件派发。
 */

export const DATA_MUTATED_EVENT = 'goalroute:data-mutated';

const MOCK_REPLY_BANNER_DETECT_RE =
  /(?:^|\r?\n)[ \t]*(?:>[ \t]*)?(?:\*{1,2})?(?:【|\[|［)[ \t]*模拟回复[^】\]］\r\n]*(?:】|\]|］)(?:\*{1,2})?/u;

const MOCK_REPLY_BANNER_STRIP_RE =
  /(^|\r?\n)[ \t]*(?:>[ \t]*)?(?:\*{1,2})?(?:【|\[|［)[ \t]*模拟回复[^】\]］\r\n]*(?:】|\]|］)(?:\*{1,2})?[ \t]*(?:\r?\n)*/gu;

const PARTIAL_STREAMING_BANNER_RE =
  /^[ \t]*(?:>[ \t]*)?(?:\*{1,2})?(?:【|\[|［)[ \t]*模拟回复[^】\]］\r\n]*$/u;

const INLINE_SOURCE_VERSION_NOTE_RE = /[（(]\s*版本\s*`?sv-\d+`?\s*[）)]/gi;

/** 检测文本是否包含模拟回复前缀标记（用于控制顶栏克制的「演示助手模式」胶囊）。 */
export function hasMockReplyBanner(text: string): boolean {
  if (!text) return false;
  return MOCK_REPLY_BANNER_DETECT_RE.test(text);
}

/** 剥离气泡中的【模拟回复｜...】/ [模拟回复...] 横幅及紧随空行，保留纯净正文。 */
export function stripMockReplyBanner(text: string): string {
  if (!text || !hasMockReplyBanner(text)) return text;
  return text
    .replace(MOCK_REPLY_BANNER_STRIP_RE, (_match, leadingBreak: string) =>
      leadingBreak ? '\n' : '',
    )
    .replace(/^\s+/, '');
}

/** 流式输出专用净化：同时隐藏尚未闭合的模拟横幅开头，避免首帧闪烁。 */
export function stripStreamingMockPrefix(text: string): string {
  if (!text) return text;
  if (PARTIAL_STREAMING_BANNER_RE.test(text)) return '';
  return stripMockReplyBanner(text);
}

/** 格式化展示给用户的助手正文：剥离模拟横幅，并在非 X-Ray 模式下隐藏内部版本代号。 */
export function formatAssistantProse(text: string, xray = false): string {
  const cleaned = stripMockReplyBanner(text);
  if (xray) return cleaned;
  return cleaned.replace(INLINE_SOURCE_VERSION_NOTE_RE, '');
}

/** 格式化卡片生效徽章：非 X-Ray 模式下不裸露 `sv-7` 等内部版本号。 */
export function formatAppliedVersionLabel(version: string | undefined, xray = false): string {
  const trimmed = version?.trim();
  if (!trimmed) return '已生效';
  if (!xray && /^sv-\d+$/i.test(trimmed)) return '已生效';
  return trimmed;
}

/** SSR 安全地派发全站变更刷新事件，通知其他空间与工作台同步最新数据。 */
export function dispatchDataMutated(detail?: Record<string, unknown>): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(DATA_MUTATED_EVENT, detail ? { detail } : undefined),
    );
  }
}
