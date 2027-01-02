"""Unit & integration tests for GoalRoute 4.0 benchmark, E2E, and UI audit scripts.

Covers:
1. CLI ``--help`` smoke tests for all 3 scripts under ``scripts/thesis_benchmarks/``.
2. Real small-scale OR-Tools CP-SAT / MUS / Pareto experiment execution (``--quick --seed 42``)
   into ``tmp_path``, verifying CSVs, Chinese three-line Markdown tables, valid JSON,
   zero NaN/Inf, determinism, and checked-in ``sample_output/`` integrity.
3. Frontend quality scanner (``audit_frontend_quality.mjs``) tests on synthetic ``tmp_path``
   fixtures (positive detection of all 5 defect categories + zero false positives on clean,
   commented, regex, and CSRF-safe code + ``--dom-html`` audit) plus live ``--json`` scan
   of the repository's real ``frontend/src``.
4. Live E2E suite (``run_live_e2e_suite.py``) unit & ``httpx.MockTransport`` tests verifying
   >= 45 registered checks across all 8 domains, ``XSRF-TOKEN`` & ``gr_csrf`` extraction and
   ``X-XSRF-TOKEN`` injection, ``--skip-unmerged`` vs ``--strict`` classification, JSON report
   schema, valid in-memory ``.docx`` generation, and Obsidian plain-text markdown handling.
"""

from __future__ import annotations

import csv
import importlib.util
import io
import json
import math
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

import httpx
import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = REPO_ROOT / "backend"
SCRIPTS_DIR = REPO_ROOT / "scripts" / "thesis_benchmarks"
FRONTEND_SRC = REPO_ROOT / "frontend" / "src"

E2E_SCRIPT = SCRIPTS_DIR / "run_live_e2e_suite.py"
SOLVER_SCRIPT = SCRIPTS_DIR / "run_solver_paper_experiments.py"
UI_SCANNER_SCRIPT = SCRIPTS_DIR / "audit_frontend_quality.mjs"
SAMPLE_OUTPUT_DIR = SCRIPTS_DIR / "sample_output"

pytestmark = pytest.mark.skipif(
    not SCRIPTS_DIR.is_dir(),
    reason="Repo-root scripts/thesis_benchmarks not mounted inside backend-only container",
)


def _find_node_binary() -> str:
    """Locate a Node.js >= 20 binary (preferring project Node 22 if available)."""
    preferred = Path("/Users/zz/.local/node/node22/bin/node")
    if preferred.is_file():
        return str(preferred)
    found = shutil.which("node")
    if found:
        return found
    pytest.skip("Node.js binary not available in PATH")
    raise AssertionError("unreachable")


