#!/usr/bin/env python3
"""Read-only zero-hit frontend aesthetics gate (ADR-0017 / porter-frontend-aesthetics).

Scans non-test frontend/src/**/*.{ts,tsx,css} (excluding shared/styles/tokens.css)
for forbidden patterns: raw colors, bare ease curves, thick border-left, native
HTML controls/title attributes, and emoji icons. Exits 0 only when all gates are 0.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_SRC = REPO_ROOT / "frontend" / "src"
TOKEN_FILES = {"shared/styles/tokens.css", "theme.tsx"}

RAW_COLOR_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\)")
RAW_EASE_RE = re.compile(r"(?<![-\w])(?:ease-in-out|ease-in|ease-out|ease)(?![-\w:])")
THICK_BL_RE = re.compile(r"border-l-[348]|border-left(?:-width)?\s*:\s*[3-9]px")
NATIVE_SELECT_RE = re.compile(r"<select\b")
NATIVE_CHECKBOX_RE = re.compile(r'type=["\']checkbox["\']')
NATIVE_CONFIRM_RE = re.compile(r"\bwindow\.(?:confirm|alert|prompt)\b|\b(?<!\.)confirm\(")
NATIVE_HTML_TITLE_RE = re.compile(
    r"<(?:button|a|span|div|p|h[1-6]|input|textarea|label|svg|path|li|td|th|tr|section|article|header|footer|nav|aside|main|img|i)\b[^>]*?\btitle="
)
EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]")
BLUR_RE = re.compile(r"backdrop-blur|backdrop-filter\s*:\s*blur")


def _strip_comments(text: str) -> str:
    text = re.sub(r"/\*[\s\S]*?\*/", "", text)
    return re.sub(r"(?m)^\s*//.*$", "", text)


def scan_frontend() -> dict[str, list[tuple[str, int, str]]]:
    findings: dict[str, list[tuple[str, int, str]]] = {
        "raw_color": [],
        "raw_ease": [],
        "thick_border_left": [],
        "native_select": [],
        "native_checkbox": [],
        "native_confirm": [],
        "native_title": [],
        "emoji_icon": [],
        "backdrop_blur": [],
    }
    if not FRONTEND_SRC.exists():
        return findings

    files = sorted(
        p
        for p in FRONTEND_SRC.rglob("*")
        if p.is_file()
        and p.suffix in {".ts", ".tsx", ".css"}
        and not p.name.endswith((".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx"))
        and "__tests__" not in p.parts
        and "test" not in p.parts
    )

    for fp in files:
        rel = fp.relative_to(FRONTEND_SRC).as_posix()
        raw = fp.read_text(encoding="utf-8", errors="ignore")
        cleaned = _strip_comments(raw)

        if rel not in TOKEN_FILES:
            for idx, line in enumerate(cleaned.splitlines(), 1):
                if RAW_COLOR_RE.search(line):
                    findings["raw_color"].append((rel, idx, line.strip()[:100]))
                if RAW_EASE_RE.search(line):
                    findings["raw_ease"].append((rel, idx, line.strip()[:100]))

        for idx, line in enumerate(cleaned.splitlines(), 1):
            if THICK_BL_RE.search(line):
                findings["thick_border_left"].append((rel, idx, line.strip()[:100]))
            if BLUR_RE.search(line):
                findings["backdrop_blur"].append((rel, idx, line.strip()[:100]))

        if fp.suffix == ".tsx":
            for m in NATIVE_HTML_TITLE_RE.finditer(cleaned):
                ln = cleaned[: m.start()].count("\n") + 1
                findings["native_title"].append((rel, ln, m.group(0)[:100]))
            for idx, line in enumerate(cleaned.splitlines(), 1):
                if NATIVE_SELECT_RE.search(line):
                    findings["native_select"].append((rel, idx, line.strip()[:100]))
                if NATIVE_CHECKBOX_RE.search(line):
                    findings["native_checkbox"].append((rel, idx, line.strip()[:100]))
                if NATIVE_CONFIRM_RE.search(line):
                    findings["native_confirm"].append((rel, idx, line.strip()[:100]))
                if EMOJI_RE.search(line):
                    findings["emoji_icon"].append((rel, idx, line.strip()[:100]))

    return findings


def main() -> int:
    findings = scan_frontend()
    total = 0
    for key, hits in findings.items():
        if hits:
            total += len(hits)
            print(f"[FAIL] {key}: {len(hits)} hit(s)")
            for rel, ln, snippet in hits[:8]:
                print(f"       - src/{rel}:{ln}: {snippet}")
            if len(hits) > 8:
                print(f"       ... +{len(hits) - 8} more")
        else:
            print(f"[PASS] {key}: 0 hits")

    if total:
        print(f"\nFrontend aesthetics gate FAILED with {total} hit(s).")
        return 1
    print(f"\nAll {len(findings)} frontend aesthetics zero-hit gates PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
