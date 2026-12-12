#!/usr/bin/env python3
"""Live single-source-of-truth repository facts for GoalRoute.

Computes volatile engineering telemetry directly from the workspace (Git, Alembic
migration DAG, backend routes, backend/frontend test trees, ephemeral active
state, and protected thesis evidence) so documentation never needs hardcoded
numbers that drift out of date.

Compatible with Python 3.9+ (macOS host) and Python 3.12 (Docker/CI), stdlib only.
"""

from __future__ import annotations

import ast
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent


def _run_git(*args: str) -> str:
    res = subprocess.run(
        ["git", "-C", str(REPO_ROOT), *args],
        capture_output=True,
        text=True,
        check=False,
    )
    return res.stdout.strip() if res.returncode == 0 else "unknown"


def inspect_alembic_dag(versions_dir: Path) -> dict[str, Any]:
    revisions: dict[str, str | None] = {}
    parents: set[str] = set()
    files = sorted(p for p in versions_dir.glob("*.py") if p.name != "__init__.py")

    for path in files:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        rev: str | None = None
        down: str | tuple[str, ...] | None = None
        for node in tree.body:
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name) and target.id == "revision":
                        rev = ast.literal_eval(node.value)
                    elif isinstance(target, ast.Name) and target.id == "down_revision":
                        down = ast.literal_eval(node.value)
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
                if node.target.id == "revision" and node.value is not None:
                    rev = ast.literal_eval(node.value)
                elif node.target.id == "down_revision" and node.value is not None:
                    down = ast.literal_eval(node.value)
        if rev:
            revisions[rev] = path.name
            if isinstance(down, str):
                parents.add(down)
            elif isinstance(down, (tuple, list)):
                parents.update(x for x in down if isinstance(x, str))

    heads = sorted(set(revisions.keys()) - parents)
    return {
        "migration_count": len(files),
        "heads": heads,
        "single_head": len(heads) == 1,
        "latest_file": files[-1].name if files else None,
    }


def collect_facts() -> dict[str, Any]:
    branch = _run_git("rev-parse", "--abbrev-ref", "HEAD")
    head_short = _run_git("rev-parse", "--short", "HEAD")
    status_lines = [ln for ln in _run_git("status", "--short").splitlines() if ln.strip()]

    alembic = inspect_alembic_dag(REPO_ROOT / "backend" / "alembic" / "versions")

    route_files = sorted(
        p for p in (REPO_ROOT / "backend" / "app" / "api" / "routes").glob("*.py") if p.name != "__init__.py"
    )
    route_ops = 0
    route_re = re.compile(r"@router\.(?:get|post|put|patch|delete)\(")
    for rf in route_files:
        route_ops += len(route_re.findall(rf.read_text(encoding="utf-8", errors="ignore")))

    be_test_files = sorted((REPO_ROOT / "backend" / "tests").rglob("test_*.py"))
    be_test_defs = 0
    be_test_re = re.compile(r"^\s*(?:async\s+)?def\s+test_", re.M)
    for tf in be_test_files:
        be_test_defs += len(be_test_re.findall(tf.read_text(encoding="utf-8", errors="ignore")))

    fe_test_files = sorted((REPO_ROOT / "frontend" / "src").rglob("*.test.ts*"))
    fe_test_cases = 0
    fe_test_re = re.compile(r"\b(?:it|test)\s*\(")
    for tf in fe_test_files:
        fe_test_cases += len(fe_test_re.findall(tf.read_text(encoding="utf-8", errors="ignore")))

    active_dir = REPO_ROOT / "docs" / "active"
    active_items = (
        sorted(p.name for p in active_dir.iterdir() if p.is_file() and p.name not in ("README.md", "任务单模板.md"))
        if active_dir.exists()
        else []
    )

    manifest = REPO_ROOT / "docs" / "thesis" / "PROTECTED_MANIFEST.txt"
    protected_count = 0
    if manifest.exists():
        protected_count = sum(
            1 for ln in manifest.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.strip().startswith("#")
        )

    return {
        "git": {
            "branch": branch,
            "head": head_short,
            "dirty_files": len(status_lines),
        },
        "alembic": alembic,
        "backend": {
            "route_modules": len(route_files),
            "route_operations_approx": route_ops,
            "test_files": len(be_test_files),
            "test_functions_static": be_test_defs,
        },
        "frontend": {
            "test_files": len(fe_test_files),
            "test_cases_static": fe_test_cases,
        },
        "governance": {
            "active_ephemeral_files": active_items,
            "protected_thesis_evidence_files": protected_count,
        },
    }


def main(argv: list[str]) -> int:
    facts = collect_facts()
    if "--json" in argv:
        print(json.dumps(facts, ensure_ascii=False, indent=2))
        return 0

    g = facts["git"]
    a = facts["alembic"]
    b = facts["backend"]
    f = facts["frontend"]
    gov = facts["governance"]

    print("GoalRoute Live Repository Facts")
    print("=" * 42)
    print(f"Git         : branch={g['branch']} head={g['head']} dirty={g['dirty_files']}")
    print(
        f"Alembic     : {a['migration_count']} migrations | single_head={a['single_head']} | heads={', '.join(a['heads'])}"
    )
    print(
        f"Backend     : {b['route_modules']} route modules (~{b['route_operations_approx']} ops) | "
        f"{b['test_files']} test files ({b['test_functions_static']} test defs)"
    )
    print(f"Frontend    : {f['test_files']} test files ({f['test_cases_static']} static it/test calls)")
    print(
        f"Governance  : active_ephemeral={len(gov['active_ephemeral_files'])} "
        f"| protected_thesis_evidence={gov['protected_thesis_evidence_files']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
