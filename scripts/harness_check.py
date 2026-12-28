#!/usr/bin/env python3
"""Mechanical governance, SOP compliance, and repository hygiene gates for GoalRoute.

Enforces 9 deterministic invariants in < 2 seconds using Python stdlib only
(compatible with Python 3.9+ on macOS/Linux and Python 3.12 in Docker/CI):
  1. Context-Budget Gate          (keeps AGENTS.md / SOP / status lean)
  2. Zero-Broken-Links Gate       (validates relative markdown links across docs)
  3. Architecture-Stack Gate      (blocks forbidden deps: antd, sqlmodel, umi)
  4. Single-Alembic-Head Gate     (verifies migration DAG has exactly 1 head)
  5. Active-Docs Hygiene Gate     (blocks host leaks, dead Notion, legacy .ps1 paths)
  6. Ephemeral-State Gate         (validates HANDOFF.json schema & main cleanliness)
  7. Thesis-Vault Protection Gate (verifies all 183 PROTECTED_MANIFEST.txt files)
  8. Scripts & Hooks Gate         (py_compile scripts/*.py + executable .githooks)
  9. Multi-Tool SOP Sync Gate     (verifies AGENTS/CLAUDE/Cursor/Copilot adapters)
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Callable

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from repo_facts import REPO_ROOT, inspect_alembic_dag  # noqa: E402

LINE_BUDGETS: dict[str, int] = {
    "AGENTS.md": 100,
    "CLAUDE.md": 10,
    "GEMINI.md": 10,
    "backend/AGENTS.md": 60,
    "frontend/AGENTS.md": 60,
    "docs/01-项目现状.md": 80,
    "docs/ai/01-协作SOP与执行模式.md": 150,
    "docs/ai/02-红队审查剧本.md": 60,
    "docs/dev/01-开发与提交规范.md": 120,
}

ACTIVE_ALLOWED_STATIC = {"README.md", "任务单模板.md"}

HANDOFF_REQUIRED_KEYS = {
    "task_id",
    "base_sha",
    "write_scope",
    "hard_invariants",
    "completed_deltas",
    "verification",
    "next_exact_action",
}

VALID_VERIFY_STATUSES = {"PASS", "FAIL", "NOT_VERIFIED"}


def check_context_budgets() -> list[str]:
    errors: list[str] = []
    for rel, max_lines in LINE_BUDGETS.items():
        fp = REPO_ROOT / rel
        if not fp.exists():
            errors.append(f"Missing required context file: {rel}")
            continue
        count = len(fp.read_text(encoding="utf-8").splitlines())
        if count > max_lines:
            errors.append(f"{rel} has {count} lines (budget: <= {max_lines})")
    return errors


def _strip_fenced_code(text: str) -> str:
    return re.sub(r"```[\s\S]*?```", "", text)


def check_broken_links() -> list[str]:
    errors: list[str] = []
    link_re = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")

    md_targets: list[Path] = []
    for top in (
        "README.md",
        "AGENTS.md",
        "CLAUDE.md",
        "GEMINI.md",
        "PRODUCT.md",
        "backend/README.md",
        "backend/AGENTS.md",
        "frontend/README.md",
        "frontend/AGENTS.md",
        ".github/copilot-instructions.md",
    ):
        p = REPO_ROOT / top
        if p.exists():
            md_targets.append(p)

    docs_root = REPO_ROOT / "docs"
    for p in sorted(docs_root.rglob("*.md")):
        rel = p.relative_to(REPO_ROOT).as_posix()
        if rel.startswith("docs/testing/evidence/") or rel.startswith("docs/thesis/"):
            continue
        md_targets.append(p)

    for fp in md_targets:
        text = _strip_fenced_code(fp.read_text(encoding="utf-8", errors="ignore"))
        for m in link_re.finditer(text):
            raw_target = m.group(1).strip()
            if not raw_target or raw_target.startswith(("http://", "https://", "mailto:", "#", "data:", "file://")):
                continue
            path_part = raw_target.split("#", 1)[0].split(" ", 1)[0].strip()
            if not path_part:
                continue
            resolved = (fp.parent / path_part).resolve()
            if not resolved.exists():
                rel_src = fp.relative_to(REPO_ROOT).as_posix()
                errors.append(f"Broken link in {rel_src}: ({raw_target})")
    return errors


def check_architecture_stack() -> list[str]:
    errors: list[str] = []
    pkg_path = REPO_ROOT / "frontend" / "package.json"
    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    all_fe_deps = set(pkg.get("dependencies", {}).keys()) | set(pkg.get("devDependencies", {}).keys())
    for dep in sorted(all_fe_deps):
        if dep == "antd" or dep.startswith("@ant-design/") or dep == "umi" or dep.startswith("@umijs/"):
            errors.append(f"Forbidden frontend dependency detected in frontend/package.json: {dep}")

    py_path = REPO_ROOT / "backend" / "pyproject.toml"
    py_text = py_path.read_text(encoding="utf-8").lower()
    if re.search(r'["\']sqlmodel\b', py_text):
        errors.append("Forbidden backend dependency detected in backend/pyproject.toml: sqlmodel")
    return errors


def check_single_alembic_head() -> list[str]:
    dag = inspect_alembic_dag(REPO_ROOT / "backend" / "alembic" / "versions")
    if not dag["single_head"]:
        return [f"Expected exactly 1 Alembic head, found {len(dag['heads'])}: {dag['heads']}"]
    return []


def check_active_docs_hygiene() -> list[str]:
    errors: list[str] = []
    active_files = [
        REPO_ROOT / "AGENTS.md",
        REPO_ROOT / "CLAUDE.md",
        REPO_ROOT / "README.md",
        REPO_ROOT / "backend" / "AGENTS.md",
        REPO_ROOT / "frontend" / "AGENTS.md",
        REPO_ROOT / "docs" / "01-项目现状.md",
        REPO_ROOT / "docs" / "ai" / "01-协作SOP与执行模式.md",
        REPO_ROOT / "docs" / "ai" / "02-红队审查剧本.md",
        REPO_ROOT / "docs" / "dev" / "01-开发与提交规范.md",
    ]
    active_dir = REPO_ROOT / "docs" / "active"
    if active_dir.exists():
        active_files.extend(sorted(active_dir.glob("*.md")))

    forbidden_patterns = [
        (re.compile(r"D:\\Project|C:\\Users\\|/Users/[A-Za-z0-9_.-]+/"), "host-specific absolute path leak"),
        (re.compile(r"temp_202611"), "temporary worktree artifact leak"),
        (re.compile(r"\bNotion\b"), "obsolete Notion reference in active governance doc"),
    ]

    for fp in active_files:
        if not fp.exists():
            continue
        text = fp.read_text(encoding="utf-8", errors="ignore")
        rel = fp.relative_to(REPO_ROOT).as_posix()
        for pat, desc in forbidden_patterns:
            if pat.search(text):
                errors.append(f"{rel}: contains {desc} ({pat.pattern})")

    # Guard against stale scripts/<name>.ps1 (moved to scripts/windows/) in active docs/dev/
    stale_ps1_re = re.compile(r"scripts/[a-z0-9-]+\.ps1")
    for fp in sorted((REPO_ROOT / "docs" / "dev").glob("*.md")):
        txt = fp.read_text(encoding="utf-8", errors="ignore")
        hits = stale_ps1_re.findall(txt)
        if hits:
            rel = fp.relative_to(REPO_ROOT).as_posix()
            errors.append(f"{rel}: stale .ps1 path(s) (should use scripts/windows/): {sorted(set(hits))}")

    # Guard against sloppy temporary/untitled filenames inside docs/ (excluding frozen evidence snapshots)
    sloppy_name_re = re.compile(
        r"^(?:tmp[-_]|temp[-_]|draft[-_]|scratch[-_]|backup[-_]|untitled|未命名|新建|copy[-_])|[-_](?:old|bak|tmp|draft|backup)\.[^.]+$",
        re.I,
    )
    cjk_re = re.compile(r"[\u4e00-\u9fff]")
    for fp in sorted((REPO_ROOT / "docs").rglob("*")):
        if not fp.is_file():
            continue
        rel = fp.relative_to(REPO_ROOT).as_posix()
        if rel.startswith("docs/testing/evidence/") or rel.startswith("docs/thesis/"):
            continue
        if sloppy_name_re.search(fp.name):
            errors.append(f"{rel}: sloppy temporary filename detected; rename cleanly or remove before commit")
        if fp.suffix == ".md" and fp.name != "README.md" and (
            rel.startswith("docs/active/") or rel.startswith("docs/decisions/") or rel.startswith("docs/archive/")
        ):
            if not cjk_re.search(fp.stem):
                errors.append(f"{rel}: docs/active|decisions|archive markdown filename must use standardized Chinese naming")
    return errors


def check_ephemeral_state(strict_main: bool) -> list[str]:
    errors: list[str] = []
    active_dir = REPO_ROOT / "docs" / "active"
    if not active_dir.exists():
        return ["Missing docs/active/ directory"]

    handoff = active_dir / "HANDOFF.json"
    if handoff.exists():
        try:
            data = json.loads(handoff.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            errors.append(f"docs/active/HANDOFF.json is invalid JSON: {exc}")
        else:
            if not isinstance(data, dict):
                errors.append("docs/active/HANDOFF.json must be a JSON object")
            else:
                missing = sorted(HANDOFF_REQUIRED_KEYS - set(data.keys()))
                if missing:
                    errors.append(f"docs/active/HANDOFF.json missing required keys: {missing}")
                ver = data.get("verification")
                if isinstance(ver, list):
                    for idx, item in enumerate(ver):
                        if not isinstance(item, dict) or item.get("status") not in VALID_VERIFY_STATUSES:
                            errors.append(
                                f"docs/active/HANDOFF.json verification[{idx}] must have status in {sorted(VALID_VERIFY_STATUSES)}"
                            )
                else:
                    errors.append("docs/active/HANDOFF.json 'verification' must be a list")

    if strict_main:
        leftovers = sorted(p.name for p in active_dir.iterdir() if p.is_file() and p.name not in ACTIVE_ALLOWED_STATIC)
        if leftovers:
            errors.append(f"docs/active/ must not retain ephemeral files on main: {leftovers}")
    return errors


def check_thesis_vault() -> list[str]:
    errors: list[str] = []
    manifest = REPO_ROOT / "docs" / "thesis" / "PROTECTED_MANIFEST.txt"
    if not manifest.exists():
        return ["Missing docs/thesis/PROTECTED_MANIFEST.txt"]

    paths = [
        ln.strip()
        for ln in manifest.read_text(encoding="utf-8").splitlines()
        if ln.strip() and not ln.strip().startswith("#")
    ]
    if not paths:
        return ["docs/thesis/PROTECTED_MANIFEST.txt is empty"]

    missing = [rel for rel in paths if not (REPO_ROOT / rel).exists()]
    if missing:
        errors.append(f"{len(missing)} protected thesis evidence file(s) missing, e.g.: {missing[:5]}")
    return errors


def check_scripts_and_hooks() -> list[str]:
    errors: list[str] = []
    for py_file in sorted((REPO_ROOT / "scripts").glob("*.py")):
        try:
            # In-memory syntax compile: avoids writing __pycache__/*.pyc junk to disk.
            compile(py_file.read_text(encoding="utf-8"), str(py_file), "exec")
        except SyntaxError as exc:
            errors.append(f"Syntax error in {py_file.relative_to(REPO_ROOT).as_posix()}: {exc}")

    for hook_name in ("pre-commit", "commit-msg"):
        hook_path = REPO_ROOT / ".githooks" / hook_name
        if not hook_path.exists():
            errors.append(f"Missing required git hook: .githooks/{hook_name}")
        elif os.name != "nt" and not os.access(hook_path, os.X_OK):
            errors.append(f"Git hook is not executable: .githooks/{hook_name} (run chmod +x)")
    return errors


def check_multi_tool_sop_sync() -> list[str]:
    errors: list[str] = []
    adapters = (
        "CLAUDE.md",
        "GEMINI.md",
        ".github/copilot-instructions.md",
        ".cursor/rules/00-goalroute-sop.mdc",
    )
    if not (REPO_ROOT / "AGENTS.md").exists():
        errors.append("Missing canonical root AGENTS.md")
        return errors

    for rel in adapters:
        fp = REPO_ROOT / rel
        if not fp.exists():
            errors.append(f"Missing multi-tool SOP adapter: {rel}")
            continue
        txt = fp.read_text(encoding="utf-8", errors="ignore")
        if "AGENTS.md" not in txt:
            errors.append(f"Multi-tool SOP adapter {rel} must explicitly point to AGENTS.md")
    return errors


def main(argv: list[str]) -> int:
    strict_main = "--strict-main" in argv or os.environ.get("GITHUB_REF") == "refs/heads/main"

    gates: list[tuple[str, Callable[[], list[str]]]] = [
        ("1. Context-Budget Gate", check_context_budgets),
        ("2. Zero-Broken-Links Gate", check_broken_links),
        ("3. Architecture-Stack Gate", check_architecture_stack),
        ("4. Single-Alembic-Head Gate", check_single_alembic_head),
        ("5. Active-Docs Hygiene Gate", check_active_docs_hygiene),
        ("6. Ephemeral-State Gate", lambda: check_ephemeral_state(strict_main)),
        ("7. Thesis-Vault Protection Gate", check_thesis_vault),
        ("8. Scripts & Git-Hooks Integrity Gate", check_scripts_and_hooks),
        ("9. Multi-Tool SOP Adapter Sync Gate", check_multi_tool_sop_sync),
    ]

    total_errors = 0
    for name, fn in gates:
        errs = fn()
        if errs:
            total_errors += len(errs)
            print(f"[FAIL] {name} ({len(errs)} issue(s))")
            for err in errs:
                print(f"       - {err}")
        else:
            print(f"[PASS] {name}")

    if total_errors:
        print(f"\nHarness check FAILED with {total_errors} issue(s).")
        return 1

    print("\nAll 9 mechanical harness gates PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
