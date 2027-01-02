#!/usr/bin/env node
/**
 * GoalRoute Frontend Quality & Readability Audit Scanner (Zero-Dependency ESM, Node 22+)
 *
 * Scans `frontend/src/**` (and/or rendered HTML via `--dom-html` / `--live-url`) across
 * 5 defect categories aligned with GoalRoute Design Contract (§8.4 & §9):
 *   1. `tiny_font`                    — Explicit <=12px / <=0.75rem / <=9pt fonts (+ separate `text-xs` advisory)
 *   2. `low_contrast_and_legacy_vars` — Low-contrast grays (`#686e78`, `#7a808b`) & legacy vars (`--fs-*`, `--gb-*`, `--m3-*`)
 *   3. `missing_csrf_fetch`           — Hand-written mutating `fetch()` (POST/PUT/PATCH/DELETE) missing `X-XSRF-TOKEN`
 *   4. `dev_jargon_mock`              — User-facing dev jargon / fake-data markers (`provider=mock`, `【模拟回复`, `演示 · `, `520 分钟`, `26-char ULID`, `Confirm Apply`)
 *   5. `native_ui_emoji`              — Native Unicode emoji used as UI icons in templates/UI copy
 *
 * Zero external dependencies — Node.js built-ins only.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_FRONTEND_ROOT = path.resolve(__dirname, '../../frontend/src');

const TOOL_NAME = 'goalroute-frontend-quality-audit';
const TOOL_VERSION = '1.0.0';

const SUPPORTED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.html']);
const JS_LIKE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);
const UI_TEMPLATE_EXTENSIONS = new Set(['.tsx', '.jsx', '.html']);
const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  'coverage',
  '.vite',
  '.next',
]);
const TEST_DIR_NAMES = new Set(['__tests__', '__mocks__', 'test', 'tests']);
const TEST_FILE_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/i;

export const CATEGORIES = Object.freeze({
  tiny_font: Object.freeze({
    id: 'tiny_font',
    label: 'Tiny Font Sizes (<=12px / <=0.75rem)',
    zhLabel: '极小字号 (<=12px)',
    maxPenalty: 25,
  }),
  low_contrast_and_legacy_vars: Object.freeze({
    id: 'low_contrast_and_legacy_vars',
    label: 'Low-Contrast Grays & Legacy CSS Vars',
    zhLabel: '低对比灰阶与旧版 CSS 变量',
    maxPenalty: 20,
  }),
  missing_csrf_fetch: Object.freeze({
    id: 'missing_csrf_fetch',
    label: 'Mutating fetch() Missing X-XSRF-TOKEN',
    zhLabel: '手写写请求缺失 CSRF 头',
    maxPenalty: 25,
  }),
  dev_jargon_mock: Object.freeze({
    id: 'dev_jargon_mock',
    label: 'User-Facing Dev Jargon & Mock Markers',
    zhLabel: '研发黑话与硬编码假数据标记',
    maxPenalty: 15,
  }),
  native_ui_emoji: Object.freeze({
    id: 'native_ui_emoji',
    label: 'Native Unicode Emoji as UI Icons',
    zhLabel: '界面原生 Emoji 图标',
    maxPenalty: 15,
  }),
});

const CATEGORY_ORDER = Object.keys(CATEGORIES);

const KNOWN_IMPORTED_CSRF_HELPERS = new Set([
  'csrfheaders',
  'getcsrfheaders',
  'withcsrfheaders',
  'buildcsrfheaders',
  'createcsrfheaders',
  'buildauthheaders',
  'authheaders',
  'buildheaders',
  'getcsrftoken',
  'readcsrftoken',
  'ensurecsrftoken',
  'xsrfheaders',
  'getxsrftoken',
  'withxsrf',
  'withcsrf',
]);

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'typeof',
  'void',
  'delete',
  'in',
  'instanceof',
  'new',
  'of',
  'await',
  'yield',
  'else',
  'do',
]);

const HARD_JARGON_RULES = [
  {
    rule: 'jargon_provider_mock',
    regex: /provider\s*=\s*mock/gi,
    label: 'provider=mock',
    message: 'User-facing dev jargon "provider=mock" detected',
  },
  {
    rule: 'jargon_mock_reply',
    regex: /【模拟回复/g,
    label: '【模拟回复',
    message: 'User-facing mock reply marker "【模拟回复" detected',
  },
  {
    rule: 'jargon_demo_prefix',
    regex: /演示\s*·/g,
    label: '演示 · ',
    message: 'User-facing demo prefix "演示 ·" detected',
  },
  {
    rule: 'jargon_hardcoded_520min',
    regex: /520\s*分钟/g,
    label: '520 分钟',
    message: 'Hardcoded fake duration "520 分钟" detected',
  },
  {
    rule: 'jargon_ulid',
    regex: /26-char\s+ULID/gi,
    label: '26-char ULID',
    message: 'User-facing dev jargon "26-char ULID" detected',
  },
  {
    rule: 'jargon_confirm_apply',
    regex: /\bConfirm\s+Apply\b/g,
    label: 'Confirm Apply',
    message: 'User-facing internal protocol jargon "Confirm Apply" detected',
  },
];

// Matches true native UI emojis (Emoji_Presentation, supplementary-plane Extended_Pictographic,
// explicit FE0F pictographs, standalone icon dingbats, ZWJ sequences, keycaps, flags) while
// excluding standard typographic symbols like ©, ®, ™, ↩, ↗, ▶, ▪ when not forced to emoji presentation.
const NATIVE_EMOJI_RE =
  /(?:(?:\p{Emoji_Presentation}|(?=\p{Extended_Pictographic})[\u{1F000}-\u{1FAFF}]|\p{Extended_Pictographic}\uFE0F|[\u23F1\u23F2\u26A0\u2699\u2764\u2600\u2601\u260E\u2709\u2702\u270F])(?:\uFE0F|\p{Emoji_Modifier})*(?:\u200D(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*))*|[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}{2})/gu;

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function buildLineIndex(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLineCol(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIdx = Math.max(0, lo - 1);
  return {
    line: lineIdx + 1,
    col: offset - lineStarts[lineIdx] + 1,
  };
}

function getLineSnippet(source, lineStarts, lineNumber, maxLen = 140) {
  const idx = lineNumber - 1;
  if (idx < 0 || idx >= lineStarts.length) return '';
  const start = lineStarts[idx];
  const rawEnd = idx + 1 < lineStarts.length ? lineStarts[idx + 1] - 1 : source.length;
  let line = source.slice(start, rawEnd).replace(/\r$/, '').trim();
  if (line.length > maxLen) {
    line = `${line.slice(0, maxLen - 1)}…`;
  }
  return line;
}

/**
 * Replaces every UTF-16 `[start, end)` range with ASCII spaces (preserving `\n` and exact
 * UTF-16 code-unit offsets even when comments contain surrogate-pair emojis).
 */
function applyMaskedRanges(source, ranges) {
  if (ranges.length === 0) return source;
  const parts = [];
  let cursor = 0;
  for (let i = 0; i < ranges.length; i += 1) {
    const [start, end] = ranges[i];
    if (start > cursor) {
      parts.push(source.slice(cursor, start));
    }
    if (end > start) {
      parts.push(source.slice(start, end).replace(/[^\n]/g, ' '));
    }
    if (end > cursor) cursor = end;
  }
  if (cursor < source.length) {
    parts.push(source.slice(cursor));
  }
  return parts.join('');
}

function isIdentChar(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  );
}

/**
 * Checks whether a single/double quote at `quoteIdx` closes on the same line.
 * Prevents apostrophes in JSX text (e.g. `<p>Don't panic</p>`) from swallowing subsequent lines.
 */
function findClosingQuoteOnLine(source, quoteIdx, quoteChar) {
  for (let i = quoteIdx + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\n') return -1;
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === quoteChar) return i;
  }
  return -1;
}

/**
 * Checks whether a `/` at `slashIdx` starts a JS RegExp literal rather than division or JSX tag.
 */
function canStartRegex(source, slashIdx, prevTokenType, prevWord) {
  if (slashIdx > 0 && source[slashIdx - 1] === '<') return false; // JSX closing tag `</div>`
  if (slashIdx + 1 < source.length && source[slashIdx + 1] === '>') return false; // JSX self-close `/>`
  if (prevTokenType === 'start' || prevTokenType === 'punct-expr') return true;
  if (prevTokenType === 'word' && REGEX_PRECEDING_KEYWORDS.has(prevWord)) return true;
  return false;
}

/**
 * Attempts to scan a JS RegExp literal starting at `slashIdx`. Returns end index (exclusive) or -1.
 */
function tryScanRegexLiteral(source, slashIdx) {
  let inCharClass = false;
  for (let i = slashIdx + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\n' || ch === '\r') return -1;
    if (ch === '\\') {
      if (i + 1 >= source.length || source[i + 1] === '\n') return -1;
      i += 1;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === ']') {
      inCharClass = false;
      continue;
    }
    if (ch === '/' && !inCharClass) {
      let end = i + 1;
      while (end < source.length && /[dgimsuvy]/.test(source[end])) {
        end += 1;
      }
      // If immediately followed by an identifier character, not a valid regex terminator
      if (end < source.length && isIdentChar(source[end])) return -1;
      return end;
    }
  }
  return -1;
}

/**
 * Single-pass offset-preserving lexer for JS/TS/JSX/TSX.
 * Produces:
 *  - `noComments`: source with all `//` and `/* ... *\/` comments replaced by spaces (preserving `\n`)
 *  - `noCommentsNoRegex`: additionally replaces RegExp literal bodies with spaces
 *  - `stringRanges`: array of `{ start, end, quote }` for string & template quasi ranges
 *  - `regexRanges`: array of `{ start, end }` for RegExp literals
 */
