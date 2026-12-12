#!/usr/bin/env python3
"""Validate Conventional Commits format for GoalRoute.

Usage:
  python3 scripts/check_commit_msg.py <commit-msg-file>
  python3 scripts/check_commit_msg.py --git-head
  python3 scripts/check_commit_msg.py --text "feat(chat): 支持草稿恢复"

Compatible with Python 3.9+ (macOS host) and Python 3.12 (Docker/CI).
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ALLOWED_TYPES = (
    "feat",
    "fix",
    "docs",
    "refactor",
    "test",
    "chore",
    "style",
    "perf",
    "build",
    "ci",
    "infra",
    "security",
    "revert",
)

HEADER_RE = re.compile(
    r"^(?P<type>" + "|".join(ALLOWED_TYPES) + r")"
    r"(?:\((?P<scope>[a-z0-9][a-z0-9_./-]*)\))?"
    r"(?P<breaking>!)?: "
    r"(?P<subject>.+)$"
)

MAX_HEADER_LEN = 100


def validate_message(raw_message: str) -> list[str]:
    lines = [ln for ln in raw_message.splitlines() if not ln.lstrip().startswith("#")]
    while lines and not lines[0].strip():
        lines.pop(0)
    if not lines:
        return ["Commit message is empty."]

    header = lines[0].strip()

    # Allow standard git-generated merge/revert/fixup headers.
    if header.startswith(("Merge ", 'Revert "', "fixup! ", "squash! ")):
        return []

    errors: list[str] = []
    m = HEADER_RE.match(header)
    if not m:
        errors.append(
            "Invalid Conventional Commit header.\n"
            f"  Got     : {header}\n"
            f"  Expected: <type>(<scope>): <中文摘要>  (scope 可选)\n"
            f"  Types   : {', '.join(ALLOWED_TYPES)}\n"
            "  Examples: feat(chat): 支持草稿一键恢复\n"
            "            fix(auth): 修复非 ASCII Cookie 导致 500\n"
            "            docs(dev): 补充本地 Hook 配置说明"
        )
        return errors

    subject = m.group("subject").strip()
    if len(header) > MAX_HEADER_LEN:
        errors.append(f"Commit header too long ({len(header)} chars; max {MAX_HEADER_LEN}).")
    if subject.endswith((".", "。")):
        errors.append("Commit subject should not end with a period ('.' or '。').")
    if len(lines) >= 2 and lines[1].strip() != "":
        errors.append("Second line of commit message must be blank when a body is present.")
    return errors


def _read_git_head_message() -> str:
    repo_root = Path(__file__).resolve().parent.parent
    res = subprocess.run(
        ["git", "-C", str(repo_root), "log", "-1", "--pretty=%B"],
        capture_output=True,
        text=True,
        check=True,
    )
    return res.stdout


def main(argv: list[str]) -> int:
    if len(argv) == 1 and argv[0] == "--git-head":
        msg = _read_git_head_message()
    elif len(argv) == 2 and argv[0] == "--text":
        msg = argv[1]
    elif len(argv) == 1:
        msg = Path(argv[0]).read_text(encoding="utf-8", errors="replace")
    else:
        print("Usage: check_commit_msg.py <msg-file> | --git-head | --text <msg>", file=sys.stderr)
        return 2

    errors = validate_message(msg)
    if errors:
        print("[commit-msg] FAIL", file=sys.stderr)
        for err in errors:
            print(err, file=sys.stderr)
        return 1

    first_line = next((ln.strip() for ln in msg.splitlines() if ln.strip() and not ln.lstrip().startswith("#")), "")
    print(f"[commit-msg] PASS: {first_line}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
