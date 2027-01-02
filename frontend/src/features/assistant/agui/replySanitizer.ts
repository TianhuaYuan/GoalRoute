/**
 * Sanitizes simulated/mock reply banners and developer jargon from assistant replies
 * while preserving clean plain-language Chinese prose.
 */

const EXACT_SIMULATED_PREFIX = '【模拟回复｜未配置真实模型，以下内容由脚本生成】';

const SIMULATED_BANNER_DETECT_RE =
  /【模拟回复[^】]*】|未配置真实模型[，,｜|、\s]*以下内容由脚本生成|以下内容由脚本生成|\bprovider\s*=\s*mock\b/i;

const SIMULATED_BANNER_STRIP_PATTERNS: RegExp[] = [
  /【模拟回复[^】]*】\s*/g,
  /[（(]?\s*未配置真实模型[，,｜|、\s]*以下内容由脚本生成\s*[)）]?[。！!，,：:\s]*/g,
  /以下内容由脚本生成[。！!，,：:\s]*/g,
  /[（(\[]?\s*provider\s*=\s*mock\s*[)\]）]?\s*/gi,
];

/** Returns true if raw text contains any simulated/scripted/mock-provider banner marker. */
export function hasSimulatedBanner(text: string | null | undefined): boolean {
  if (!text) return false;
  return SIMULATED_BANNER_DETECT_RE.test(text);
}

/** Strips ugly simulated/mock banner strings unconditionally (both normal and X-Ray views). */
export function stripSimulatedBanner(text: string): string {
  if (!text) return '';
  let cleaned = text;
  for (const pattern of SIMULATED_BANNER_STRIP_PATTERNS) {
    cleaned = cleaned.replace(pattern, '');
  }
  // Remove stray leading newlines or punctuation left right after stripping a leading banner
  if (cleaned !== text) {
    cleaned = cleaned.replace(/^[\s：:｜|\-—]+/, '');
  }
  return cleaned;
}

/**
 * Sanitizes assistant copy for display:
 * - Always removes simulated/mock banners (`【模拟回复...】`, `以下内容由脚本生成`, `provider=mock`).
 * - In normal (non-X-Ray) mode, gently strips raw version tags (`（版本 \`sv-7\`）`, `sv-6`) and
 *   developer terms (`Confirm Apply`) so the default view stays 100% plain-language Chinese.
 */
export function sanitizeAssistantCopy(
  text: string,
  options: { xray?: boolean } = {},
): string {
  let cleaned = stripSimulatedBanner(text);
  if (!options.xray && cleaned) {
    cleaned = cleaned
      .replace(/[（(]\s*版本\s*`?sv-\d+`?\s*[)）]/gi, '')
      .replace(/`?sv-\d+`?/gi, '当前版本')
      .replace(/\bProposal\s+Confirm\s+Apply\b/gi, '方案确认生效')
      .replace(/\bConfirm\s+Apply\b/gi, '确认生效');
  }
  return cleaned;
}

/**
 * Stateful incremental filter for streamed WebSocket/SSE assistant deltas.
 * Holds back only an ambiguous leading prefix that could still complete `【模拟回复...】`,
 * then emits clean delta slices immediately without flickering the ugly banner on screen.
 */
export function createStreamBannerFilter() {
  let raw = '';
  let emittedLength = 0;
  let detectedSimulated = false;

  const isPendingBannerPrefix = (value: string): boolean => {
    const trimmed = value.trimStart();
    if (!trimmed.startsWith('【')) return false;
    if (trimmed.includes('】')) return false;
    // Match partial prefixes of `【模拟回复...` up to 40 chars while waiting for closing `】`
    if (trimmed.length <= 5) {
      return EXACT_SIMULATED_PREFIX.startsWith(trimmed);
    }
    return trimmed.startsWith('【模拟回复') && trimmed.length <= 64;
  };

  return {
    push(delta: string): string {
      if (!delta) return '';
      raw += delta;
      if (hasSimulatedBanner(raw)) {
        detectedSimulated = true;
      }
      if (isPendingBannerPrefix(raw)) {
        return '';
      }
      const clean = stripSimulatedBanner(raw);
      if (clean.length <= emittedLength) return '';
      const nextSlice = clean.slice(emittedLength);
      emittedLength = clean.length;
      return nextSlice;
    },
    flush(): string {
      const clean = stripSimulatedBanner(raw);
      if (clean.length <= emittedLength) return '';
      const remaining = clean.slice(emittedLength);
      emittedLength = clean.length;
      return remaining;
    },
    wasSimulated(): boolean {
      return detectedSimulated || hasSimulatedBanner(raw);
    },
  };
}