function lexJsLike(source) {
  const len = source.length;
  const commentRanges = [];
  const commentAndRegexRanges = [];
  const stringRanges = [];
  const regexRanges = [];

  // Track template literal nesting: each entry is open brace depth inside `${ ... }`
  const templateBraceDepths = [];
  let prevTokenType = 'start';
  let prevWord = '';

  let i = 0;
  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // 1. Line comment `// ...` (guard bare URL schemes like `https://` in JSX text)
    if (ch === '/' && next === '/') {
      const before = source.slice(Math.max(0, i - 12), i);
      const looksLikeUrlScheme = /[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(before);
      if (!looksLikeUrlScheme) {
        const start = i;
        i += 2;
        while (i < len && source[i] !== '\n') i += 1;
        commentRanges.push([start, i]);
        commentAndRegexRanges.push([start, i]);
        continue;
      }
    }

    // 2. Block comment `/* ... */` (also covers JSX `{/* ... */}`)
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(source[i] === '*' && i + 1 < len && source[i + 1] === '/')) {
        i += 1;
      }
      if (i < len) i += 2;
      commentRanges.push([start, i]);
      commentAndRegexRanges.push([start, i]);
      continue;
    }

    // 3. Single or double quoted string
    if (ch === "'" || ch === '"') {
      // Avoid apostrophe contractions inside JSX text like `Don't`
      const isContraction =
        ch === "'" &&
        i > 0 &&
        i + 1 < len &&
        /[A-Za-z]/.test(source[i - 1]) &&
        /[A-Za-z]/.test(source[i + 1]);
      const closeIdx = isContraction ? -1 : findClosingQuoteOnLine(source, i, ch);
      if (closeIdx !== -1) {
        stringRanges.push({ start: i, end: closeIdx + 1, quote: ch });
        i = closeIdx + 1;
        prevTokenType = 'literal';
        prevWord = '';
        continue;
      }
      i += 1;
      continue;
    }

    // 4. Template literal `` `...` ``
    if (ch === '`') {
      const quasiStart = i;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '`') {
          i += 1;
          stringRanges.push({ start: quasiStart, end: i, quote: '`' });
          break;
        }
        if (source[i] === '$' && i + 1 < len && source[i + 1] === '{') {
          stringRanges.push({ start: quasiStart, end: i, quote: '`' });
          templateBraceDepths.push(0);
          i += 2;
          prevTokenType = 'punct-expr';
          prevWord = '';
          break;
        }
        i += 1;
      }
      if (templateBraceDepths.length === 0) {
        prevTokenType = 'literal';
        prevWord = '';
      }
      continue;
    }

    // Resume template literal after matching `}`
    if (templateBraceDepths.length > 0) {
      if (ch === '{') {
        templateBraceDepths[templateBraceDepths.length - 1] += 1;
        prevTokenType = 'punct-expr';
        prevWord = '';
        i += 1;
        continue;
      }
      if (ch === '}') {
        const top = templateBraceDepths[templateBraceDepths.length - 1];
        if (top > 0) {
          templateBraceDepths[templateBraceDepths.length - 1] = top - 1;
          prevTokenType = 'close';
          prevWord = '';
          i += 1;
          continue;
        }
        templateBraceDepths.pop();
        const quasiStart = i;
        i += 1;
        while (i < len) {
          if (source[i] === '\\') {
            i += 2;
            continue;
          }
          if (source[i] === '`') {
            i += 1;
            stringRanges.push({ start: quasiStart, end: i, quote: '`' });
            prevTokenType = 'literal';
            prevWord = '';
            break;
          }
          if (source[i] === '$' && i + 1 < len && source[i + 1] === '{') {
            stringRanges.push({ start: quasiStart, end: i, quote: '`' });
            templateBraceDepths.push(0);
            i += 2;
            prevTokenType = 'punct-expr';
            prevWord = '';
            break;
          }
          i += 1;
        }
        continue;
      }
    }

    // 5. RegExp literal `/pattern/flags`
    if (ch === '/' && canStartRegex(source, i, prevTokenType, prevWord)) {
      const regexEnd = tryScanRegexLiteral(source, i);
      if (regexEnd !== -1) {
        regexRanges.push({ start: i, end: regexEnd });
        commentAndRegexRanges.push([i + 1, regexEnd]);
        i = regexEnd;
        prevTokenType = 'literal';
        prevWord = '';
        continue;
      }
    }

    // 6. Track previous token for accurate regex disambiguation
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (isIdentChar(ch)) {
      const start = i;
      while (i < len && isIdentChar(source[i])) i += 1;
      prevTokenType = 'word';
      prevWord = source.slice(start, i);
      continue;
    }

    if (ch === '=' && next === '>') {
      prevTokenType = 'punct-expr';
      prevWord = '=>';
      i += 2;
      continue;
    }

    if ('([{,;:?=!&|^~+*%'.includes(ch) || ch === '-') {
      prevTokenType = 'punct-expr';
      prevWord = ch;
      i += 1;
      continue;
    }

    prevTokenType = 'other';
    prevWord = ch;
    i += 1;
  }

  return {
    noComments: applyMaskedRanges(source, commentRanges),
    noCommentsNoRegex: applyMaskedRanges(source, commentAndRegexRanges),
    stringRanges,
    regexRanges,
  };
}

function isOffsetInsideRanges(ranges, offset) {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const r = ranges[mid];
    if (offset < r.start) {
      hi = mid - 1;
    } else if (offset >= r.end) {
      lo = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

function findRangeAtOffset(ranges, offset) {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const r = ranges[mid];
    if (offset < r.start) {
      hi = mid - 1;
    } else if (offset >= r.end) {
      lo = mid + 1;
    } else {
      return r;
    }
  }
  return null;
}

function maskCssComments(source) {
  const len = source.length;
  const commentRanges = [];
  let i = 0;
  while (i < len) {
    const ch = source[i];
    if (ch === "'" || ch === '"') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '/' && i + 1 < len && source[i + 1] === '*') {
      const start = i;
      i += 2;
      while (i < len && !(source[i] === '*' && i + 1 < len && source[i + 1] === '/')) {
        i += 1;
      }
      if (i < len) i += 2;
      commentRanges.push([start, i]);
      continue;
    }
    i += 1;
  }
  return applyMaskedRanges(source, commentRanges);
}

function maskHtmlComments(source) {
  const ranges = [];
  const re = /<!--[\s\S]*?-->/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return applyMaskedRanges(source, ranges);
}

/**
 * Finds the matching closing delimiter (`)`, `}`, `]`) starting at `openIdx` inside comment-stripped JS.
 */
