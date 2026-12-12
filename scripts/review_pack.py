#!/usr/bin/env python3
"""Generate a clean, zero-author-bias Mode 3 adversarial review bundle.

Packages the Mode 3 red-team playbook, live repo facts, active task spec (if any),
and git diff (working tree or base..HEAD) into /tmp/goalroute-review-pack.md so it
can be dropped directly into a fresh-context session of another model (GPT/Claude/Gemini).

Compatible with Python 3.9+ (macOS host) and Python 3.12 (Docker/CI), stdlib only.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from repo_facts import REPO_ROOT, collect_facts  # noqa: E402


def _git(*args: str) -> str:
    res = subprocess.run(
        ["git", "-C", str(REPO_ROOT), *args],
        capture_output=True,
        text=True,
        check=False,
    )
    return res.stdout if res.returncode == 0 else ""


def build_review_pack(base: str | None, max_diff_chars: int) -> str:
    playbook_path = REPO_ROOT / "docs" / "ai" / "02-红队审查剧本.md"
    playbook = playbook_path.read_text(encoding="utf-8") if playbook_path.exists() else ""

    facts = collect_facts()

    # Collect active ephemeral task specs (excluding README.md and template)
    active_dir = REPO_ROOT / "docs" / "active"
    active_specs: list[tuple[str, str]] = []
    if active_dir.exists():
        for p in sorted(active_dir.iterdir()):
            if p.is_file() and p.name not in ("README.md", "任务单模板.md"):
                active_specs.append((p.name, p.read_text(encoding="utf-8", errors="ignore")))

    if base:
        diff_stat = _git("diff", "--stat", f"{base}...HEAD")
        diff_body = _git("diff", f"{base}...HEAD")
        diff_label = f"git diff {base}...HEAD"
    else:
        staged_stat = _git("diff", "--cached", "--stat")
        unstaged_stat = _git("diff", "--stat")
        if staged_stat.strip() or unstaged_stat.strip():
            diff_stat = (staged_stat + "\n" + unstaged_stat).strip()
            diff_body = _git("diff", "HEAD")
            diff_label = "git diff HEAD (working tree + staged)"
        else:
            diff_stat = _git("show", "--stat", "--format=fuller", "HEAD")
            diff_body = _git("show", "--format=", "HEAD")
            diff_label = "git show HEAD (latest commit)"

    truncated = False
    if len(diff_body) > max_diff_chars:
        diff_body = diff_body[:max_diff_chars] + "\n... [DIFF TRUNCATED; inspect remaining files directly]\n"
        truncated = True

    parts = [
        "# GoalRoute Mode 3 干净上下文红队审查包",
        "",
        "## 一、审查指令（来自 `docs/ai/02-红队审查剧本.md`）",
        "",
        playbook.strip(),
        "",
        "## 二、实时仓库快照（`scripts/repo_facts.py`）",
        "",
        "```json",
        json.dumps(facts, ensure_ascii=False, indent=2),
        "```",
    ]

    if active_specs:
        parts.extend(["", "## 三、当前分支任务单 / 交接包（`docs/active/`）"])
        for name, content in active_specs:
            parts.extend(["", f"### `{name}`", "", content.strip()])

    parts.extend(
        [
            "",
            f"## 四、变更统计（`{diff_label}`）",
            "",
            "```text",
            diff_stat.strip() or "(no diff)",
            "```",
            "",
            f"## 五、完整代码差异（truncated={truncated}）",
            "",
            "```diff",
            diff_body.strip() or "(empty diff)",
            "```",
            "",
        ]
    )
    return "\n".join(parts)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Build Mode 3 clean-context red-team review bundle.")
    parser.add_argument("--base", default=None, help="Compare against git base ref (e.g. origin/main).")
    parser.add_argument("--out", default="/tmp/goalroute-review-pack.md", help="Output path (default: /tmp/goalroute-review-pack.md).")
    parser.add_argument("--max-diff-chars", type=int, default=60000, help="Max diff characters to include.")
    args = parser.parse_args(argv)

    bundle = build_review_pack(args.base, args.max_diff_chars)
    out_path = Path(args.out)
    out_path.write_text(bundle, encoding="utf-8")
    print(f"[review-pack] Generated {out_path} ({len(bundle)} chars).")
    print("[review-pack] Feed this file directly into a clean-context evaluator session (e.g. GPT / Claude / Gemini).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
