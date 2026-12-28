#!/usr/bin/env python3
"""Read-only health check for GoalRoute's project memory and active plan board.

Uses Python stdlib only (compatible with Python 3.9+ and 3.12 in Docker/CI).
Never modifies any file. Exits 0 on PASS, 1 on FAIL.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path
from typing import Callable

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from repo_facts import REPO_ROOT, inspect_alembic_dag  # noqa: E402

STATE_MAX_LINES = 120
ENTRYPOINT_MAX_BYTES = 30 * 1024
DECISION_MAX_LINES = 12
DECISION_MAX_CHARS = 600
PITFALL_MAX_LINES = 12
PITFALL_MAX_CHARS = 600
HANDOFF_MAX_ENTRIES = 10
HANDOFF_MAX_LINES = 10
SPRINT_WIP_MAX = 2

HANDOFF_REQUIRED_FIELDS = (
    "做了什么",
    "实测验证",
    "未完成与阻塞",
    "本轮未做",
    "同步更新",
    "下个会话第一件事",
)

EXP_REQUIRED_COLUMNS = (
    "编号",
    "日期",
    "数据集",
    "自变量",
    "模型或通道",
    "调用成本",
    "可用率",
    "可发率",
    "关键指标",
    "盲评结果",
    "结论",
    "产物链接",
)

# Constructed safely so this script never triggers scan_secrets.py itself.
SECRET_PATTERNS = (
    ("private-key", re.compile(r"BEGIN (?:RSA |EC |OPENSSH |PGP )?" + r"PRIVATE KEY")),
    (
        "provider-token",
        re.compile(
            r"(?:AK" + r"IA[0-9A-Z]{16}"
            r"|gh[pousr]_" + r"[A-Za-z0-9]{20,}"
            r"|s" + r"k-[A-Za-z0-9]{20,}"
            r"|xox[baprs]-" + r"[A-Za-z0-9-]{10,}"
            r"|AI" + r"za[0-9A-Za-z_-]{35})"
        ),
    ),
    (
        "inline-dsn-password",
        re.compile(r"postgresql(?:\+psycopg)?://[^:/\s]+:[^@\s]+@"),
    ),
)

HOST_PATH_RE = re.compile(r"D:\\Project|C:\\Users\\|/Users/[A-Za-z0-9_.-]+/")
DEPRECATED_REFS = ("TASK_LEDGER.md", "HANDOVER.md", "PROJECT_STATUS.md")


def _read_text(rel: str) -> str:
    return (REPO_ROOT / rel).read_text(encoding="utf-8")


def _find_active_boards() -> list[Path]:
    plans_dir = REPO_ROOT / "plans"
    if not plans_dir.exists():
        return []
    return sorted(p for p in plans_dir.iterdir() if p.is_file() and "现行看板" in p.name and p.suffix == ".md")


def _extract_pitfalls_ruling_section(text: str) -> str:
    match = re.search(r"(^##\s+现行裁决[\s\S]*?)(?=^##\s+|\Z)", text, re.MULTILINE)
    return match.group(1) if match else ""


def _split_sections(text: str, pattern: str) -> list[tuple[str, str]]:
    matches = list(re.finditer(pattern, text, re.MULTILINE))
    sections: list[tuple[str, str]] = []
    for idx, m in enumerate(matches):
        start = m.start()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        sections.append((m.group(1), text[start:end].rstrip()))
    return sections


def _is_archive_path(rel: str) -> bool:
    return "/archive/" in f"/{rel}" or "历史" in rel and "归档" in rel


def _strip_fenced_code(text: str) -> str:
    return re.sub(r"```[\s\S]*?```", "", text)


def _git_is_shallow() -> bool:
    res = subprocess.run(
        ["git", "-C", str(REPO_ROOT), "rev-parse", "--is-shallow-repository"],
        capture_output=True,
        text=True,
        check=False,
    )
    return res.returncode == 0 and res.stdout.strip().lower() == "true"


def _git_is_ancestor(rev: str) -> bool:
    res = subprocess.run(
        ["git", "-C", str(REPO_ROOT), "merge-base", "--is-ancestor", rev, "HEAD"],
        capture_output=True,
        check=False,
    )
    return res.returncode == 0


def check_required_structure() -> list[str]:
    errors: list[str] = []
    required = (
        "AGENTS.md",
        "GEMINI.md",
        "memory/STATE.md",
        "memory/DECISIONS.md",
        "memory/PITFALLS.md",
        "memory/EXPERIMENTS.md",
        "memory/HANDOFF_LOG.md",
        "memory/archive/README.md",
        "plans/README.md",
        "plans/交付物/README.md",
        "plans/历史交付归档/README.md",
        "plans/历史实验归档/README.md",
        "plans/历史计划归档/README.md",
    )
    for rel in required:
        if not (REPO_ROOT / rel).exists():
            errors.append(f"Missing required memory/plan file: {rel}")

    boards = _find_active_boards()
    if len(boards) != 1:
        names = [b.relative_to(REPO_ROOT).as_posix() for b in boards]
        errors.append(f"Expected exactly 1 active board in plans/*现行看板*.md, found {len(boards)}: {names}")
    return errors


def check_state_and_entrypoint_budget() -> list[str]:
    errors: list[str] = []
    state_path = REPO_ROOT / "memory/STATE.md"
    if not state_path.exists():
        return ["Missing memory/STATE.md"]
    state_text = state_path.read_text(encoding="utf-8")
    line_count = len(state_text.splitlines())
    if line_count > STATE_MAX_LINES:
        errors.append(f"memory/STATE.md has {line_count} lines (budget: <= {STATE_MAX_LINES})")

    pitfalls_path = REPO_ROOT / "memory/PITFALLS.md"
    ruling = _extract_pitfalls_ruling_section(pitfalls_path.read_text(encoding="utf-8")) if pitfalls_path.exists() else ""
    if not ruling:
        errors.append("memory/PITFALLS.md is missing top '## 现行裁决' section")

    boards = _find_active_boards()
    board_bytes = boards[0].read_bytes() if len(boards) == 1 else b""
    total_bytes = len(state_text.encode("utf-8")) + len(board_bytes) + len(ruling.encode("utf-8"))
    if total_bytes > ENTRYPOINT_MAX_BYTES:
        errors.append(
            f"Entrypoint bundle exceeds budget: {total_bytes} bytes "
            f"(limit: <= {ENTRYPOINT_MAX_BYTES} bytes)"
        )
    return errors


def check_decisions_ledger() -> list[str]:
    errors: list[str] = []
    fp = REPO_ROOT / "memory/DECISIONS.md"
    if not fp.exists():
        return ["Missing memory/DECISIONS.md"]
    sections = _split_sections(fp.read_text(encoding="utf-8"), r"^###\s+(D\d+)\s+·")
    if not sections:
        return ["memory/DECISIONS.md has no valid '### Dxx · ...' entries"]

    seen: set[int] = set()
    prev = 0
    for code, body in sections:
        num = int(code[1:])
        if num in seen:
            errors.append(f"Duplicate decision ID: {code}")
        seen.add(num)
        if num <= prev:
            errors.append(f"Decision IDs must strictly increase: {code} after D{prev:02d}")
        prev = num
        lines = len(body.splitlines())
        chars = len(body)
        if lines > DECISION_MAX_LINES:
            errors.append(f"{code} has {lines} lines (budget: <= {DECISION_MAX_LINES})")
        if chars > DECISION_MAX_CHARS:
            errors.append(f"{code} has {chars} chars (budget: <= {DECISION_MAX_CHARS})")
    return errors


def check_pitfalls_ledger() -> list[str]:
    errors: list[str] = []
    fp = REPO_ROOT / "memory/PITFALLS.md"
    if not fp.exists():
        return ["Missing memory/PITFALLS.md"]
    text = fp.read_text(encoding="utf-8")
    sections = _split_sections(text, r"^\*\*(P-[^\s：:*]+-[0-9]+)[：:]")
    if not sections:
        return ["memory/PITFALLS.md has no valid '**P-<类>-<号>：...**' entries"]

    seen: set[str] = set()
    for code, body in sections:
        if code in seen:
            errors.append(f"Duplicate pitfall ID: {code}")
        seen.add(code)
        lines = len(body.splitlines())
        chars = len(body)
        if lines > PITFALL_MAX_LINES:
            errors.append(f"{code} has {lines} lines (budget: <= {PITFALL_MAX_LINES})")
        if chars > PITFALL_MAX_CHARS:
            errors.append(f"{code} has {chars} chars (budget: <= {PITFALL_MAX_CHARS})")
    return errors


def check_experiments_ledger() -> list[str]:
    errors: list[str] = []
    fp = REPO_ROOT / "memory/EXPERIMENTS.md"
    if not fp.exists():
        return ["Missing memory/EXPERIMENTS.md"]
    text = fp.read_text(encoding="utf-8")
    header_line = next((ln for ln in text.splitlines() if ln.startswith("| 编号 |")), "")
    if not header_line:
        return ["memory/EXPERIMENTS.md missing '| 编号 | ... |' header"]
    cols = [c.strip() for c in header_line.strip().strip("|").split("|")]
    if tuple(cols) != EXP_REQUIRED_COLUMNS:
        errors.append(f"memory/EXPERIMENTS.md header mismatch: got {cols}, expected {list(EXP_REQUIRED_COLUMNS)}")

    exp_ids = re.findall(r"^\|\s*(EXP-\d+)\s*\|", text, re.MULTILINE)
    if len(exp_ids) != len(set(exp_ids)):
        errors.append(f"Duplicate EXP IDs found in memory/EXPERIMENTS.md: {exp_ids}")
    return errors


def check_handoff_log() -> list[str]:
    errors: list[str] = []
    fp = REPO_ROOT / "memory/HANDOFF_LOG.md"
    if not fp.exists():
        return ["Missing memory/HANDOFF_LOG.md"]
    sections = _split_sections(fp.read_text(encoding="utf-8"), r"^##\s+\[(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\]")
    if not sections:
        return ["memory/HANDOFF_LOG.md has no valid '## [YYYY-MM-DD HH:MM] ...' entries"]
    if len(sections) > HANDOFF_MAX_ENTRIES:
        errors.append(f"memory/HANDOFF_LOG.md has {len(sections)} entries (max: {HANDOFF_MAX_ENTRIES}; archive oldest)")
    for stamp, body in sections:
        lines = len(body.splitlines())
        if lines > HANDOFF_MAX_LINES:
            errors.append(f"HANDOFF [{stamp}] has {lines} lines (budget: <= {HANDOFF_MAX_LINES})")
        for field in HANDOFF_REQUIRED_FIELDS:
            if f"**{field}**" not in body:
                errors.append(f"HANDOFF [{stamp}] missing required field: {field}")
    return errors


def check_active_board_wip() -> list[str]:
    errors: list[str] = []
    boards = _find_active_boards()
    if len(boards) != 1:
        return errors
    text = boards[0].read_text(encoding="utf-8")
    sprint_match = re.search(r"(^###\s+冲刺中[\s\S]*?)(?=^###\s+|\Z)", text, re.MULTILINE)
    if not sprint_match:
        return [f"{boards[0].relative_to(REPO_ROOT).as_posix()}: missing '### 冲刺中' section"]
    wip_items = re.findall(r"^- \[/\]\s+T\d+", sprint_match.group(1), re.MULTILINE)
    if len(wip_items) > SPRINT_WIP_MAX:
        errors.append(f"Sprint WIP exceeds limit: {len(wip_items)} active items (max: {SPRINT_WIP_MAX})")
    task_ids = re.findall(r"^- \[[ x/]\]\s+(T\d+)\b", text, re.MULTILINE)
    if len(task_ids) != len(set(task_ids)):
        errors.append(f"Duplicate task IDs in active board: {task_ids}")
    return errors


def check_links_and_hygiene() -> list[str]:
    errors: list[str] = []
    link_re = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")
    targets: list[Path] = []
    gemini = REPO_ROOT / "GEMINI.md"
    if gemini.exists():
        targets.append(gemini)
    for d in ("memory", "plans"):
        root = REPO_ROOT / d
        if root.exists():
            targets.extend(sorted(root.rglob("*.md")))

    for fp in targets:
        rel = fp.relative_to(REPO_ROOT).as_posix()
        raw = fp.read_text(encoding="utf-8")
        stripped = _strip_fenced_code(raw)
        for m in link_re.finditer(stripped):
            target = m.group(1).strip()
            if not target or target.startswith(("http://", "https://", "mailto:", "#", "data:", "file://")):
                continue
            path_part = target.split("#", 1)[0].split(" ", 1)[0].strip()
            if path_part and not (fp.parent / path_part).resolve().exists():
                errors.append(f"Broken link in {rel}: ({target})")

        if not _is_archive_path(rel):
            if HOST_PATH_RE.search(raw):
                errors.append(f"{rel}: contains host-specific absolute path")
            for name, pat in SECRET_PATTERNS:
                if pat.search(raw):
                    errors.append(f"{rel}: contains possible secret pattern ({name})")
            for deprecated in DEPRECATED_REFS:
                if deprecated in raw:
                    errors.append(f"{rel}: references deprecated ledger {deprecated}")
    return errors


def check_caliber() -> list[str]:
    errors: list[str] = []
    state_text = _read_text("memory/STATE.md") if (REPO_ROOT / "memory/STATE.md").exists() else ""
    decisions_text = _read_text("memory/DECISIONS.md") if (REPO_ROOT / "memory/DECISIONS.md").exists() else ""
    pitfalls_text = _read_text("memory/PITFALLS.md") if (REPO_ROOT / "memory/PITFALLS.md").exists() else ""
    experiments_text = _read_text("memory/EXPERIMENTS.md") if (REPO_ROOT / "memory/EXPERIMENTS.md").exists() else ""
    boards = _find_active_boards()
    board_text = boards[0].read_text(encoding="utf-8") if len(boards) == 1 else ""

    known_d = set(re.findall(r"^###\s+(D\d+)\s+·", decisions_text, re.MULTILINE))
    known_p = set(re.findall(r"^\*\*(P-[^\s：:*]+-[0-9]+)[：:]", pitfalls_text, re.MULTILINE))
    known_exp = set(re.findall(r"^\|\s*(EXP-\d+)\s*\|", experiments_text, re.MULTILINE))
    known_t = set(re.findall(r"^- \[[ x/]\]\s+(T\d+)\b", board_text, re.MULTILINE))

    for ref in sorted(set(re.findall(r"\bD\d{2}\b", state_text))):
        if ref not in known_d:
            errors.append(f"memory/STATE.md references unknown decision ID: {ref}")
    for ref in sorted(set(re.findall(r"P-[^\s`），、：:*]+-\d+", state_text))):
        if ref not in known_p:
            errors.append(f"memory/STATE.md references unknown pitfall ID: {ref}")
    for ref in sorted(set(re.findall(r"\bEXP-\d+\b", state_text))):
        if ref not in known_exp:
            errors.append(f"memory/STATE.md references unknown experiment ID: {ref}")
    for ref in sorted(set(re.findall(r"\bT\d{2}\b", state_text))):
        if ref not in known_t:
            errors.append(f"memory/STATE.md references unknown task ID: {ref}")

    # Verify structural repo facts recorded in STATE.md match reality.
    dag = inspect_alembic_dag(REPO_ROOT / "backend" / "alembic" / "versions")
    if dag["single_head"] and dag["heads"]:
        head_rev = dag["heads"][0]
        if head_rev not in state_text:
            errors.append(f"memory/STATE.md does not match live Alembic head: {head_rev}")

    manifest = REPO_ROOT / "docs" / "thesis" / "PROTECTED_MANIFEST.txt"
    if manifest.exists():
        count = sum(
            1 for ln in manifest.read_text(encoding="utf-8").splitlines()
            if ln.strip() and not ln.strip().startswith("#")
        )
        if f"`{count}` 项" not in state_text and f"{count} 项" not in state_text:
            errors.append(f"memory/STATE.md protected thesis evidence count out of sync (live: {count})")

    sha_match = re.search(r"（`([0-9a-f]{7,40})`）", state_text)
    if sha_match and not _git_is_shallow() and not _git_is_ancestor(sha_match.group(1)):
        errors.append(f"memory/STATE.md recorded base SHA is not an ancestor of HEAD: {sha_match.group(1)}")

    # Verify AGENTS.md references to memory/ and plans/ exist.
    agents_text = _read_text("AGENTS.md") if (REPO_ROOT / "AGENTS.md").exists() else ""
    for rel in sorted(set(re.findall(r"(?:memory|plans)/[A-Za-z0-9_./\u4e00-\u9fff-]+\.md", agents_text))):
        if not (REPO_ROOT / rel).exists():
            errors.append(f"AGENTS.md references missing memory/plan path: {rel}")

    return errors


def main() -> int:
    checks: list[tuple[str, Callable[[], list[str]]]] = [
        ("1. Required Structure & Active Board", check_required_structure),
        ("2. STATE & Entrypoint Budget (<= 30KB)", check_state_and_entrypoint_budget),
        ("3. DECISIONS Ledger Rules", check_decisions_ledger),
        ("4. PITFALLS Ledger Rules", check_pitfalls_ledger),
        ("5. EXPERIMENTS 12-Col Table", check_experiments_ledger),
        ("6. HANDOFF_LOG 6-Field & Cap", check_handoff_log),
        ("7. Active Board WIP & IDs", check_active_board_wip),
        ("8. Links, Leaks & Secret Patterns", check_links_and_hygiene),
        ("9. Caliber & Repo-Facts Sync", check_caliber),
    ]

    total_errors = 0
    for name, fn in checks:
        errs = fn()
        if errs:
            total_errors += len(errs)
            print(f"[FAIL] {name} ({len(errs)} issue(s))")
            for err in errs:
                print(f"       - {err}")
        else:
            print(f"[PASS] {name}")

    if total_errors:
        print(f"\nMemory check FAILED with {total_errors} issue(s).")
        return 1

    state_b = (REPO_ROOT / "memory/STATE.md").stat().st_size
    ruling_b = len(_extract_pitfalls_ruling_section(_read_text("memory/PITFALLS.md")).encode("utf-8"))
    boards = _find_active_boards()
    board_b = boards[0].stat().st_size if len(boards) == 1 else 0
    print(
        f"\nAll 9 memory checks PASSED. "
        f"(entrypoint bundle: {state_b + ruling_b + board_b} / {ENTRYPOINT_MAX_BYTES} bytes)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