def _load_script_module(script_path: Path, module_name: str) -> Any:
    spec = importlib.util.spec_from_file_location(module_name, script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


def _assert_all_finite(obj: Any, path: str = "$") -> None:
    if isinstance(obj, float):
        assert math.isfinite(obj), f"Non-finite float at {path}: {obj!r}"
    elif isinstance(obj, dict):
        for k, v in obj.items():
            _assert_all_finite(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for idx, v in enumerate(obj):
            _assert_all_finite(v, f"{path}[{idx}]")


def _run_python_script(script: Path, args: list[str], *, timeout: int = 60) -> subprocess.CompletedProcess[str]:
    env = dict(os.environ)
    existing_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = f"{BACKEND_DIR}{os.pathsep}{existing_pp}" if existing_pp else str(BACKEND_DIR)
    return subprocess.run(
        [sys.executable, str(script), *args],
        cwd=str(REPO_ROOT),
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def _run_node_script(args: list[str], *, timeout: int = 30) -> subprocess.CompletedProcess[str]:
    node = _find_node_binary()
    return subprocess.run(
        [node, str(UI_SCANNER_SCRIPT), *args],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


# ---------------------------------------------------------------------------
# 1. CLI --help Smoke Tests for All 3 Scripts
# ---------------------------------------------------------------------------


def test_e2e_suite_cli_help() -> None:
    proc = _run_python_script(E2E_SCRIPT, ["--help"])
    assert proc.returncode == 0, proc.stderr
    for flag in ("--base-url", "--strict", "--skip-unmerged", "--json-out", "--timeout", "--verbose"):
        assert flag in proc.stdout


def test_solver_experiments_cli_help() -> None:
    proc = _run_python_script(SOLVER_SCRIPT, ["--help"])
    assert proc.returncode == 0, proc.stderr
    for flag in ("--seed", "--output-dir", "--trials", "--quick", "--experiments"):
        assert flag in proc.stdout


def test_frontend_scanner_cli_help() -> None:
    proc = _run_node_script(["--help"])
    assert proc.returncode == 0, proc.stderr
    for flag in ("--root", "--json", "--out", "--dom-html", "--live-url", "--fail-on-error"):
        assert flag in proc.stdout


# ---------------------------------------------------------------------------
# 2. Real OR-Tools Solver Paper Experiments (--quick --seed 42 & sample_output)
# ---------------------------------------------------------------------------


def test_solver_experiments_quick_real_run_and_determinism(tmp_path: Path) -> None:
    out_a = tmp_path / "run_a"
    out_b = tmp_path / "run_b"

    proc_a = _run_python_script(
        SOLVER_SCRIPT,
        ["--quick", "--seed", "42", "--output-dir", str(out_a)],
        timeout=45,
    )
    assert proc_a.returncode == 0, f"stdout={proc_a.stdout}\nstderr={proc_a.stderr}"

    proc_b = _run_python_script(
        SOLVER_SCRIPT,
        ["--quick", "--seed", "42", "--output-dir", str(out_b)],
        timeout=45,
    )
    assert proc_b.returncode == 0, f"stdout={proc_b.stdout}\nstderr={proc_b.stderr}"

    expected_files = (
        "exp1_scalability.csv",
        "exp2_mus_convergence.csv",
        "exp3_neurosymbolic_comparison.csv",
        "thesis_tables_ch4.md",
        "summary.json",
    )
    for fname in expected_files:
        assert (out_a / fname).is_file(), f"Missing output file: {fname}"
        assert (out_a / fname).stat().st_size > 0

    summary_a = json.loads((out_a / "summary.json").read_text(encoding="utf-8"))
    summary_b = json.loads((out_b / "summary.json").read_text(encoding="utf-8"))
    _assert_all_finite(summary_a)
    _assert_all_finite(summary_b)

    assert summary_a["metadata"]["seed"] == 42
    assert summary_a["metadata"]["mode"] == "quick"
    assert summary_a["metadata"]["experiments_run"] == [1, 2, 3]

    # Exp 1: 3 quick scales × 3 weekly capacities = 9 rows, valid rates & latency monotonicity.
    exp1_rows = summary_a["exp1_scalability"]["rows"]
    assert len(exp1_rows) == 9
    for row in exp1_rows:
        assert 0.0 <= row["optimal_rate_pct"] <= 100.0
        assert 0.0 <= row["feasible_rate_pct"] <= 100.0
        assert row["validator_pass_rate_pct"] == 100.0
        assert 0.0 < row["p50_ms"] <= row["p95_ms"] <= row["max_ms"]

    # Exp 2: 4 overload levels (110, 135, 160, 200%), 100% conflict detection & minimal MUS.
    exp2_rows = summary_a["exp2_mus_convergence"]["rows"]
    assert [r["overload_level_pct"] for r in exp2_rows] == [110, 135, 160, 200]
    for row in exp2_rows:
        assert row["conflict_detection_rate_pct"] == 100.0
        assert row["proven_minimal_rate_pct"] == 100.0
        assert row["relaxation_recovery_rate_pct"] == 100.0
        assert row["avg_final_mus_core_size"] <= row["avg_initial_unsat_core_size"]
        assert row["avg_final_mus_core_size"] <= row["avg_total_hard_constraints"]
        assert 0.0 < row["mus_compression_ratio_pct"] < 100.0

    # Exp 3: 3 system variants; GoalRoute Full achieves 0% hard violations & 100% validator pass.
    exp3_rows = summary_a["exp3_neurosymbolic_comparison"]["rows"]
    by_var = {r["system_variant"]: r for r in exp3_rows}
    assert set(by_var.keys()) == {"raw_llm_baseline", "ablation_cpsat_no_cal", "goalroute_full"}
    gr = by_var["goalroute_full"]
    assert gr["capacity_violation_rate_pct"] == 0.0
    assert gr["completed_mutation_rate_pct"] == 0.0
    assert gr["dependency_deadline_violation_rate_pct"] == 0.0
    assert gr["validator_pass_rate_pct"] == 100.0
    assert gr["avg_optimism_ratio"] > 1.0

    # Determinism check across independent runs with identical seed=42 (excluding wall-clock ms).
    for key in ("exp1_scalability", "exp2_mus_convergence", "exp3_neurosymbolic_comparison"):
        norm_a = [{k: v for k, v in r.items() if "ms" not in k.lower()} for r in summary_a[key]["rows"]]
        norm_b = [{k: v for k, v in r.items() if "ms" not in k.lower()} for r in summary_b[key]["rows"]]
        assert norm_a == norm_b, f"Non-deterministic output in {key}"

    # Verify CSV alignment & zero NaN/Inf strings.
    for fname, expected_rows in (
        ("exp1_scalability.csv", 9),
        ("exp2_mus_convergence.csv", 4),
        ("exp3_neurosymbolic_comparison.csv", 3),
    ):
        with (out_a / fname).open(encoding="utf-8") as fh:
            rows = list(csv.DictReader(fh))
        assert len(rows) == expected_rows
        for row in rows:
            for val in row.values():
                assert val.lower() not in {"nan", "inf", "-inf"}

    # Verify Chinese three-line academic Markdown tables.
    md = (out_a / "thesis_tables_ch4.md").read_text(encoding="utf-8")
    for token in ("表 4-1", "表 4-2", "表 4-3", "seed=42", "OR-Tools", "| :---: |"):
        assert token in md


def test_solver_experiments_checked_in_sample_output_integrity() -> None:
    """Verify checked-in full-run thesis artifacts in sample_output/ are complete & finite."""
    summary_path = SAMPLE_OUTPUT_DIR / "summary.json"
    assert summary_path.is_file()
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    _assert_all_finite(summary)

    assert summary["metadata"]["seed"] == 42
    assert summary["metadata"]["mode"] == "full"
    assert summary["exp1_scalability"]["config"]["scales"] == [10, 20, 40, 60, 100]
    assert len(summary["exp1_scalability"]["rows"]) == 15
    assert [r["overload_level_pct"] for r in summary["exp2_mus_convergence"]["rows"]] == [
        110,
        135,
        160,
        200,
    ]
    assert len(summary["exp3_neurosymbolic_comparison"]["rows"]) == 3
    assert summary["exp3_neurosymbolic_comparison"]["calibration_gain_pp"] > 0

    md = (SAMPLE_OUTPUT_DIR / "thesis_tables_ch4.md").read_text(encoding="utf-8")
    for token in ("表 4-1", "表 4-2", "表 4-3", "seed=42"):
        assert token in md


# ---------------------------------------------------------------------------
# 3. Frontend Quality Audit Scanner Tests (Synthetic Fixtures + Real frontend/src)
# ---------------------------------------------------------------------------


def test_frontend_scanner_detects_all_5_defect_categories(tmp_path: Path) -> None:
    dirty_tsx = tmp_path / "DirtyPanel.tsx"
    dirty_tsx.write_text(
        """
import React from 'react';

export function DirtyPanel() {
  async function saveUnsafe() {
    await fetch('/api/v1/goals', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: '演示 · 测试目标' }),
    });
    await fetch('/api/v1/tasks/123', {
      method: 'DELETE',
    });
  }

  return (
    <div
      className="text-[10px] sm:text-[12px] text-xs"
      style={{ color: '#686e78', backgroundColor: '#7a808b', fontSize: 11 }}
    >
      <span>🔥 本周计划 520 分钟</span>
      <p>调试信息：provider=mock 【模拟回复】 26-char ULID Confirm Apply</p>
      <button onClick={saveUnsafe}>🚀 提交</button>
    </div>
  );
}
""".lstrip(),
        encoding="utf-8",
    )

    dirty_css = tmp_path / "legacy.css"
    dirty_css.write_text(
        """
:root {
  --fs-bg: #111318;
  --gb-ink: #7a808b;
  --m3-accent: #f5a623;
}
.legacy-badge {
  font-size: 11px;
  color: var(--gb-ink);
  background: var(--fs-bg);
  border-color: var(--m3-accent);
}
""".lstrip(),
        encoding="utf-8",
    )

    proc = _run_node_script(["--root", str(tmp_path), "--json", "--fail-on-error"])
    assert proc.returncode == 1, f"Expected exit 1 on dirty fixtures, got {proc.returncode}"
    report = json.loads(proc.stdout)

    assert report["passed"] is False
    assert report["score"] < 100
    assert report["summary"]["filesScanned"] == 2
    assert report["summary"]["totalErrors"] > 0

    cats = report["categories"]
    # 1. tiny_font: text-[10px], sm:text-[12px], fontSize: 11, font-size: 11px; text-xs is advisory!
    assert cats["tiny_font"]["errorCount"] == 4
    assert cats["tiny_font"]["advisoryCount"] == 1
    # 2. low_contrast_and_legacy_vars: 3 hex grays + 6 legacy var occurrences (3 defs + 3 refs)
    assert cats["low_contrast_and_legacy_vars"]["breakdown"]["lowContrastGray"] == 3
    assert cats["low_contrast_and_legacy_vars"]["breakdown"]["legacyVarDefinitions"] == 3
    assert cats["low_contrast_and_legacy_vars"]["breakdown"]["legacyVarReferences"] == 3
    assert cats["low_contrast_and_legacy_vars"]["errorCount"] == 9
    # 3. missing_csrf_fetch: both POST and DELETE flagged
    assert cats["missing_csrf_fetch"]["errorCount"] == 2
    assert cats["missing_csrf_fetch"]["breakdown"]["missingCsrfHeader"] == 2
    # 4. dev_jargon_mock: all 6 hard jargon rules triggered
    jargon_rules = set(cats["dev_jargon_mock"]["breakdown"]["byRule"].keys())
    assert jargon_rules == {
        "jargon_provider_mock",
        "jargon_mock_reply",
        "jargon_demo_prefix",
        "jargon_hardcoded_520min",
        "jargon_ulid",
        "jargon_confirm_apply",
    }
    # 5. native_ui_emoji: 🔥 and 🚀 detected
    assert cats["native_ui_emoji"]["errorCount"] == 2
    assert set(cats["native_ui_emoji"]["breakdown"]["uniqueEmojis"]) == {"🔥", "🚀"}


def test_frontend_scanner_zero_false_positives_on_clean_and_commented_code(tmp_path: Path) -> None:
    clean_tsx = tmp_path / "CleanPanel.tsx"
    clean_tsx.write_text(
        """
// Removed legacy tokens: text-[10px], #686e78, #7a808b, --fs-bg, --gb-ink, --m3-surface
/*
 * Historical note: provider=mock, 【模拟回复】, 演示 · , 520 分钟, 26-char ULID, Confirm Apply
 * Old emojis removed: 🔥 🚀 🎯
 * Old unsafe fetch('/api/v1/x', { method: 'POST' })
 */
const CSRF_HEADER = 'X-XSRF-TOKEN';
const STRIP_LEGACY_RE = /Confirm Apply|provider=mock|【模拟回复/;

function readCsrfToken(): string {
  return 'token-value';
}

function buildCsrfHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    [CSRF_HEADER]: readCsrfToken(),
  };
}

export async function runCleanRequests() {
  // Read-only GET fetch requires no CSRF header
  await fetch('/api/v1/health', { credentials: 'include' });

  // Direct X-XSRF-TOKEN header + credentials: 'include'
  await fetch('/api/v1/goals', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-XSRF-TOKEN': readCsrfToken(),
    },
    body: JSON.stringify({ sourceVersion: 'sv-6' }),
  });

  // Delegated same-file CSRF helper
  const headers = buildCsrfHeaders();
  await fetch('/api/v1/tasks/1', {
    method: 'PATCH',
    credentials: 'include',
    headers,
    body: JSON.stringify({ plannedMinutes: 45 }),
  });
}

export function CleanPanel() {
  const safeCheck = STRIP_LEGACY_RE.test('正常业务文案');
  return (
    <section
      className="text-[13px] md:text-[14.5px] leading-relaxed"
      style={{ color: 'var(--gr-ink-1)', fontSize: 14 }}
    >
      {/* JSX comment mentioning text-[11px] 🔥 Confirm Apply must be ignored */}
      <h1>今日专注路线 {safeCheck ? '↗' : '↩'}</h1>
      <p>版权所有 © 2027 GoalRoute™</p>
    </section>
  );
}
""".lstrip(),
        encoding="utf-8",
    )

    clean_css = tmp_path / "clean.css"
    clean_css.write_text(
        """
/* Legacy vars --fs-bg --gb-bg --m3-bg and #686e78 font-size: 10px were deleted */
:root {
  --gr-ink-1: #eef1f7;
  --gr-ink-2: #8e99ad;
}
.gr-body {
  font-size: 14.5px;
  color: var(--gr-ink-1);
}
""".lstrip(),
        encoding="utf-8",
    )

    proc = _run_node_script(["--root", str(tmp_path), "--json", "--fail-on-error"])
    assert proc.returncode == 0, f"Unexpected false positives:\n{proc.stdout}\n{proc.stderr}"
    report = json.loads(proc.stdout)

    assert report["passed"] is True
    assert report["score"] == 100
    assert report["grade"] == "A+"
    assert report["summary"]["totalErrors"] == 0
    assert report["summary"]["totalAdvisories"] == 0


def test_frontend_scanner_dom_html_mode(tmp_path: Path) -> None:
    html_file = tmp_path / "rendered.html"
    html_file.write_text(
        """<!doctype html>
<html lang="zh-CN">
  <head>
    <style>
      /* comment: font-size: 10px; #686e78 */
      .chip { font-size: 11px; color: #7a808b; background: var(--gb-card); }
    </style>
  </head>
  <body>
    <!-- ignored comment: Confirm Apply 🔥 -->
    <div class="text-[12px]">🎉 Confirm Apply 已完成</div>
    <script>
      fetch('/api/v1/demo/seed', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    </script>
  </body>
</html>
""",
        encoding="utf-8",
    )

    proc = _run_node_script(["--dom-html", str(html_file), "--json"])
    assert proc.returncode == 0, proc.stderr
    report = json.loads(proc.stdout)
    assert report["mode"] == "dom"
    assert report["domAudit"] is not None
    assert report["domAudit"]["totalErrors"] >= 6
    for cat in (
        "tiny_font",
        "low_contrast_and_legacy_vars",
        "missing_csrf_fetch",
        "dev_jargon_mock",
        "native_ui_emoji",
    ):
        assert report["categories"][cat]["errorCount"] >= 1, f"DOM mode missed {cat}"


def test_frontend_scanner_live_repo_scan() -> None:
    assert FRONTEND_SRC.is_dir()
    proc = _run_node_script(["--root", str(FRONTEND_SRC), "--json"])
    assert proc.returncode == 0, proc.stderr
    report = json.loads(proc.stdout)

    assert report["summary"]["filesScanned"] >= 50
    assert report["durationMs"] < 5000.0
    assert 0.0 <= report["score"] <= 100.0
    assert set(report["categories"].keys()) == {
        "tiny_font",
        "low_contrast_and_legacy_vars",
        "missing_csrf_fetch",
        "dev_jargon_mock",
        "native_ui_emoji",
    }
    # Confirm known real CSRF defects in benchmarkApi.ts are caught without false positives elsewhere.
    csrf_files = {
        f["file"] for f in report["findings"] if f["category"] == "missing_csrf_fetch"
    }
    assert "features/showcase/benchmarkApi.ts" in csrf_files


# ---------------------------------------------------------------------------
# 4. Live E2E Suite Unit & MockTransport Tests
# ---------------------------------------------------------------------------


def test_e2e_suite_registry_covers_all_domains_with_at_least_45_checks() -> None:
    e2e = _load_script_module(E2E_SCRIPT, "goalroute_live_e2e_suite")
    suite = e2e.LiveE2ESuite(base_url="http://mock.local")
    specs = suite.registered_checks()

    assert len(specs) >= 45
    ids = [s.check_id for s in specs]
    assert len(ids) == len(set(ids)), "Duplicate check_id detected"

    categories = {s.category for s in specs}
    expected_categories = {
        "auth_csrf_isolation",
        "agent_planning_chat",
        "cpsat_mus_cas_immutability",
        "routines_memory_cognitive_calendar",
        "pat_mcp_a2a_mobile_ics",
        "wechat_telemetry_sync",
        "dojo_sm2_council",
        "china_vault_benchmark_extras",
    }
    assert expected_categories.issubset(categories)

    # Verify in-memory OOXML .docx builder produces a valid ZIP with Chinese headings.
    docx_bytes = e2e.build_sample_docx_bytes()
    with zipfile.ZipFile(io.BytesIO(docx_bytes), mode="r") as zf:
        names = set(zf.namelist())
        assert {"[Content_Types].xml", "_rels/.rels", "word/document.xml"}.issubset(names)
        doc_xml = zf.read("word/document.xml").decode("utf-8")
        assert "神经符号排期引擎" in doc_xml


def test_e2e_csrf_extraction_injection_and_logout_clear() -> None:
    e2e = _load_script_module(E2E_SCRIPT, "goalroute_live_e2e_suite")

    # 1. Both XSRF-TOKEN and gr_csrf cookies must be extracted cleanly.
    jar_xsrf = httpx.Cookies()
    jar_xsrf.set("XSRF-TOKEN", "tok-xsrf-1234567890")
    assert e2e.extract_csrf_token(jar_xsrf) == "tok-xsrf-1234567890"

    jar_gr = httpx.Cookies()
    jar_gr.set("gr_csrf", "tok-gr-csrf-9876543210")
    assert e2e.extract_csrf_token(jar_gr) == "tok-gr-csrf-9876543210"

    # 2. IsolatedHttpSession auto-injects X-XSRF-TOKEN on mutating methods and clears on logout.
    seen_headers: list[tuple[str, str, str | None]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.append(
            (request.method, request.url.path, request.headers.get("X-XSRF-TOKEN"))
        )
        if request.url.path == "/api/v1/auth/csrf":
            return httpx.Response(
                204,
                headers={"Set-Cookie": "gr_csrf=csrf-secret-token-abc123; Path=/"},
            )
        if request.url.path == "/api/v1/auth/logout":
            return httpx.Response(
                204,
                headers={"Set-Cookie": "gr_csrf=; Max-Age=0; Path=/"},
            )
        if request.method in ("POST", "PATCH", "DELETE"):
            if request.headers.get("X-XSRF-TOKEN") != "csrf-secret-token-abc123":
                return httpx.Response(
                    403,
                    json={"error": {"code": "CSRF_TOKEN_INVALID"}},
                )
            return httpx.Response(200, json={"ok": True})
        return httpx.Response(200, json={"status": "ok"})

    transport = httpx.MockTransport(handler)
    sess = e2e.IsolatedHttpSession("test_csrf", base_url="http://mock.local", transport=transport)
    try:
        r_csrf = sess.fetch_csrf()
        assert r_csrf.status_code == 204
        assert sess.csrf_token == "csrf-secret-token-abc123"

        # GET does not inject CSRF header.
        assert sess.get("/api/v1/health").status_code == 200
        assert seen_headers[-1] == ("GET", "/api/v1/health", None)

        # POST automatically injects X-XSRF-TOKEN.
        assert sess.post("/api/v1/demo/seed").status_code == 200
        assert seen_headers[-1] == ("POST", "/api/v1/demo/seed", "csrf-secret-token-abc123")

        # omit_csrf=True suppresses header -> server blocks with 403.
        r_blocked = sess.post("/api/v1/demo/seed", omit_csrf=True)
        assert r_blocked.status_code == 403
        assert seen_headers[-1] == ("POST", "/api/v1/demo/seed", None)

        # Logout with Max-Age=0 clears cached token.
        assert sess.post("/api/v1/auth/logout").status_code == 204
        assert sess.csrf_token is None
    finally:
        sess.close()


def test_e2e_skip_unmerged_vs_strict_and_json_report_schema(tmp_path: Path) -> None:
    e2e = _load_script_module(E2E_SCRIPT, "goalroute_live_e2e_suite")

    def mock_handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/v1/health":
            return httpx.Response(200, json={"status": "ok"})
        if path == "/api/v1/auth/csrf":
            return httpx.Response(
                204,
                headers={"Set-Cookie": "gr_csrf=mock-csrf-token-0123456789; Path=/"},
            )
        if path == "/api/v1/auth/register":
            if request.headers.get("X-XSRF-TOKEN") != "mock-csrf-token-0123456789":
                return httpx.Response(403, json={"error": {"code": "CSRF_TOKEN_INVALID"}})
            body = json.loads(request.content.decode("utf-8"))
            uid = "user_a_01" if "user-a" in body["email"] else "user_b_02"
            return httpx.Response(201, json={"userId": uid, "email": body["email"]})
        if path == "/api/v1/auth/me":
            return httpx.Response(200, json={"userId": "user_a_01", "email": "mock@example.com"})
        if path == "/.well-known/agent.json":
            return httpx.Response(
                200,
                json={
                    "name": "GoalRoute Personal Execution OS",
                    "protocol": "a2a/1.0",
                    "mcpEndpoint": "/mcp",
                    "skills": ["plan"],
                },
            )
        # All unmerged 4.0 routes return 404.
        return httpx.Response(404, json={"detail": "Not Found"})

    transport = httpx.MockTransport(mock_handler)
    json_out = tmp_path / "e2e_report.json"

    # Run with --skip-unmerged
    report_skip = e2e.run_suite(
        base_url="http://mock.local",
        skip_unmerged=True,
        strict=False,
        transport=transport,
        json_out=json_out,
    )
    assert json_out.is_file()
    payload = json.loads(json_out.read_text(encoding="utf-8"))

    # Verify JSON report schema completeness.
    for key in (
        "baseUrl",
        "startedAt",
        "finishedAt",
        "durationMs",
        "strict",
        "skipUnmerged",
        "exitCode",
        "summary",
        "byCategory",
        "results",
    ):
        assert key in payload
    assert payload["summary"]["total"] == len(payload["results"]) >= 45
    assert payload["summary"]["total"] == (
        payload["summary"]["passed"]
        + payload["summary"]["skippedUnmerged"]
        + payload["summary"]["failed"]
    )

    by_id_skip = {r.check_id: r for r in report_skip.results}
    # Core checks 01, 02, 03, 04, 33 pass against mock transport.
    assert by_id_skip["01_health_check"].status == "PASS"
    assert by_id_skip["02_csrf_cookie_issued"].status == "PASS"
    assert by_id_skip["03_missing_csrf_blocked_403"].status == "PASS"
    assert by_id_skip["04_register_user_a_and_b"].status == "PASS"
    assert by_id_skip["33_a2a_agent_card_public"].status == "PASS"

    # Unmerged 4.0 endpoints returning 404 must be cleanly marked SKIPPED_UNMERGED.
    for unmerged_id in (
        "36_pat_issue_list_and_bearer_auth",
        "38_external_mcp_server_crud",
        "51_bilibili_course_parse",
        "57_china_holidays_2027",
        "62_life_rpg_profile",
    ):
        assert by_id_skip[unmerged_id].status == "SKIPPED_UNMERGED"
        assert by_id_skip[unmerged_id].http_status == 404

    # Run with --strict (even when skip_unmerged=True, strict must take precedence!).
    report_strict = e2e.run_suite(
        base_url="http://mock.local",
        skip_unmerged=True,
        strict=True,
        transport=transport,
    )
    assert report_strict.strict is True
    assert report_strict.skip_unmerged is False
    assert report_strict.skipped_unmerged == 0
    assert report_strict.exit_code == 1

    by_id_strict = {r.check_id: r for r in report_strict.results}
    for unmerged_id in (
        "36_pat_issue_list_and_bearer_auth",
        "57_china_holidays_2027",
        "62_life_rpg_profile",
    ):
        assert by_id_strict[unmerged_id].status == "FAIL"
        assert "[strict]" in by_id_strict[unmerged_id].detail

    # Summary table renderer produces clean readable output.
    table_text = e2e.render_summary_table(report_skip)
    assert "GoalRoute 4.0 Live E2E Verification Suite" in table_text
    assert "SKIPPED_UNMERGED" in table_text


def test_e2e_obsidian_check_supports_plain_text_markdown_and_zip() -> None:
    """Verify check 56 accepts both plain text/markdown and real ZIP Obsidian exports."""
    e2e = _load_script_module(E2E_SCRIPT, "goalroute_live_e2e_suite")

    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("00-总览看板.md", "# 总览\n")
        zf.writestr("01-目标路线/goal.md", "# 目标\n")
        zf.writestr("02-个人方法卡/skill.md", "# 方法卡\n")
    zip_bytes = zip_buf.getvalue()

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/vault/export/obsidian":
            fmt = request.url.params.get("format")
            if fmt == "markdown":
                return httpx.Response(
                    200,
                    headers={"Content-Type": "text/markdown; charset=utf-8"},
                    text="---\ntitle: GoalRoute\n---\n```mermaid\ngantt\n  title 计划\n```\n",
                )
            if fmt == "zip":
                return httpx.Response(
                    200,
                    headers={"Content-Type": "application/zip"},
                    content=zip_bytes,
                )
        return httpx.Response(404)

    suite = e2e.LiveE2ESuite(
        base_url="http://mock.local",
        transport=httpx.MockTransport(handler),
    )
    suite._user_a = suite._new_ephemeral_session("user_a")
    suite.state["goal_a_id"] = "goal_01"
    try:
        http_status, detail = suite._chk_56_vault_obsidian_zip()
        assert http_status == 200
        assert "valid ZIP" in detail
    finally:
        suite._user_a.close()