function findMatchingDelimiter(code, openIdx, openChar, closeChar) {
  let depth = 0;
  let i = openIdx;
  const len = code.length;
  while (i < len) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (q === '`' && code[i] === '$' && i + 1 < len && code[i + 1] === '{') {
          const innerClose = findMatchingDelimiter(code, i + 1, '{', '}');
          if (innerClose === -1) return -1;
          i = innerClose + 1;
          continue;
        }
        if (code[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

/**
 * Splits a comma-separated argument list at top-level nesting depth.
 */
function splitTopLevelArgs(argList) {
  const args = [];
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let start = 0;
  let i = 0;
  const len = argList.length;

  while (i < len) {
    const ch = argList[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (argList[i] === '\\') {
          i += 2;
          continue;
        }
        if (q === '`' && argList[i] === '$' && i + 1 < len && argList[i + 1] === '{') {
          const close = findMatchingDelimiter(argList, i + 1, '{', '}');
          if (close === -1) break;
          i = close + 1;
          continue;
        }
        if (argList[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '(') depthParen += 1;
    else if (ch === ')') depthParen -= 1;
    else if (ch === '{') depthBrace += 1;
    else if (ch === '}') depthBrace -= 1;
    else if (ch === '[') depthBracket += 1;
    else if (ch === ']') depthBracket -= 1;
    else if (ch === ',' && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      args.push(argList.slice(start, i).trim());
      start = i + 1;
    }
    i += 1;
  }

  const tail = argList.slice(start).trim();
  if (tail.length > 0) args.push(tail);
  return args;
}

/**
 * Extracts top-level properties and spread identifiers from an object literal string `{ ... }`.
 */
function parseObjectLiteralProperties(objText) {
  const trimmed = objText.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return null;
  }
  const inner = trimmed.slice(1, -1);
  const parts = splitTopLevelArgs(inner);
  const props = new Map();
  const spreads = [];

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    if (part.startsWith('...')) {
      spreads.push(part.slice(3).trim());
      continue;
    }
    // Find top-level `:` separating key and value
    let depthParen = 0;
    let depthBrace = 0;
    let depthBracket = 0;
    let colonIdx = -1;
    for (let i = 0; i < part.length; i += 1) {
      const ch = part[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        const q = ch;
        i += 1;
        while (i < part.length) {
          if (part[i] === '\\') {
            i += 2;
            continue;
          }
          if (part[i] === q) break;
          i += 1;
        }
        continue;
      }
      if (ch === '(') depthParen += 1;
      else if (ch === ')') depthParen -= 1;
      else if (ch === '{') depthBrace += 1;
      else if (ch === '}') depthBrace -= 1;
      else if (ch === '[') depthBracket += 1;
      else if (ch === ']') depthBracket -= 1;
      else if (ch === ':' && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
        colonIdx = i;
        break;
      }
    }

    if (colonIdx === -1) {
      // Shorthand property, e.g. `headers` or `method`
      const identMatch = part.match(/^([A-Za-z_$][\w$]*)$/);
      if (identMatch) {
        props.set(identMatch[1], { rawKey: identMatch[1], value: identMatch[1], shorthand: true });
      }
    } else {
      const rawKey = part.slice(0, colonIdx).trim();
      const value = part.slice(colonIdx + 1).trim();
      const unquotedKey = rawKey.replace(/^['"`]|['"`]$/g, '');
      props.set(unquotedKey, { rawKey, value, shorthand: false });
    }
  }

  return { props, spreads };
}

/**
 * Extracts enclosing function body text prior to `callOffset` so variable analysis stays strictly local.
 */
function extractEnclosingScopeBefore(code, callOffset) {
  let depth = 0;
  let lastFunctionStart = -1;

  for (let i = callOffset - 1; i >= 0; i -= 1) {
    const ch = code[i];
    if (ch === '}') {
      depth += 1;
    } else if (ch === '{') {
      if (depth > 0) {
        depth -= 1;
      } else {
        // Opening brace of an enclosing block; check if it belongs to a function/method/arrow
        const prefix = code.slice(Math.max(0, i - 160), i);
        if (
          /(?:function\b[^;{}]*\)\s*(?::[^;{}]*)?$|=>\s*$|\)\s*(?::[^;{}]*)?$)/.test(prefix) &&
          !/\b(?:if|for|while|switch|catch|with)\s*\([^)]*\)\s*$/.test(prefix)
        ) {
          lastFunctionStart = i;
          break;
        }
      }
    }
  }

  const start = lastFunctionStart !== -1 ? lastFunctionStart : Math.max(0, callOffset - 2500);
  return code.slice(start, callOffset);
}

/**
 * Analyzes same-file CSRF constants and helper functions.
 */
function analyzeFileCsrfContext(code) {
  const csrfHeaderAliases = new Set();
  const constRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=\s*['"`](x-xsrf-token)['"`]/gi;
  let m;
  while ((m = constRe.exec(code)) !== null) {
    csrfHeaderAliases.add(m[1]);
  }

  // Collect function bodies defined in the same file (linear scan to avoid regex backtracking)
  const localHelpers = new Map();
  const fnDeclRe = /\b(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(?:<[^>\n]*>)?\s*\(/g;
  while ((m = fnDeclRe.exec(code)) !== null) {
    const fnName = m[1];
    const openParen = m.index + m[0].length - 1;
    const closeParen = findMatchingDelimiter(code, openParen, '(', ')');
    if (closeParen === -1) continue;
    const braceIdx = code.indexOf('{', closeParen + 1);
    if (braceIdx === -1 || braceIdx - closeParen > 160) continue;
    if (code.slice(closeParen + 1, braceIdx).includes(';')) continue;
    const closeIdx = findMatchingDelimiter(code, braceIdx, '{', '}');
    if (closeIdx !== -1) {
      localHelpers.set(fnName, code.slice(braceIdx, closeIdx + 1));
    }
  }

  const arrowDeclRe = /\b(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n;]{1,80})?=\s*(?:async\s+)?(?:<[^>\n]*>)?\(/g;
  while ((m = arrowDeclRe.exec(code)) !== null) {
    const fnName = m[1];
    const openParen = m.index + m[0].length - 1;
    const closeParen = findMatchingDelimiter(code, openParen, '(', ')');
    if (closeParen === -1) continue;
    const afterParen = code.slice(closeParen + 1, closeParen + 120);
    const arrowMatch = afterParen.match(/^(?:\s*:\s*[^=;\n]+)?\s*=>\s*\{/);
    if (!arrowMatch) continue;
    const braceIdx = closeParen + 1 + arrowMatch[0].length - 1;
    const closeIdx = findMatchingDelimiter(code, braceIdx, '{', '}');
    if (closeIdx !== -1) {
      localHelpers.set(fnName, code.slice(braceIdx, closeIdx + 1));
    }
  }

  const aliasPattern =
    csrfHeaderAliases.size > 0
      ? new RegExp(`\\b(?:${[...csrfHeaderAliases].map(escapeRegExp).join('|')})\\b`)
      : null;

  const helperSetsCsrf = new Map();
  const helperSetsCreds = new Map();

  for (const [name, body] of localHelpers.entries()) {
    const directCsrf =
      /x-xsrf-token/i.test(body) || (aliasPattern !== null && aliasPattern.test(body));
    helperSetsCsrf.set(name, directCsrf);
    helperSetsCreds.set(name, /\bcredentials\s*:\s*['"`]include['"`]/.test(body));
  }

  // Propagate 1 hop for helpers calling other same-file helpers
  for (let pass = 0; pass < 2; pass += 1) {
    for (const [name, body] of localHelpers.entries()) {
      if (!helperSetsCsrf.get(name)) {
        for (const [otherName, otherSets] of helperSetsCsrf.entries()) {
          if (otherSets && otherName !== name && new RegExp(`\\b${escapeRegExp(otherName)}\\s*\\(`).test(body)) {
            helperSetsCsrf.set(name, true);
            break;
          }
        }
      }
    }
  }

  return {
    csrfHeaderAliases,
    aliasPattern,
    localHelpers,
    helperSetsCsrf,
    helperSetsCreds,
  };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function expressionSetsCsrf(expr, ctx, scopeBefore) {
  if (!expr) return false;

  // 1. Literal header key `X-XSRF-TOKEN` or known alias `[CSRF_HEADER]`
  if (/x-xsrf-token/i.test(expr)) return true;
  if (ctx.aliasPattern && ctx.aliasPattern.test(expr)) return true;

  // 2. Call to a same-file verified helper or a known imported CSRF helper
  const callRe = /\b([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = callRe.exec(expr)) !== null) {
    const fn = m[1];
    if (ctx.localHelpers.has(fn)) {
      if (ctx.helperSetsCsrf.get(fn)) return true;
    } else if (KNOWN_IMPORTED_CSRF_HELPERS.has(fn.toLowerCase())) {
      return true;
    }
  }

  // 3. Reference to a local variable (e.g. `headers`, `myHeaders`, `{ ...hdrs }`)
  const varNames = new Set();
  const singleIdent = expr.trim().match(/^([A-Za-z_$][\w$]*)$/);
  if (singleIdent) {
    varNames.add(singleIdent[1]);
  }
  const spreadRe = /\.\.\.\s*([A-Za-z_$][\w$]*)/g;
  while ((m = spreadRe.exec(expr)) !== null) {
    varNames.add(m[1]);
  }

  for (const varName of varNames) {
    if (localVarCarriesCsrf(varName, ctx, scopeBefore)) {
      return true;
    }
  }

  return false;
}

function localVarCarriesCsrf(varName, ctx, scopeBefore) {
  if (!scopeBefore || !varName) return false;
  const esc = escapeRegExp(varName);

  // Direct mutation: `headers['X-XSRF-TOKEN'] = ...`, `headers[CSRF_HEADER] = ...`, `headers.set('X-XSRF-TOKEN', ...)`
  if (new RegExp(`\\b${esc}\\s*\\[\\s*['"\`]x-xsrf-token['"\`]\\s*\\]\\s*=`, 'i').test(scopeBefore)) {
    return true;
  }
  if (new RegExp(`\\b${esc}\\s*\\.\\s*(?:set|append)\\s*\\(\\s*['"\`]x-xsrf-token['"\`]`, 'i').test(scopeBefore)) {
    return true;
  }
  for (const alias of ctx.csrfHeaderAliases) {
    const escAlias = escapeRegExp(alias);
    if (new RegExp(`\\b${esc}\\s*\\[\\s*${escAlias}\\s*\\]\\s*=`).test(scopeBefore)) return true;
    if (new RegExp(`\\b${esc}\\s*\\.\\s*(?:set|append)\\s*\\(\\s*${escAlias}\\b`).test(scopeBefore)) {
      return true;
    }
  }

  // `Object.assign(headers, ...)` mutation carrying CSRF
  const assignRe = new RegExp(`\\bObject\\.assign\\s*\\(\\s*${esc}\\s*,`, 'g');
  let am;
  while ((am = assignRe.exec(scopeBefore)) !== null) {
    const openParen = scopeBefore.indexOf('(', am.index);
    const closeParen = findMatchingDelimiter(scopeBefore, openParen, '(', ')');
    if (closeParen !== -1) {
      const callBody = scopeBefore.slice(openParen + 1, closeParen);
      if (/x-xsrf-token/i.test(callBody)) return true;
      if (ctx.aliasPattern && ctx.aliasPattern.test(callBody)) return true;
      const helperCallRe = /\b([A-Za-z_$][\w$]*)\s*\(/g;
      let hc;
      while ((hc = helperCallRe.exec(callBody)) !== null) {
        const fn = hc[1];
        if (ctx.localHelpers.has(fn) ? ctx.helperSetsCsrf.get(fn) : KNOWN_IMPORTED_CSRF_HELPERS.has(fn.toLowerCase())) {
          return true;
        }
      }
    }
  }

  // Declaration assignment (linear scan up to `;` or balanced block end — zero regex backtracking):
  const declRe = new RegExp(`\\b(?:const|let|var)\\s+${esc}\\b`, 'g');
  let m;
  while ((m = declRe.exec(scopeBefore)) !== null) {
    const eqIdx = scopeBefore.indexOf('=', m.index + m[0].length);
    if (eqIdx === -1 || eqIdx - (m.index + m[0].length) > 100) continue;
    // Scan forward linearly to statement end (max 600 chars)
    let end = Math.min(scopeBefore.length, eqIdx + 600);
    let depth = 0;
    for (let k = eqIdx + 1; k < end; k += 1) {
      const ch = scopeBefore[k];
      if (ch === '{' || ch === '(' || ch === '[') depth += 1;
      else if (ch === '}' || ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
      else if (ch === ';' && depth === 0) {
        end = k;
        break;
      }
    }
    const rhs = scopeBefore.slice(eqIdx + 1, end);
    if (/x-xsrf-token/i.test(rhs)) return true;
    if (ctx.aliasPattern && ctx.aliasPattern.test(rhs)) return true;
    const callRe = /\b([A-Za-z_$][\w$]*)\s*\(/g;
    let cm;
    while ((cm = callRe.exec(rhs)) !== null) {
      const fn = cm[1];
      if (ctx.localHelpers.has(fn)) {
        if (ctx.helperSetsCsrf.get(fn)) return true;
      } else if (KNOWN_IMPORTED_CSRF_HELPERS.has(fn.toLowerCase())) {
        return true;
      }
    }
  }

  return false;
}

function findLocalObjectAssignment(varName, scopeBefore) {
  if (!varName || !scopeBefore) return null;
  const esc = escapeRegExp(varName);
  const re = new RegExp(`\\b(?:const|let|var)\\s+${esc}\\b[^=]*=\\s*\\{`, 'g');
  let lastMatch = null;
  let m;
  while ((m = re.exec(scopeBefore)) !== null) {
    lastMatch = m;
  }
  if (!lastMatch) return null;
  const braceStart = lastMatch.index + lastMatch[0].length - 1;
  const braceEnd = findMatchingDelimiter(scopeBefore, braceStart, '{', '}');
  if (braceEnd === -1) return null;
  return scopeBefore.slice(braceStart, braceEnd + 1);
}

function resolveLiteralMethod(expr, scopeBefore) {
  if (!expr) return null;
  const trimmed = expr.trim();
  const strMatch = trimmed.match(/^['"`]([A-Za-z]+)['"`]$/);
  if (strMatch) return strMatch[1].toUpperCase();

  // Simple local variable assignment: `const method = 'POST'`
  const identMatch = trimmed.match(/^([A-Za-z_$][\w$]*)$/);
  if (identMatch && scopeBefore) {
    const esc = escapeRegExp(identMatch[1]);
    const assignRe = new RegExp(`\\b(?:const|let|var)\\s+${esc}\\b[^=]*=\\s*['"\`]([A-Za-z]+)['"\`]`, 'g');
    let last = null;
    let m;
    while ((m = assignRe.exec(scopeBefore)) !== null) {
      last = m[1].toUpperCase();
    }
    if (last) return last;
  }
  return null;
}

function scanCsrfFetchCalls(code, source, lineStarts, stringRanges, relPath, findings, advisories, metrics) {
  if (!/\bfetch\s*\(/.test(code)) return;

  const ctx = analyzeFileCsrfContext(code);
  const fetchRe = /(?<![\w$.])(?:(?:window|globalThis)\.)?fetch\s*\(/g;
  let m;

  while ((m = fetchRe.exec(code)) !== null) {
    if (isOffsetInsideRanges(stringRanges, m.index)) continue;

    // Exclude function declarations like `function fetch(...)` or `async fetch(...)`
    const before = code.slice(Math.max(0, m.index - 24), m.index);
    if (/\b(?:function|class)\s+$/.test(before)) continue;

    const openParenIdx = m.index + m[0].length - 1;
    const closeParenIdx = findMatchingDelimiter(code, openParenIdx, '(', ')');
    if (closeParenIdx === -1) continue;

    const argsText = code.slice(openParenIdx + 1, closeParenIdx);
    const args = splitTopLevelArgs(argsText);
    metrics.totalFetchCalls += 1;

    if (args.length < 2) continue; // Default GET

    const optionsArg = args[1];
    const scopeBefore = extractEnclosingScopeBefore(code, m.index);

    let parsedOpts = parseObjectLiteralProperties(optionsArg);
    let resolvedOptionsExpr = optionsArg;

    // Support `fetch(url, initVar)` where `initVar` is defined as an object literal nearby
    if (!parsedOpts && /^[A-Za-z_$][\w$]*$/.test(optionsArg.trim())) {
      const assignedObj = findLocalObjectAssignment(optionsArg.trim(), scopeBefore);
      if (assignedObj) {
        resolvedOptionsExpr = assignedObj;
        parsedOpts = parseObjectLiteralProperties(assignedObj);
      }
    }

    if (!parsedOpts) continue;

    // Resolve HTTP method from options object (and any spread variables like `...init`)
    let method = null;
    let isDynamicMutatingWrapper = false;
    const methodProp = parsedOpts.props.get('method');

    if (methodProp) {
      method = resolveLiteralMethod(methodProp.value, scopeBefore);
      if (!method) {
        // Dynamic method variable (e.g. generic request wrapper `const method = options.method ?? 'GET'`)
        if (
          /\bmethod\s*!==?\s*['"`]GET['"`]/i.test(scopeBefore) ||
          /['"`](?:POST|PUT|PATCH|DELETE)['"`]/.test(scopeBefore)
        ) {
          isDynamicMutatingWrapper = true;
          method = 'DYNAMIC(POST/PUT/PATCH/DELETE)';
        }
      }
    } else if (parsedOpts.spreads.length > 0) {
      for (const spreadExpr of parsedOpts.spreads) {
        if (/^[A-Za-z_$][\w$]*$/.test(spreadExpr)) {
          const spreadObj = findLocalObjectAssignment(spreadExpr, scopeBefore);
          if (spreadObj) {
            const spreadParsed = parseObjectLiteralProperties(spreadObj);
            const spreadMethodProp = spreadParsed?.props.get('method');
            if (spreadMethodProp) {
              method = resolveLiteralMethod(spreadMethodProp.value, scopeBefore);
              if (method) break;
            }
          }
        }
      }
    }

    const isMutating = (method && MUTATING_METHODS.has(method)) || isDynamicMutatingWrapper;
    if (!isMutating) continue;

    metrics.mutatingFetchCalls += 1;

    // Determine CSRF header presence
    const headersProp = parsedOpts.props.get('headers');
    let hasCsrf = false;

    if (headersProp) {
      hasCsrf = expressionSetsCsrf(headersProp.value, ctx, scopeBefore);
    }

    // Check spread expressions (e.g. `{ ...init }` where `init` sets headers/CSRF)
    if (!hasCsrf && parsedOpts.spreads.length > 0) {
      for (const spreadExpr of parsedOpts.spreads) {
        if (expressionSetsCsrf(spreadExpr, ctx, scopeBefore)) {
          hasCsrf = true;
          break;
        }
        if (/^[A-Za-z_$][\w$]*$/.test(spreadExpr)) {
          const spreadObj = findLocalObjectAssignment(spreadExpr, scopeBefore);
          if (spreadObj && expressionSetsCsrf(spreadObj, ctx, scopeBefore)) {
            hasCsrf = true;
            break;
          }
        }
      }
    }

    // Check `credentials: 'include'`
    const credsProp = parsedOpts.props.get('credentials');
    let hasCredentialsInclude = Boolean(
      credsProp && /^['"`]include['"`]$/.test(credsProp.value.trim()),
    );
    if (!hasCredentialsInclude && parsedOpts.spreads.length > 0) {
      for (const spreadExpr of parsedOpts.spreads) {
        if (/^[A-Za-z_$][\w$]*$/.test(spreadExpr)) {
          const spreadObj = findLocalObjectAssignment(spreadExpr, scopeBefore);
          if (spreadObj && /\bcredentials\s*:\s*['"`]include['"`]/.test(spreadObj)) {
            hasCredentialsInclude = true;
            break;
          }
        }
      }
    }
    if (!hasCredentialsInclude && /\bcredentials\s*:\s*['"`]include['"`]/.test(resolvedOptionsExpr)) {
      hasCredentialsInclude = true;
    }

    const pos = offsetToLineCol(lineStarts, m.index);
    const snippet = getLineSnippet(source, lineStarts, pos.line);

    if (!hasCsrf) {
      metrics.missingCsrfCount += 1;
      if (!hasCredentialsInclude) metrics.missingCredentialsCount += 1;
      findings.push({
        category: 'missing_csrf_fetch',
        rule: 'missing_csrf_header',
        severity: 'error',
        file: relPath,
        line: pos.line,
        col: pos.col,
        match: `fetch(${args[0].slice(0, 48)}, { method: '${method}', ... })`,
        message: hasCredentialsInclude
          ? `Mutating fetch (${method}) missing X-XSRF-TOKEN header`
          : `Mutating fetch (${method}) missing X-XSRF-TOKEN header and missing credentials: 'include'`,
        snippet,
        meta: {
          method,
          missingCsrf: true,
          missingCredentials: !hasCredentialsInclude,
        },
      });
    } else if (!hasCredentialsInclude) {
      metrics.missingCredentialsOnlyCount += 1;
      advisories.push({
        category: 'missing_csrf_fetch',
        rule: 'missing_credentials_include',
        severity: 'warning',
        file: relPath,
        line: pos.line,
        col: pos.col,
        match: `fetch(${args[0].slice(0, 48)}, { method: '${method}', ... })`,
        message: `Mutating fetch (${method}) includes CSRF header but omits credentials: 'include'`,
        snippet,
        meta: {
          method,
          missingCsrf: false,
          missingCredentials: true,
        },
      });
    }
  }
}

function createEmptyMetrics() {
  return {
    tailwindPx: 0,
    tailwindRem: 0,
    cssFontSize: 0,
    jsStyleFontSize: 0,
    textXsAdvisory: 0,
    lowContrastGray: 0,
    legacyVarTotal: 0,
    legacyVarDefinitions: 0,
    legacyVarReferences: 0,
    legacyVarByPrefix: { fs: 0, gb: 0, m3: 0 },
    uniqueLegacyVars: new Set(),
    totalFetchCalls: 0,
    mutatingFetchCalls: 0,
    missingCsrfCount: 0,
    missingCredentialsCount: 0,
    missingCredentialsOnlyCount: 0,
    jargonByRule: {},
    jargonAdvisories: 0,
    nativeEmojiCount: 0,
    uniqueEmojis: new Set(),
  };
}

function mergeMetrics(target, delta) {
  target.tailwindPx += delta.tailwindPx;
  target.tailwindRem += delta.tailwindRem;
  target.cssFontSize += delta.cssFontSize;
  target.jsStyleFontSize += delta.jsStyleFontSize;
  target.textXsAdvisory += delta.textXsAdvisory;
  target.lowContrastGray += delta.lowContrastGray;
  target.legacyVarTotal += delta.legacyVarTotal;
  target.legacyVarDefinitions += delta.legacyVarDefinitions;
  target.legacyVarReferences += delta.legacyVarReferences;
  target.legacyVarByPrefix.fs += delta.legacyVarByPrefix.fs;
  target.legacyVarByPrefix.gb += delta.legacyVarByPrefix.gb;
  target.legacyVarByPrefix.m3 += delta.legacyVarByPrefix.m3;
  for (const v of delta.uniqueLegacyVars) target.uniqueLegacyVars.add(v);
  target.totalFetchCalls += delta.totalFetchCalls;
  target.mutatingFetchCalls += delta.mutatingFetchCalls;
  target.missingCsrfCount += delta.missingCsrfCount;
  target.missingCredentialsCount += delta.missingCredentialsCount;
  target.missingCredentialsOnlyCount += delta.missingCredentialsOnlyCount;
  for (const [k, v] of Object.entries(delta.jargonByRule)) {
    target.jargonByRule[k] = (target.jargonByRule[k] || 0) + v;
  }
  target.jargonAdvisories += delta.jargonAdvisories;
  target.nativeEmojiCount += delta.nativeEmojiCount;
  for (const e of delta.uniqueEmojis) target.uniqueEmojis.add(e);
}

/**
 * Checks whether a `sv-\d+` match is embedded in natural-language/UI prose rather than a standalone API protocol token.
 */
function isProseSvVersionLeak(source, matchIndex, matchText, stringRanges) {
  const range = findRangeAtOffset(stringRanges, matchIndex);
  if (range) {
    const inner = source.slice(range.start + 1, range.end - 1).trim();
    // Exact protocol token like `'sv-5'` or `'sv-12'` -> NOT a user-facing leak
    if (/^sv-\d+$/.test(inner)) return false;
    // Mixed with CJK or surrounding words -> user-facing prose leak
    if (/[\u4e00-\u9fff]/.test(inner) || inner.split(/\s+/).length >= 3) return true;
    return false;
  }
  // Outside JS string (e.g. JSX text or HTML text): check immediate line context for CJK/prose
  const lineStart = source.lastIndexOf('\n', matchIndex) + 1;
  const lineEndIdx = source.indexOf('\n', matchIndex);
  const lineText = source.slice(lineStart, lineEndIdx === -1 ? source.length : lineEndIdx);
  return /[\u4e00-\u9fff]/.test(lineText) && !/sourceVersion|baseVersion|currentVersion|requestedVersion|versionBefore/.test(lineText);
}

/**
 * Checks whether an emoji inside a `.ts`/`.js` file is only inside a `console.*(...)` debug call.
 */
function isInsideConsoleLogCall(code, offset) {
  const windowStart = Math.max(0, offset - 120);
  const before = code.slice(windowStart, offset);
  return /\bconsole\.(?:log|info|warn|error|debug|trace)\s*\([^)]*$/.test(before);
}

/**
 * Scans a single source file's contents for all 5 frontend quality categories.
 */
export function scanFileContent(source, filePath, options = {}) {
  const ext = path.extname(filePath).toLowerCase();
  const relPath = options.displayPath ?? filePath;

  if (ext === '.html') {
    return scanHtmlContent(source, relPath, options);
  }

  const findings = [];
  const advisories = [];
  const metrics = createEmptyMetrics();
  const lineStarts = buildLineIndex(source);

  let noComments = source;
  let noCommentsNoRegex = source;
  let stringRanges = [];

  if (JS_LIKE_EXTENSIONS.has(ext)) {
    const lexed = lexJsLike(source);
    noComments = lexed.noComments;
    noCommentsNoRegex = lexed.noCommentsNoRegex;
    stringRanges = lexed.stringRanges;
  } else if (ext === '.css') {
    noComments = maskCssComments(source);
    noCommentsNoRegex = noComments;
  }

  // ---------------------------------------------------------------------------
  // 1. Tiny Font Sizes (`tiny_font`)
  // ---------------------------------------------------------------------------
  // 1a. Tailwind arbitrary pixel sizes: `text-[10px]`, `text-[11.5px]`, `sm:text-[12px]`
  const twPxRe = /(?<![a-zA-Z0-9_-])(?:[a-z0-9-]+:)*text-\[(\d+(?:\.\d+)?)px\]/g;
  let m;
  while ((m = twPxRe.exec(noCommentsNoRegex)) !== null) {
    const val = Number.parseFloat(m[1]);
    if (val > 0 && val <= 12) {
      metrics.tailwindPx += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'tiny_font',
        rule: 'tiny_font_tailwind_px',
        severity: 'error',
        file: relPath,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Tiny Tailwind arbitrary font size "${m[0]}" (${val}px <= 12px floor)`,
        snippet: getLineSnippet(source, lineStarts, pos.line),
        meta: { px: val },
      });
    }
  }

  // 1b. Tailwind arbitrary rem sizes: `text-[0.75rem]` (<= 0.75rem = 12px)
  const twRemRe = /(?<![a-zA-Z0-9_-])(?:[a-z0-9-]+:)*text-\[(\d+(?:\.\d+)?)rem\]/g;
  while ((m = twRemRe.exec(noCommentsNoRegex)) !== null) {
    const val = Number.parseFloat(m[1]);
    if (val > 0 && val <= 0.75) {
      metrics.tailwindRem += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'tiny_font',
        rule: 'tiny_font_tailwind_rem',
        severity: 'error',
        file: relPath,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Tiny Tailwind arbitrary font size "${m[0]}" (${round1(val * 16)}px <= 12px floor)`,
        snippet: getLineSnippet(source, lineStarts, pos.line),
        meta: { rem: val, pxEquivalent: round1(val * 16) },
      });
    }
  }

  // 1c. CSS / inline HTML `font-size: Npx | Nrem | Npt`
  const cssFontRe = /(?<![a-zA-Z0-9_-])font-size\s*:\s*(\d+(?:\.\d+)?)\s*(px|rem|pt)\b/gi;
  while ((m = cssFontRe.exec(noCommentsNoRegex)) !== null) {
    const val = Number.parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    const pxEquiv = unit === 'px' ? val : unit === 'rem' ? val * 16 : (val * 4) / 3;
    if (val > 0 && pxEquiv <= 12.0001) {
      metrics.cssFontSize += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'tiny_font',
        rule: 'tiny_font_css',
        severity: 'error',
        file: relPath,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Tiny CSS font-size "${m[0]}" (${round1(pxEquiv)}px <= 12px floor)`,
        snippet: getLineSnippet(source, lineStarts, pos.line),
        meta: { value: val, unit, pxEquivalent: round1(pxEquiv) },
      });
    }
  }

  // 1d. JS style object / ECharts / SVG prop `fontSize: 10|11|12`, `fontSize: '11px'`, `fontSize="10"`
  if (JS_LIKE_EXTENSIONS.has(ext)) {
    const jsFontRe =
      /\bfontSize\s*(?::\s*(?:['"`](\d+(?:\.\d+)?)\s*(px|rem|pt)?['"`]|(\d+(?:\.\d+)?)(?![\w.%]|\s*[/*+-]))|=\s*(?:['"](\d+(?:\.\d+)?)\s*(px|rem|pt)?['"]|\{\s*(?:['"`](\d+(?:\.\d+)?)\s*(px|rem|pt)?['"`]|(\d+(?:\.\d+)?))\s*\}))/g;
    while ((m = jsFontRe.exec(noCommentsNoRegex)) !== null) {
      const rawNum = m[1] || m[3] || m[4] || m[6] || m[8];
      const unit = (m[2] || m[5] || m[7] || 'px').toLowerCase();
      const val = Number.parseFloat(rawNum);
      const pxEquiv = unit === 'px' ? val : unit === 'rem' ? val * 16 : (val * 4) / 3;
      if (!Number.isNaN(val) && val > 0 && pxEquiv <= 12.0001) {
        metrics.jsStyleFontSize += 1;
        const pos = offsetToLineCol(lineStarts, m.index);
        findings.push({
          category: 'tiny_font',
          rule: 'tiny_font_js_style',
          severity: 'error',
          file: relPath,
          line: pos.line,
          col: pos.col,
          match: m[0],
          message: `Tiny JS/SVG fontSize "${m[0]}" (${round1(pxEquiv)}px <= 12px floor)`,
          snippet: getLineSnippet(source, lineStarts, pos.line),
          meta: { value: val, unit, pxEquivalent: round1(pxEquiv) },
        });
      }
    }
  }

  // 1e. Separate advisory sub-metric for Tailwind `text-xs` (never conflated with <=12px hard violations)
  const textXsRe = /(?<![a-zA-Z0-9_-])(?:[a-z0-9-]+:)*text-xs(?![a-zA-Z0-9_-])/g;
  while ((m = textXsRe.exec(noCommentsNoRegex)) !== null) {
    metrics.textXsAdvisory += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    advisories.push({
      category: 'tiny_font',
      rule: 'tiny_font_text_xs',
      severity: 'warning',
      file: relPath,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Advisory: Tailwind "${m[0]}" (12px default) — prefer >=13px for Chinese labels`,
      snippet: getLineSnippet(source, lineStarts, pos.line),
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Low-Contrast Grays & Fragmented Legacy CSS Variables
  // ---------------------------------------------------------------------------
  const grayHexRe = /#(?:686e78|7a808b)(?:[0-9a-f]{2})?(?![0-9a-f])/gi;
  while ((m = grayHexRe.exec(noCommentsNoRegex)) !== null) {
    metrics.lowContrastGray += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'low_contrast_and_legacy_vars',
      rule: 'low_contrast_gray',
      severity: 'error',
      file: relPath,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Residual low-contrast gray "${m[0]}" fails WCAG AA >=4.5:1 threshold`,
      snippet: getLineSnippet(source, lineStarts, pos.line),
    });
  }

  const grayRgbRe = /\brgba?\(\s*(?:104\s*,\s*110\s*,\s*120|122\s*,\s*128\s*,\s*139)\b[^)]*\)/gi;
  while ((m = grayRgbRe.exec(noCommentsNoRegex)) !== null) {
    metrics.lowContrastGray += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'low_contrast_and_legacy_vars',
      rule: 'low_contrast_gray',
      severity: 'error',
      file: relPath,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Residual low-contrast gray "${m[0]}" fails WCAG AA >=4.5:1 threshold`,
      snippet: getLineSnippet(source, lineStarts, pos.line),
    });
  }

  const legacyVarRe = /(?<![a-zA-Z0-9_-])(--(fs|gb|m3)-[a-zA-Z0-9_-]+)/g;
  while ((m = legacyVarRe.exec(noCommentsNoRegex)) !== null) {
    const varName = m[1];
    const prefix = m[2];
    const beforeSlice = noCommentsNoRegex.slice(Math.max(0, m.index - 8), m.index);
    const afterSlice = noCommentsNoRegex.slice(m.index + varName.length, m.index + varName.length + 12);
    const isInVarFn = /var\(\s*$/.test(beforeSlice);
    const isDefinition = !isInVarFn && /^['"`]?\s*:/.test(afterSlice);

    metrics.legacyVarTotal += 1;
    metrics.legacyVarByPrefix[prefix] += 1;
    metrics.uniqueLegacyVars.add(varName);
    if (isDefinition) metrics.legacyVarDefinitions += 1;
    else metrics.legacyVarReferences += 1;

    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'low_contrast_and_legacy_vars',
      rule: isDefinition ? 'legacy_css_var_def' : 'legacy_css_var_ref',
      severity: 'error',
      file: relPath,
      line: pos.line,
      col: pos.col,
      match: varName,
      message: isDefinition
        ? `Legacy CSS variable definition "${varName}" (migrate to unified --gr-* / --bg-* tokens)`
        : `Legacy CSS variable reference "${varName}" (migrate to unified --gr-* / --bg-* tokens)`,
      snippet: getLineSnippet(source, lineStarts, pos.line),
      meta: { prefix: `--${prefix}-*`, kind: isDefinition ? 'definition' : 'reference' },
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Hand-Written Mutating `fetch()` Missing `X-XSRF-TOKEN`
  // ---------------------------------------------------------------------------
  if (JS_LIKE_EXTENSIONS.has(ext)) {
    scanCsrfFetchCalls(
      noComments,
      source,
      lineStarts,
      stringRanges,
      relPath,
      findings,
      advisories,
      metrics,
    );
  }

  // ---------------------------------------------------------------------------
  // 4. User-Facing Dev Jargon & Fake-Data Markers (`dev_jargon_mock`)
  // ---------------------------------------------------------------------------
  for (const spec of HARD_JARGON_RULES) {
    const re = new RegExp(spec.regex.source, spec.regex.flags);
    while ((m = re.exec(noCommentsNoRegex)) !== null) {
      metrics.jargonByRule[spec.rule] = (metrics.jargonByRule[spec.rule] || 0) + 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'dev_jargon_mock',
        rule: spec.rule,
        severity: 'error',
        file: relPath,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: spec.message,
        snippet: getLineSnippet(source, lineStarts, pos.line),
      });
    }
  }

  // Advisory jargon checks (`离线高保真模拟器` and prose-embedded `sv-\d+`)
  const offlineSimRe = /离线高保真模拟器/g;
  while ((m = offlineSimRe.exec(noCommentsNoRegex)) !== null) {
    metrics.jargonAdvisories += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    advisories.push({
      category: 'dev_jargon_mock',
      rule: 'jargon_offline_simulator',
      severity: 'warning',
      file: relPath,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: 'Advisory: user-facing wording "离线高保真模拟器" detected',
      snippet: getLineSnippet(source, lineStarts, pos.line),
    });
  }

  const svLeakRe = /\bsv-\d+\b/g;
  while ((m = svLeakRe.exec(noCommentsNoRegex)) !== null) {
    if (isProseSvVersionLeak(source, m.index, m[0], stringRanges)) {
      metrics.jargonAdvisories += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      advisories.push({
        category: 'dev_jargon_mock',
        rule: 'jargon_sv_version_leak',
        severity: 'warning',
        file: relPath,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Advisory: internal version identifier "${m[0]}" exposed inside user-facing copy`,
        snippet: getLineSnippet(source, lineStarts, pos.line),
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Native Unicode Emoji Used as UI Icons (`native_ui_emoji`)
  // ---------------------------------------------------------------------------
  const emojiRe = new RegExp(NATIVE_EMOJI_RE.source, NATIVE_EMOJI_RE.flags);
  while ((m = emojiRe.exec(noCommentsNoRegex)) !== null) {
    if (!UI_TEMPLATE_EXTENSIONS.has(ext) && isInsideConsoleLogCall(noCommentsNoRegex, m.index)) {
      continue;
    }
    // In plain `.ts`/`.js`, require the emoji to be inside a string/template literal (excludes stray symbols)
    if (JS_LIKE_EXTENSIONS.has(ext) && !UI_TEMPLATE_EXTENSIONS.has(ext)) {
      if (!isOffsetInsideRanges(stringRanges, m.index)) continue;
    }
    metrics.nativeEmojiCount += 1;
    metrics.uniqueEmojis.add(m[0]);
    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'native_ui_emoji',
      rule: 'native_ui_emoji',
      severity: 'error',
      file: relPath,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Native Unicode emoji "${m[0]}" used in UI copy/icon — replace with 16px Lucide icon`,
      snippet: getLineSnippet(source, lineStarts, pos.line),
    });
  }

  return { findings, advisories, metrics };
}

/**
 * Lightweight DOM / Rendered HTML inspector (`--dom-html`, `--live-url`, and `.html` source files).
 * Checks inline tiny font sizes, low-contrast hex/rgb colors, legacy CSS vars, residual jargon,
 * UI emojis in visible text/attributes, and inline `<script>` mutating `fetch()` calls.
 */
export function scanHtmlContent(html, sourceLabel = '<dom-html>', options = {}) {
  const findings = [];
  const advisories = [];
  const metrics = createEmptyMetrics();
  const lineStarts = buildLineIndex(html);
  const noComments = maskHtmlComments(html);

  // Separate `<script>` and `<style>` blocks while preserving exact UTF-16 offsets
  const scriptBlocks = [];
  const styleBlocks = [];
  const visibleMaskRanges = [];
  const scriptMaskRanges = [];

  const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(noComments)) !== null) {
    const bodyStart = m.index + m[0].indexOf('>') + 1;
    scriptBlocks.push({ start: bodyStart, content: m[1] });
    visibleMaskRanges.push([m.index, m.index + m[0].length]);
    scriptMaskRanges.push([bodyStart, bodyStart + m[1].length]);
  }

  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = styleRe.exec(noComments)) !== null) {
    const bodyStart = m.index + m[0].indexOf('>') + 1;
    styleBlocks.push({ start: bodyStart, content: m[1] });
    visibleMaskRanges.push([m.index, m.index + m[0].length]);
  }

  visibleMaskRanges.sort((a, b) => a[0] - b[0]);
  const visibleSurface = applyMaskedRanges(noComments, visibleMaskRanges);

  // Build style+markup surface with `<script>` bodies and `<style>` CSS comments masked
  const styleCommentRanges = [...scriptMaskRanges];
  for (const st of styleBlocks) {
    const cssCommentRe = /\/\*[\s\S]*?\*\//g;
    let cm;
    while ((cm = cssCommentRe.exec(st.content)) !== null) {
      styleCommentRanges.push([st.start + cm.index, st.start + cm.index + cm[0].length]);
    }
  }
  styleCommentRanges.sort((a, b) => a[0] - b[0]);
  const styleSurface = applyMaskedRanges(noComments, styleCommentRanges);

  // 1. Tiny fonts in HTML classes, `<style>`, inline `style="..."`, and SVG `font-size="..."`
  const twPxRe = /(?<![a-zA-Z0-9_-])(?:[a-z0-9-]+:)*text-\[(\d+(?:\.\d+)?)px\]/g;
  while ((m = twPxRe.exec(styleSurface)) !== null) {
    const val = Number.parseFloat(m[1]);
    if (val > 0 && val <= 12) {
      metrics.tailwindPx += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'tiny_font',
        rule: 'tiny_font_tailwind_px',
        severity: 'error',
        file: sourceLabel,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Tiny Tailwind class "${m[0]}" in HTML (${val}px <= 12px floor)`,
        snippet: getLineSnippet(html, lineStarts, pos.line),
        meta: { px: val },
      });
    }
  }

  const twRemRe = /(?<![a-zA-Z0-9_-])(?:[a-z0-9-]+:)*text-\[(\d+(?:\.\d+)?)rem\]/g;
  while ((m = twRemRe.exec(styleSurface)) !== null) {
    const val = Number.parseFloat(m[1]);
    if (val > 0 && val <= 0.75) {
      metrics.tailwindRem += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'tiny_font',
        rule: 'tiny_font_tailwind_rem',
        severity: 'error',
        file: sourceLabel,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Tiny Tailwind class "${m[0]}" in HTML (${round1(val * 16)}px <= 12px floor)`,
        snippet: getLineSnippet(html, lineStarts, pos.line),
        meta: { rem: val, pxEquivalent: round1(val * 16) },
      });
    }
  }

  const cssFontRe = /(?<![a-zA-Z0-9_-])font-size\s*:\s*(\d+(?:\.\d+)?)\s*(px|rem|pt)\b/gi;
  while ((m = cssFontRe.exec(styleSurface)) !== null) {
    const val = Number.parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    const pxEquiv = unit === 'px' ? val : unit === 'rem' ? val * 16 : (val * 4) / 3;
    if (val > 0 && pxEquiv <= 12.0001) {
      metrics.cssFontSize += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'tiny_font',
        rule: 'tiny_font_css',
        severity: 'error',
        file: sourceLabel,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Tiny inline/style font-size "${m[0]}" in HTML (${round1(pxEquiv)}px <= 12px floor)`,
        snippet: getLineSnippet(html, lineStarts, pos.line),
        meta: { value: val, unit, pxEquivalent: round1(pxEquiv) },
      });
    }
  }

  const svgAttrFontRe = /\bfont-size\s*=\s*['"](\d+(?:\.\d+)?)\s*(px|rem|pt)?['"]/gi;
  while ((m = svgAttrFontRe.exec(visibleSurface)) !== null) {
    const val = Number.parseFloat(m[1]);
    const unit = (m[2] || 'px').toLowerCase();
    const pxEquiv = unit === 'px' ? val : unit === 'rem' ? val * 16 : (val * 4) / 3;
    if (val > 0 && pxEquiv <= 12.0001) {
      metrics.cssFontSize += 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'tiny_font',
        rule: 'tiny_font_svg_attr',
        severity: 'error',
        file: sourceLabel,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `Tiny SVG font-size attribute "${m[0]}" (${round1(pxEquiv)}px <= 12px floor)`,
        snippet: getLineSnippet(html, lineStarts, pos.line),
        meta: { value: val, unit, pxEquivalent: round1(pxEquiv) },
      });
    }
  }

  const textXsRe = /(?<![a-zA-Z0-9_-])(?:[a-z0-9-]+:)*text-xs(?![a-zA-Z0-9_-])/g;
  while ((m = textXsRe.exec(styleSurface)) !== null) {
    metrics.textXsAdvisory += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    advisories.push({
      category: 'tiny_font',
      rule: 'tiny_font_text_xs',
      severity: 'warning',
      file: sourceLabel,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Advisory: Tailwind "${m[0]}" in HTML — prefer >=13px for Chinese labels`,
      snippet: getLineSnippet(html, lineStarts, pos.line),
    });
  }

  // 2. Low-contrast grays & legacy CSS variables in HTML styles/markup
  const grayHexRe = /#(?:686e78|7a808b)(?:[0-9a-f]{2})?(?![0-9a-f])/gi;
  while ((m = grayHexRe.exec(styleSurface)) !== null) {
    metrics.lowContrastGray += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'low_contrast_and_legacy_vars',
      rule: 'low_contrast_gray',
      severity: 'error',
      file: sourceLabel,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Residual low-contrast gray "${m[0]}" in HTML`,
      snippet: getLineSnippet(html, lineStarts, pos.line),
    });
  }

  const grayRgbRe = /\brgba?\(\s*(?:104\s*,\s*110\s*,\s*120|122\s*,\s*128\s*,\s*139)\b[^)]*\)/gi;
  while ((m = grayRgbRe.exec(styleSurface)) !== null) {
    metrics.lowContrastGray += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'low_contrast_and_legacy_vars',
      rule: 'low_contrast_gray',
      severity: 'error',
      file: sourceLabel,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Residual low-contrast gray "${m[0]}" in HTML`,
      snippet: getLineSnippet(html, lineStarts, pos.line),
    });
  }

  const legacyVarRe = /(?<![a-zA-Z0-9_-])(--(fs|gb|m3)-[a-zA-Z0-9_-]+)/g;
  while ((m = legacyVarRe.exec(styleSurface)) !== null) {
    const varName = m[1];
    const prefix = m[2];
    const beforeSlice = styleSurface.slice(Math.max(0, m.index - 8), m.index);
    const afterSlice = styleSurface.slice(m.index + varName.length, m.index + varName.length + 12);
    const isDefinition = !/var\(\s*$/.test(beforeSlice) && /^\s*:/.test(afterSlice);

    metrics.legacyVarTotal += 1;
    metrics.legacyVarByPrefix[prefix] += 1;
    metrics.uniqueLegacyVars.add(varName);
    if (isDefinition) metrics.legacyVarDefinitions += 1;
    else metrics.legacyVarReferences += 1;

    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'low_contrast_and_legacy_vars',
      rule: isDefinition ? 'legacy_css_var_def' : 'legacy_css_var_ref',
      severity: 'error',
      file: sourceLabel,
      line: pos.line,
      col: pos.col,
      match: varName,
      message: isDefinition
        ? `Legacy CSS variable definition "${varName}" in HTML`
        : `Legacy CSS variable reference "${varName}" in HTML`,
      snippet: getLineSnippet(html, lineStarts, pos.line),
      meta: { prefix: `--${prefix}-*`, kind: isDefinition ? 'definition' : 'reference' },
    });
  }

  // 3. Inline `<script>` CSRF fetch audit
  for (const sb of scriptBlocks) {
    if (!sb.content.trim()) continue;
    const lexed = lexJsLike(sb.content);
    const subFindings = [];
    const subAdvisories = [];
    const subLineStarts = buildLineIndex(sb.content);
    scanCsrfFetchCalls(
      lexed.noComments,
      sb.content,
      subLineStarts,
      lexed.stringRanges,
      sourceLabel,
      subFindings,
      subAdvisories,
      metrics,
    );
    const basePos = offsetToLineCol(lineStarts, sb.start);
    for (const f of subFindings) {
      f.line = basePos.line + f.line - 1;
      findings.push(f);
    }
    for (const a of subAdvisories) {
      a.line = basePos.line + a.line - 1;
      advisories.push(a);
    }
  }

  // 4. Visible HTML text & UI attributes for dev jargon / mock markers
  for (const spec of HARD_JARGON_RULES) {
    const re = new RegExp(spec.regex.source, spec.regex.flags);
    while ((m = re.exec(visibleSurface)) !== null) {
      metrics.jargonByRule[spec.rule] = (metrics.jargonByRule[spec.rule] || 0) + 1;
      const pos = offsetToLineCol(lineStarts, m.index);
      findings.push({
        category: 'dev_jargon_mock',
        rule: spec.rule,
        severity: 'error',
        file: sourceLabel,
        line: pos.line,
        col: pos.col,
        match: m[0],
        message: `${spec.message} (rendered HTML)`,
        snippet: getLineSnippet(html, lineStarts, pos.line),
      });
    }
  }

  const offlineSimRe = /离线高保真模拟器/g;
  while ((m = offlineSimRe.exec(visibleSurface)) !== null) {
    metrics.jargonAdvisories += 1;
    const pos = offsetToLineCol(lineStarts, m.index);
    advisories.push({
      category: 'dev_jargon_mock',
      rule: 'jargon_offline_simulator',
      severity: 'warning',
      file: sourceLabel,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: 'Advisory: user-facing wording "离线高保真模拟器" in rendered HTML',
      snippet: getLineSnippet(html, lineStarts, pos.line),
    });
  }

  // 5. Visible HTML text & UI attributes for native Unicode emojis
  const emojiRe = new RegExp(NATIVE_EMOJI_RE.source, NATIVE_EMOJI_RE.flags);
  while ((m = emojiRe.exec(visibleSurface)) !== null) {
    metrics.nativeEmojiCount += 1;
    metrics.uniqueEmojis.add(m[0]);
    const pos = offsetToLineCol(lineStarts, m.index);
    findings.push({
      category: 'native_ui_emoji',
      rule: 'native_ui_emoji',
      severity: 'error',
      file: sourceLabel,
      line: pos.line,
      col: pos.col,
      match: m[0],
      message: `Native Unicode emoji "${m[0]}" in rendered HTML — replace with Lucide SVG icon`,
      snippet: getLineSnippet(html, lineStarts, pos.line),
    });
  }

  return { findings, advisories, metrics };
}

function collectFiles(rootDir, includeTests = false) {
  const results = [];
  const rootAbs = path.resolve(rootDir);

  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        if (!includeTests && TEST_DIR_NAMES.has(entry.name)) continue;
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!SUPPORTED_EXTENSIONS.has(ext)) continue;
        if (!includeTests && TEST_FILE_RE.test(entry.name)) continue;
        results.push(fullPath);
      }
    }
  }

  const stat = fs.statSync(rootAbs);
  if (stat.isFile()) {
    return [rootAbs];
  }
  walk(rootAbs);
  return results;
}

function computeCategoryPenalty(categoryId, errorCount, metrics) {
  if (errorCount === 0) return 0;

  switch (categoryId) {
    case 'tiny_font':
      return Math.min(25, round1(3 + 2.5 * Math.log2(1 + errorCount)));
    case 'low_contrast_and_legacy_vars': {
      const grayPenalty =
        metrics.lowContrastGray === 0
          ? 0
          : Math.min(8, round1(3 + (metrics.lowContrastGray - 1) * 1.5));
      const legacyPenalty =
        metrics.legacyVarTotal === 0
          ? 0
          : Math.min(12, round1(2 + 1.1 * Math.log2(1 + metrics.legacyVarTotal)));
      return Math.min(20, round1(grayPenalty + legacyPenalty));
    }
    case 'missing_csrf_fetch':
      return Math.min(25, round1(errorCount * 10));
    case 'dev_jargon_mock':
      return Math.min(15, round1(3 + 2.5 * Math.log2(1 + errorCount)));
    case 'native_ui_emoji':
      return Math.min(15, round1(3 + 2.5 * Math.log2(1 + errorCount)));
    default:
      return 0;
  }
}

export function computeGrade(score) {
  if (score >= 95) return 'A+';
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

/**
 * Main programmatic entry point.
 *
 * @param {object} options
 * @param {string|null} [options.root]          Directory (or single file) to scan. Defaults to `<repo>/frontend/src` unless only DOM mode is requested.
 * @param {boolean} [options.includeTests=false] Include `*.test.*`, `*.spec.*`, `__tests__`, `test/` files.
 * @param {string|null} [options.domHtmlPath]   Optional local HTML file path for lightweight DOM audit.
 * @param {string|null} [options.domHtml]       Optional raw HTML string for programmatic DOM audit.
 * @param {string|null} [options.liveUrl]       Optional live URL fetched via Node 22 built-in `fetch`.
 * @param {number} [options.timeoutMs=10000]    Fetch timeout for `--live-url`.
 * @param {number} [options.maxFindings=60]     Max detailed findings shown in Markdown rendering.
 */
export async function auditFrontendQuality(options = {}) {
  const startTime = performance.now();

  const includeTests = Boolean(options.includeTests);
  const maxFindings = Number.isFinite(options.maxFindings) ? Math.max(0, options.maxFindings) : 60;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 10000;

  const hasDomRequest = Boolean(options.domHtmlPath || options.domHtml || options.liveUrl);
  const explicitRoot = options.root !== undefined && options.root !== null;
  const scanSource = explicitRoot || !hasDomRequest;
  const rootPath = scanSource ? path.resolve(options.root ?? DEFAULT_FRONTEND_ROOT) : null;

  const allFindings = [];
  const allAdvisories = [];
  const aggregateMetrics = createEmptyMetrics();
  let filesScanned = 0;

  if (scanSource) {
    if (!fs.existsSync(rootPath)) {
      throw new Error(`Scan root does not exist: ${rootPath}`);
    }
    const files = collectFiles(rootPath, includeTests);
    const rootIsFile = fs.statSync(rootPath).isFile();

    for (const fullPath of files) {
      const content = fs.readFileSync(fullPath, 'utf8');
      const displayPath = rootIsFile
        ? path.basename(fullPath)
        : path.relative(rootPath, fullPath).split(path.sep).join('/');
      const result = scanFileContent(content, fullPath, { displayPath });
      filesScanned += 1;
      allFindings.push(...result.findings);
      allAdvisories.push(...result.advisories);
      mergeMetrics(aggregateMetrics, result.metrics);
    }
  }

  let domAudit = null;
  if (hasDomRequest) {
    const domTargets = [];

    if (options.domHtmlPath) {
      const absHtml = path.resolve(options.domHtmlPath);
      if (!fs.existsSync(absHtml)) {
        throw new Error(`DOM HTML file does not exist: ${absHtml}`);
      }
      const html = fs.readFileSync(absHtml, 'utf8');
      const label = `dom:${path.basename(absHtml)}`;
      const res = scanHtmlContent(html, label);
      allFindings.push(...res.findings);
      allAdvisories.push(...res.advisories);
      mergeMetrics(aggregateMetrics, res.metrics);
      domTargets.push({
        source: absHtml,
        label,
        type: 'file',
        byteLength: Buffer.byteLength(html, 'utf8'),
        errorCount: res.findings.length,
        advisoryCount: res.advisories.length,
      });
    }

    if (typeof options.domHtml === 'string') {
      const label = options.domHtmlLabel ?? 'dom:inline';
      const res = scanHtmlContent(options.domHtml, label);
      allFindings.push(...res.findings);
      allAdvisories.push(...res.advisories);
      mergeMetrics(aggregateMetrics, res.metrics);
      domTargets.push({
        source: label,
        label,
        type: 'inline',
        byteLength: Buffer.byteLength(options.domHtml, 'utf8'),
        errorCount: res.findings.length,
        advisoryCount: res.advisories.length,
      });
    }

    if (options.liveUrl) {
      const fetchStart = performance.now();
      const response = await fetch(options.liveUrl, {
        method: 'GET',
        headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const html = await response.text();
      const fetchMs = round2(performance.now() - fetchStart);
      const label = `live:${options.liveUrl}`;
      const res = scanHtmlContent(html, label);
      allFindings.push(...res.findings);
      allAdvisories.push(...res.advisories);
      mergeMetrics(aggregateMetrics, res.metrics);
      domTargets.push({
        source: options.liveUrl,
        label,
        type: 'live-url',
        httpStatus: response.status,
        contentType: response.headers.get('content-type') ?? '',
        fetchMs,
        byteLength: Buffer.byteLength(html, 'utf8'),
        errorCount: res.findings.length,
        advisoryCount: res.advisories.length,
      });
    }

    domAudit = {
      targets: domTargets,
      totalErrors: domTargets.reduce((sum, t) => sum + t.errorCount, 0),
      totalAdvisories: domTargets.reduce((sum, t) => sum + t.advisoryCount, 0),
    };
  }

  // Sort findings deterministically by file, line, col, rule
  const sortFinding = (a, b) =>
    a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col || a.rule.localeCompare(b.rule);
  allFindings.sort(sortFinding);
  allAdvisories.sort(sortFinding);

  // Aggregate per-category and per-file stats
  const catErrors = Object.fromEntries(CATEGORY_ORDER.map((c) => [c, 0]));
  const catAdvisories = Object.fromEntries(CATEGORY_ORDER.map((c) => [c, 0]));
  const catFiles = Object.fromEntries(CATEGORY_ORDER.map((c) => [c, new Set()]));
  const fileStats = new Map();

  function ensureFileStat(file) {
    let entry = fileStats.get(file);
    if (!entry) {
      entry = {
        file,
        errorCount: 0,
        advisoryCount: 0,
        byCategory: Object.fromEntries(CATEGORY_ORDER.map((c) => [c, 0])),
      };
      fileStats.set(file, entry);
    }
    return entry;
  }

  for (const f of allFindings) {
    catErrors[f.category] += 1;
    catFiles[f.category].add(f.file);
    const fsEntry = ensureFileStat(f.file);
    fsEntry.errorCount += 1;
    fsEntry.byCategory[f.category] += 1;
  }

  for (const a of allAdvisories) {
    catAdvisories[a.category] += 1;
    const fsEntry = ensureFileStat(a.file);
    fsEntry.advisoryCount += 1;
  }

  const categories = {};
  let totalPenalty = 0;

  for (const catId of CATEGORY_ORDER) {
    const def = CATEGORIES[catId];
    const errorCount = catErrors[catId];
    const advisoryCount = catAdvisories[catId];
    const penalty = computeCategoryPenalty(catId, errorCount, aggregateMetrics);
    totalPenalty = round1(totalPenalty + penalty);

    let breakdown = {};
    if (catId === 'tiny_font') {
      breakdown = {
        tailwindPx: aggregateMetrics.tailwindPx,
        tailwindRem: aggregateMetrics.tailwindRem,
        cssFontSize: aggregateMetrics.cssFontSize,
        jsStyleFontSize: aggregateMetrics.jsStyleFontSize,
        textXsAdvisory: aggregateMetrics.textXsAdvisory,
      };
    } else if (catId === 'low_contrast_and_legacy_vars') {
      breakdown = {
        lowContrastGray: aggregateMetrics.lowContrastGray,
        legacyVarTotal: aggregateMetrics.legacyVarTotal,
        legacyVarDefinitions: aggregateMetrics.legacyVarDefinitions,
        legacyVarReferences: aggregateMetrics.legacyVarReferences,
        legacyVarByPrefix: { ...aggregateMetrics.legacyVarByPrefix },
        uniqueLegacyVarCount: aggregateMetrics.uniqueLegacyVars.size,
      };
    } else if (catId === 'missing_csrf_fetch') {
      breakdown = {
        totalFetchCalls: aggregateMetrics.totalFetchCalls,
        mutatingFetchCalls: aggregateMetrics.mutatingFetchCalls,
        missingCsrfHeader: aggregateMetrics.missingCsrfCount,
        missingCsrfAndCredentials: aggregateMetrics.missingCredentialsCount,
        missingCredentialsOnlyAdvisory: aggregateMetrics.missingCredentialsOnlyCount,
      };
    } else if (catId === 'dev_jargon_mock') {
      breakdown = {
        byRule: { ...aggregateMetrics.jargonByRule },
        advisories: aggregateMetrics.jargonAdvisories,
      };
    } else if (catId === 'native_ui_emoji') {
      breakdown = {
        totalEmojis: aggregateMetrics.nativeEmojiCount,
        uniqueEmojis: [...aggregateMetrics.uniqueEmojis],
      };
    }

    categories[catId] = {
      id: catId,
      label: def.label,
      zhLabel: def.zhLabel,
      maxPenalty: def.maxPenalty,
      penalty,
      score: round1(Math.max(0, def.maxPenalty - penalty)),
      errorCount,
      advisoryCount,
      fileCount: catFiles[catId].size,
      status: errorCount === 0 ? 'PASS' : 'FAIL',
      breakdown,
    };
  }

  const score = round1(Math.max(0, 100 - totalPenalty));
  const grade = computeGrade(score);

  const topOffendingFiles = [...fileStats.values()]
    .filter((f) => f.errorCount > 0)
    .sort((a, b) => b.errorCount - a.errorCount || a.file.localeCompare(b.file))
    .slice(0, 15);

  const filesWithErrors = [...fileStats.values()].filter((f) => f.errorCount > 0).length;
  const filesWithAdvisories = [...fileStats.values()].filter((f) => f.advisoryCount > 0).length;
  const durationMs = round2(performance.now() - startTime);

  return {
    tool: TOOL_NAME,
    version: TOOL_VERSION,
    generatedAt: new Date().toISOString(),
    durationMs,
    mode: scanSource && hasDomRequest ? 'source+dom' : hasDomRequest ? 'dom' : 'source',
    config: {
      root: rootPath,
      includeTests,
      domHtmlPath: options.domHtmlPath ? path.resolve(options.domHtmlPath) : null,
      liveUrl: options.liveUrl ?? null,
      maxFindings,
    },
    score,
    maxScore: 100,
    grade,
    passed: allFindings.length === 0,
    summary: {
      filesScanned,
      filesWithErrors,
      filesWithAdvisories,
      totalErrors: allFindings.length,
      totalAdvisories: allAdvisories.length,
      domTargetsScanned: domAudit ? domAudit.targets.length : 0,
    },
    categories,
    topOffendingFiles,
    domAudit,
    findings: allFindings,
    advisories: allAdvisories,
  };
}

/**
 * Renders a concise, thesis-ready Markdown quality audit report.
 */
export function formatMarkdownReport(report, options = {}) {
  const maxFindings = options.maxFindings ?? report.config.maxFindings ?? 60;
  const lines = [];

  lines.push('# GoalRoute Frontend Quality Audit Report');
  lines.push('');
  lines.push(
    `- **Score**: **${report.score} / ${report.maxScore}** (Grade **${report.grade}**) | **Status**: ${report.passed ? 'PASS' : 'NEEDS REMEDIATION'}`,
  );
  lines.push(
    `- **Scope**: ${report.config.root ?? '(DOM-only mode)'} | **Mode**: \`${report.mode}\` | **Files Scanned**: ${report.summary.filesScanned} | **Runtime**: ${report.durationMs} ms`,
  );
  lines.push(
    `- **Hard Violations**: ${report.summary.totalErrors} (across ${report.summary.filesWithErrors} files) | **Advisories (Warnings)**: ${report.summary.totalAdvisories}`,
  );
  lines.push('');

  lines.push('## Category Breakdown');
  lines.push('');
  lines.push('| Category | Status | Hard Errors | Advisories | Files | Score | Key Breakdown |');
  lines.push('| --- | :---: | ---: | ---: | ---: | ---: | --- |');

  for (const catId of CATEGORY_ORDER) {
    const c = report.categories[catId];
    let detail = '';
    if (catId === 'tiny_font') {
      const b = c.breakdown;
      detail = `TW px=${b.tailwindPx}, TW rem=${b.tailwindRem}, CSS=${b.cssFontSize}, JS/SVG=${b.jsStyleFontSize}; \`text-xs\`=${b.textXsAdvisory}`;
    } else if (catId === 'low_contrast_and_legacy_vars') {
      const b = c.breakdown;
      detail = `grays=${b.lowContrastGray}, legacyVars=${b.legacyVarTotal} (def=${b.legacyVarDefinitions}, ref=${b.legacyVarReferences}; --fs=${b.legacyVarByPrefix.fs}, --gb=${b.legacyVarByPrefix.gb}, --m3=${b.legacyVarByPrefix.m3})`;
    } else if (catId === 'missing_csrf_fetch') {
      const b = c.breakdown;
      detail = `fetch=${b.totalFetchCalls}, mutating=${b.mutatingFetchCalls}, missingCSRF=${b.missingCsrfHeader}, alsoNoCreds=${b.missingCsrfAndCredentials}`;
    } else if (catId === 'dev_jargon_mock') {
      const b = c.breakdown;
      const parts = Object.entries(b.byRule).map(([k, v]) => `${k.replace(/^jargon_/, '')}=${v}`);
      detail = parts.length > 0 ? parts.join(', ') : 'clean';
      if (b.advisories > 0) detail += ` (+${b.advisories} advisory)`;
    } else if (catId === 'native_ui_emoji') {
      const b = c.breakdown;
      detail = b.totalEmojis > 0 ? `total=${b.totalEmojis} (${b.uniqueEmojis.slice(0, 8).join(' ')})` : 'clean (0 emojis)';
    }

    lines.push(
      `| \`${catId}\` | ${c.status} | ${c.errorCount} | ${c.advisoryCount} | ${c.fileCount} | ${c.score}/${c.maxPenalty} | ${detail} |`,
    );
  }
  lines.push('');

  if (report.domAudit && report.domAudit.targets.length > 0) {
    lines.push('## Rendered HTML / DOM Inspection');
    lines.push('');
    lines.push('| Target | Type | Size (B) | Hard Errors | Advisories |');
    lines.push('| --- | --- | ---: | ---: | ---: |');
    for (const t of report.domAudit.targets) {
      lines.push(`| \`${t.label}\` | ${t.type} | ${t.byteLength} | ${t.errorCount} | ${t.advisoryCount} |`);
    }
    lines.push('');
  }

  if (report.topOffendingFiles.length > 0) {
    lines.push('## Top Offending Files');
    lines.push('');
    lines.push('| File | Total Errors | tiny_font | contrast/vars | csrf | jargon | emoji |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const f of report.topOffendingFiles) {
      lines.push(
        `| \`${f.file}\` | ${f.errorCount} | ${f.byCategory.tiny_font} | ${f.byCategory.low_contrast_and_legacy_vars} | ${f.byCategory.missing_csrf_fetch} | ${f.byCategory.dev_jargon_mock} | ${f.byCategory.native_ui_emoji} |`,
      );
    }
    lines.push('');
  }

  if (report.findings.length > 0 && maxFindings > 0) {
    // Prioritize non-bulk high-signal findings (CSRF, jargon, emoji, low-contrast gray) first, then sample remaining
    const highSignal = report.findings.filter(
      (f) =>
        f.category === 'missing_csrf_fetch' ||
        f.category === 'dev_jargon_mock' ||
        f.category === 'native_ui_emoji' ||
        f.rule === 'low_contrast_gray',
    );
    const bulk = report.findings.filter(
      (f) =>
        f.category !== 'missing_csrf_fetch' &&
        f.category !== 'dev_jargon_mock' &&
        f.category !== 'native_ui_emoji' &&
        f.rule !== 'low_contrast_gray',
    );
    const ordered = [...highSignal, ...bulk];
    const shown = ordered.slice(0, maxFindings);

    lines.push(`## Detailed Findings (showing ${shown.length} of ${report.findings.length})`);
    lines.push('');
    lines.push('| Category | Rule | Location | Match | Message |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const f of shown) {
      const safeMatch = String(f.match).replace(/\|/g, '\\|').slice(0, 48);
      const safeMsg = String(f.message).replace(/\|/g, '\\|');
      lines.push(`| \`${f.category}\` | \`${f.rule}\` | \`${f.file}:${f.line}:${f.col}\` | \`${safeMatch}\` | ${safeMsg} |`);
    }
    if (report.findings.length > shown.length) {
      lines.push('');
      lines.push(
        `> Truncated ${report.findings.length - shown.length} additional findings. Use \`--max-findings <n>\` or \`--json\` for the complete inventory.`,
      );
    }
    lines.push('');
  }

  lines.push('## Scoring Formula');
  lines.push('');
  lines.push(
    '- Starts at **100** points; deductions are strictly driven by hard errors (advisories such as `text-xs` and prose `sv-N` are tracked separately with 0 score penalty):',
  );
  lines.push('  - `tiny_font` (max -25): `min(25, 3 + 2.5 * log2(1 + errors))`');
  lines.push(
    '  - `low_contrast_and_legacy_vars` (max -20): grays up to -8 (`3 + 1.5*(n-1)`) + legacy vars up to -12 (`2 + 1.1 * log2(1 + n)`)',
  );
  lines.push('  - `missing_csrf_fetch` (max -25): `-10` per mutating `fetch()` missing `X-XSRF-TOKEN`');
  lines.push('  - `dev_jargon_mock` (max -15): `min(15, 3 + 2.5 * log2(1 + errors))`');
  lines.push('  - `native_ui_emoji` (max -15): `min(15, 3 + 2.5 * log2(1 + errors))`');
  lines.push('');

  return lines.join('\n');
}

export function formatHelpText() {
  return `GoalRoute Frontend Quality & Readability Audit Scanner v${TOOL_VERSION}

Usage:
  node scripts/thesis_benchmarks/audit_frontend_quality.mjs [options]

Options:
  --root <path>          Directory or file to scan (default: frontend/src)
  --json                 Output full machine-readable JSON report
  --out <path>           Write report to file (Markdown, or JSON when --json is set)
  --dom-html <path>      Inspect a local rendered HTML file (lightweight DOM mode)
  --live-url <url>       Fetch and inspect a live rendered URL via Node 22 fetch
  --include-tests        Include *.test.*, *.spec.*, __tests__, test/ files
  --max-findings <n>     Max detailed findings in Markdown output (default: 60)
  --fail-on-error        Exit with status code 1 if any hard violations are found
  -h, --help             Show this help message and exit 0

Categories Audited:
  1. tiny_font                    <=12px / <=0.75rem / <=9pt fonts (+ text-xs advisory)
  2. low_contrast_and_legacy_vars #686e78, #7a808b & legacy --fs-* / --gb-* / --m3-* vars
  3. missing_csrf_fetch           Mutating fetch() (POST/PUT/PATCH/DELETE) missing X-XSRF-TOKEN
  4. dev_jargon_mock              provider=mock, 【模拟回复, 演示 · , 520 分钟, 26-char ULID, Confirm Apply
  5. native_ui_emoji              Native Unicode emoji icons in UI templates/copy

Examples:
  node scripts/thesis_benchmarks/audit_frontend_quality.mjs
  node scripts/thesis_benchmarks/audit_frontend_quality.mjs --json --out /tmp/ui_audit.json
  node scripts/thesis_benchmarks/audit_frontend_quality.mjs --root frontend/src --fail-on-error
  node scripts/thesis_benchmarks/audit_frontend_quality.mjs --dom-html frontend/dist/index.html
  node scripts/thesis_benchmarks/audit_frontend_quality.mjs --live-url http://localhost:5173
`;
}

export function parseCliArgs(argv) {
  const args = {
    root: undefined,
    json: false,
    out: null,
    domHtmlPath: null,
    liveUrl: null,
    includeTests: false,
    maxFindings: 60,
    failOnError: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      args.help = true;
    } else if (arg === '--json') {
      args.json = true;
    } else if (arg === '--include-tests') {
      args.includeTests = true;
    } else if (arg === '--fail-on-error') {
      args.failOnError = true;
    } else if (arg === '--root') {
      if (i + 1 >= argv.length) throw new Error('Missing value for --root');
      args.root = argv[++i];
    } else if (arg.startsWith('--root=')) {
      args.root = arg.slice('--root='.length);
    } else if (arg === '--out') {
      if (i + 1 >= argv.length) throw new Error('Missing value for --out');
      args.out = argv[++i];
    } else if (arg.startsWith('--out=')) {
      args.out = arg.slice('--out='.length);
    } else if (arg === '--dom-html') {
      if (i + 1 >= argv.length) throw new Error('Missing value for --dom-html');
      args.domHtmlPath = argv[++i];
    } else if (arg.startsWith('--dom-html=')) {
      args.domHtmlPath = arg.slice('--dom-html='.length);
    } else if (arg === '--live-url') {
      if (i + 1 >= argv.length) throw new Error('Missing value for --live-url');
      args.liveUrl = argv[++i];
    } else if (arg.startsWith('--live-url=')) {
      args.liveUrl = arg.slice('--live-url='.length);
    } else if (arg === '--max-findings') {
      if (i + 1 >= argv.length) throw new Error('Missing value for --max-findings');
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new Error(`Invalid --max-findings value: ${argv[i]}`);
      }
      args.maxFindings = parsed;
    } else if (arg.startsWith('--max-findings=')) {
      const raw = arg.slice('--max-findings='.length);
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new Error(`Invalid --max-findings value: ${raw}`);
      }
      args.maxFindings = parsed;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return args;
}

export async function main(argv = process.argv.slice(2)) {
  let cli;
  try {
    cli = parseCliArgs(argv);
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\nRun with --help for usage.\n`);
    return 2;
  }

  if (cli.help) {
    process.stdout.write(formatHelpText());
    return 0;
  }

  let report;
  try {
    report = await auditFrontendQuality({
      root: cli.root,
      includeTests: cli.includeTests,
      domHtmlPath: cli.domHtmlPath,
      liveUrl: cli.liveUrl,
      maxFindings: cli.maxFindings,
    });
  } catch (err) {
    process.stderr.write(`Audit failed: ${err.message}\n`);
    return 2;
  }

  const output = cli.json
    ? `${JSON.stringify(report, null, 2)}\n`
    : `${formatMarkdownReport(report, { maxFindings: cli.maxFindings })}\n`;

  if (cli.out) {
    const outAbs = path.resolve(cli.out);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, output, 'utf8');
  }

  process.stdout.write(output);

  if (cli.failOnError && report.summary.totalErrors > 0) {
    return 1;
  }
  return 0;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
}

if (isMainModule()) {
  main().then((code) => {
    process.exitCode = code;
  });
}
