#!/usr/bin/env python3
"""GoalRoute 4.0 comprehensive live HTTP End-to-End verification suite.

Covers 63 end-to-end checks across all GoalRoute 1.0–4.0 domains defined in
``docs/design/20-GoalRoute2.0共享契约.md`` (§1–§9) and the actual FastAPI route
implementations under ``backend/app/api/routes/``.

Dependencies: Python 3.12 standard library + ``httpx`` only.

Example usage:
    python scripts/thesis_benchmarks/run_live_e2e_suite.py \\
        --base-url http://localhost:8080 --skip-unmerged

    python scripts/thesis_benchmarks/run_live_e2e_suite.py \\
        --base-url http://localhost:8080 --strict --json-out /tmp/e2e_report.json
"""

from __future__ import annotations

import argparse
import base64
import inspect
import io
import json
import re
import sys
import time
import zipfile
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import httpx

CheckStatus = Literal["PASS", "FAIL", "SKIPPED_UNMERGED"]

# Actual backend uses ``XSRF-TOKEN`` (app/core/security.py); contract §8.4 also
# references ``gr_csrf``. We extract whichever is present so both work cleanly.
CSRF_COOKIE_NAMES: tuple[str, ...] = ("XSRF-TOKEN", "gr_csrf")
CSRF_HEADER_NAME = "X-XSRF-TOKEN"
UNSAFE_HTTP_METHODS: frozenset[str] = frozenset({"POST", "PUT", "PATCH", "DELETE"})
UNMERGED_HTTP_STATUSES: frozenset[int] = frozenset({404, 405, 501})

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")

ClientFactory = Callable[..., httpx.Client]


class UnmergedEndpointError(Exception):
    """Raised when an unmerged 4.0 endpoint responds with 404/405/501 (or depends on one)."""

    def __init__(self, message: str, *, http_status: int | None = None) -> None:
        super().__init__(message)
        self.http_status = http_status


class CheckAssertionError(AssertionError):
    """Raised when a live E2E assertion fails with optional HTTP status context."""

    def __init__(self, message: str, *, http_status: int | None = None) -> None:
        super().__init__(message)
        self.http_status = http_status


@dataclass(frozen=True)
class CheckSpec:
    """Declarative metadata for a registered E2E check."""

    check_id: str
    name: str
    category: str
    endpoint: str
    allow_unmerged: bool = False


@dataclass
class CheckResult:
    """Outcome of executing a single E2E check."""

    check_id: str
    name: str
    category: str
    endpoint: str
    status: CheckStatus
    latency_ms: float
    http_status: int | None = None
    detail: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "checkId": self.check_id,
            "name": self.name,
            "category": self.category,
            "endpoint": self.endpoint,
            "status": self.status,
            "latencyMs": round(self.latency_ms, 2),
            "httpStatus": self.http_status,
            "detail": self.detail,
        }


@dataclass
class SuiteReport:
    """Structured summary of a full E2E suite execution."""

    base_url: str
    started_at: str
    finished_at: str
    duration_ms: float
    strict: bool
    skip_unmerged: bool
    total: int
    passed: int
    skipped_unmerged: int
    failed: int
    by_category: dict[str, dict[str, int]] = field(default_factory=dict)
    results: list[CheckResult] = field(default_factory=list)

    @property
    def exit_code(self) -> int:
        if self.failed > 0:
            return 1
        if self.strict and self.skipped_unmerged > 0:
            return 1
        return 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "baseUrl": self.base_url,
            "startedAt": self.started_at,
            "finishedAt": self.finished_at,
            "durationMs": round(self.duration_ms, 2),
            "strict": self.strict,
            "skipUnmerged": self.skip_unmerged,
            "exitCode": self.exit_code,
            "summary": {
                "total": self.total,
                "passed": self.passed,
                "skippedUnmerged": self.skipped_unmerged,
                "failed": self.failed,
            },
            "byCategory": self.by_category,
            "results": [item.to_dict() for item in self.results],
        }


def extract_csrf_token(cookies: httpx.Cookies) -> str | None:
    """Extract the active CSRF token from an ``httpx.Cookies`` jar.

    Checks ``XSRF-TOKEN`` (current backend) and ``gr_csrf`` (4.0 contract),
    iterating the underlying cookie jar so rotated cookies take precedence.
    """
    found: dict[str, str] = {}
    for cookie in cookies.jar:
        if cookie.name in CSRF_COOKIE_NAMES and cookie.value:
            found[cookie.name] = cookie.value
    for name in CSRF_COOKIE_NAMES:
        val = found.get(name) or cookies.get(name)
        if val:
            return str(val)
    return None


def build_sample_docx_bytes() -> bytes:
    """Construct a valid in-memory OOXML ``.docx`` ZIP archive with Chinese headings."""
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>"
        "<w:p><w:pPr><w:pStyle w:val=\"Heading1\"/></w:pPr>"
        "<w:r><w:t>第一章 神经符号排期引擎开题计划</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>本周完成 OR-Tools CP-SAT 约束建模、周容量门禁与已完成任务强锁保护验证。</w:t></w:r></w:p>"
        "<w:p><w:pPr><w:pStyle w:val=\"Heading2\"/></w:pPr>"
        "<w:r><w:t>1.1 MUS 最小冲突核与反事实松弛实验</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>针对 110% 至 200% 过载场景验证二分删除过滤算法收敛最小冲突核并恢复可行解。</w:t></w:r></w:p>"
        "<w:p><w:pPr><w:pStyle w:val=\"Heading2\"/></w:pPr>"
        "<w:r><w:t>1.2 论文第四章定量评测与复盘验收</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>整理三线表实验结果，核对乐观锁 409 冲突拦截率与安全护栏通过率。</w:t></w:r></w:p>"
        "</w:body></w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types.encode("utf-8"))
        zf.writestr("_rels/.rels", rels.encode("utf-8"))
        zf.writestr("word/document.xml", document_xml.encode("utf-8"))
    return buf.getvalue()


def _create_httpx_client(
    base_url: str,
    timeout: float,
    transport: httpx.BaseTransport | None,
    client_factory: ClientFactory | None,
) -> httpx.Client:
    if client_factory is not None:
        sig = inspect.signature(client_factory)
        params = sig.parameters
        kwargs: dict[str, Any] = {}
        if "base_url" in params:
            kwargs["base_url"] = base_url
        if "timeout" in params:
            kwargs["timeout"] = timeout
        if "transport" in params and transport is not None:
            kwargs["transport"] = transport
        return client_factory(**kwargs)
    return httpx.Client(
        base_url=base_url,
        timeout=timeout,
        transport=transport,
        follow_redirects=False,
    )


class IsolatedHttpSession:
    """Isolated HTTP client with its own cookie jar and automatic CSRF injection."""

    def __init__(
        self,
        label: str,
        *,
        base_url: str,
        timeout: float = 20.0,
        transport: httpx.BaseTransport | None = None,
        client_factory: ClientFactory | None = None,
    ) -> None:
        self.label = label
        self.base_url = base_url.rstrip("/")
        self.client = _create_httpx_client(
            self.base_url,
            timeout=timeout,
            transport=transport,
            client_factory=client_factory,
        )
        self._last_csrf: str | None = None

    def close(self) -> None:
        self.client.close()

    @property
    def csrf_token(self) -> str | None:
        token = extract_csrf_token(self.client.cookies)
        if token:
            self._last_csrf = token
            return token
        return self._last_csrf

    def fetch_csrf(self) -> httpx.Response:
        resp = self.client.get("/api/v1/auth/csrf")
        self._sync_csrf_from_response(resp)
        return resp

    def _sync_csrf_from_response(self, resp: httpx.Response) -> None:
        token = extract_csrf_token(self.client.cookies)
        if token:
            self._last_csrf = token
            return

        # If the server explicitly cleared the CSRF cookie (e.g. logout Max-Age=0),
        # drop any cached token instead of re-injecting a stale or empty value.
        cleared = False
        for header_val in resp.headers.get_list("set-cookie"):
            parts = [p.strip() for p in header_val.split(";")]
            if not parts or "=" not in parts[0]:
                continue
            cname, raw_val = parts[0].split("=", 1)
            cname = cname.strip()
            if cname not in CSRF_COOKIE_NAMES:
                continue
            attrs_lower = {p.lower() for p in parts[1:]}
            cval = raw_val.strip().strip('"').strip("'")
            if not cval or "max-age=0" in attrs_lower:
                cleared = True
                continue
            self._last_csrf = cval
            self.client.cookies.set(cname, cval)
            return

        if cleared:
            self._last_csrf = None

    def request(
        self,
        method: str,
        path: str,
        *,
        json_body: Any = None,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        omit_csrf: bool = False,
        ensure_csrf: bool = True,
    ) -> httpx.Response:
        upper_method = method.upper()
        req_headers = dict(headers or {})
        if upper_method in UNSAFE_HTTP_METHODS and not omit_csrf:
            if CSRF_HEADER_NAME not in req_headers:
                token = self.csrf_token
                if not token and ensure_csrf:
                    self.fetch_csrf()
                    token = self.csrf_token
                if token:
                    req_headers[CSRF_HEADER_NAME] = token

        kwargs: dict[str, Any] = {"headers": req_headers}
        if params is not None:
            kwargs["params"] = params
        if json_body is not None:
            kwargs["json"] = json_body

        resp = self.client.request(upper_method, path, **kwargs)
        self._sync_csrf_from_response(resp)
        return resp

    def get(
        self,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> httpx.Response:
        return self.request("GET", path, params=params, headers=headers)

    def post(
        self,
        path: str,
        *,
        json_body: Any = None,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        omit_csrf: bool = False,
    ) -> httpx.Response:
        return self.request(
            "POST",
            path,
            json_body=json_body,
            params=params,
            headers=headers,
            omit_csrf=omit_csrf,
        )

    def put(
        self,
        path: str,
        *,
        json_body: Any = None,
        headers: dict[str, str] | None = None,
        omit_csrf: bool = False,
    ) -> httpx.Response:
        return self.request(
            "PUT",
            path,
            json_body=json_body,
            headers=headers,
            omit_csrf=omit_csrf,
        )

    def patch(
        self,
        path: str,
        *,
        json_body: Any = None,
        headers: dict[str, str] | None = None,
        omit_csrf: bool = False,
    ) -> httpx.Response:
        return self.request(
            "PATCH",
            path,
            json_body=json_body,
            headers=headers,
            omit_csrf=omit_csrf,
        )

    def delete(
        self,
        path: str,
        *,
        headers: dict[str, str] | None = None,
        omit_csrf: bool = False,
    ) -> httpx.Response:
        return self.request("DELETE", path, headers=headers, omit_csrf=omit_csrf)


def _safe_json(resp: httpx.Response) -> Any:
    try:
        return resp.json()
    except Exception:
        return None


def _error_code(resp: httpx.Response) -> str | None:
    body = _safe_json(resp)
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict) and isinstance(err.get("code"), str):
            return err["code"]
        detail = body.get("detail")
        if isinstance(detail, str):
            return detail
    return None


def _snippet(resp: httpx.Response, limit: int = 180) -> str:
    text = (resp.text or "").replace("\n", " ").strip()
    if len(text) <= limit:
        return text
    return text[:limit] + "..."


def _has_cjk(text: str | None) -> bool:
    return bool(text and _CJK_RE.search(text))


def _diffs_to_commands(diffs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    commands: list[dict[str, Any]] = []
    for diff in diffs:
        op = diff.get("operation")
        cmd: dict[str, Any] = {
            "operation": op,
            "entityType": diff.get("entityType"),
            "targetId": diff.get("targetId"),
            "localRef": diff.get("localRef"),
            "after": None if op == "KEEP" else diff.get("after"),
            "reason": diff.get("reason"),
        }
        commands.append(cmd)
    return commands


class LiveE2ESuite:
    """Comprehensive 63-check live HTTP E2E verification suite for GoalRoute 4.0."""

    def __init__(
        self,
        base_url: str = "http://localhost:8080",
        *,
        timeout: float = 20.0,
        skip_unmerged: bool = False,
        strict: bool = False,
        verbose: bool = False,
        transport: httpx.BaseTransport | None = None,
        client_factory: ClientFactory | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        # --strict always supersedes --skip-unmerged so unmerged routes fail the gate.
        self.strict = bool(strict)
        self.skip_unmerged = bool(skip_unmerged) and not self.strict
        self.verbose = bool(verbose)
        self.transport = transport
        self.client_factory = client_factory

        self._run_tag = f"{int(time.time())}-{uuid4().hex[:8]}"
        self._password = f"GrE2e!{uuid4().hex[:12]}#9"
        self.user_a_email = f"e2e-user-a-{self._run_tag}@example.com"
        self.user_b_email = f"e2e-user-b-{self._run_tag}@example.com"
        self.state: dict[str, Any] = {}

        self._anon: IsolatedHttpSession | None = None
        self._user_a: IsolatedHttpSession | None = None
        self._user_b: IsolatedHttpSession | None = None

        self._checks: list[tuple[CheckSpec, Callable[[], tuple[int | None, str]]]] = (
            self._build_registry()
        )

    def registered_checks(self) -> list[CheckSpec]:
        """Return metadata for every registered check without executing HTTP calls."""
        return [spec for spec, _ in self._checks]

    @property
    def anon(self) -> IsolatedHttpSession:
        assert self._anon is not None
        return self._anon

    @property
    def user_a(self) -> IsolatedHttpSession:
        assert self._user_a is not None
        return self._user_a

    @property
    def user_b(self) -> IsolatedHttpSession:
        assert self._user_b is not None
        return self._user_b

    def _new_ephemeral_session(self, label: str) -> IsolatedHttpSession:
        return IsolatedHttpSession(
            label,
            base_url=self.base_url,
            timeout=self.timeout,
            transport=self.transport,
            client_factory=self.client_factory,
        )

    def _guard_unmerged(
        self,
        resp: httpx.Response,
        *,
        method: str,
        path: str,
    ) -> None:
        if resp.status_code in UNMERGED_HTTP_STATUSES:
            raise UnmergedEndpointError(
                f"unmerged route ({resp.status_code} on {method} {path})",
                http_status=resp.status_code,
            )
        # Nginx SPA fallback returns HTML 200 when a non-/api path is not proxied.
        content_type = resp.headers.get("content-type", "").lower()
        if resp.status_code == 200 and "text/html" in content_type:
            raise UnmergedEndpointError(
                f"unmerged route (HTML SPA fallback on {method} {path})",
                http_status=resp.status_code,
            )

    def _assert_status(
        self,
        resp: httpx.Response,
        expected: int | tuple[int, ...],
        context: str,
    ) -> None:
        valid = (expected,) if isinstance(expected, int) else expected
        if resp.status_code not in valid:
            raise CheckAssertionError(
                f"{context}: expected HTTP {valid}, got {resp.status_code} ({_snippet(resp)})",
                http_status=resp.status_code,
            )

    def _require_state(self, key: str, *, unmerged_dep: bool = False) -> Any:
        val = self.state.get(key)
        if val is None:
            if unmerged_dep:
                raise UnmergedEndpointError(
                    f"prerequisite '{key}' was not produced (upstream route unmerged)"
                )
            raise CheckAssertionError(f"missing prerequisite state '{key}' from earlier check")
        return val

    def _refresh_goal_a(self) -> dict[str, Any]:
        goal_id = self._require_state("goal_a_id")
        resp = self.user_a.get(f"/api/v1/goals/{goal_id}")
        self._assert_status(resp, 200, "refresh goal_a")
        data = _safe_json(resp)
        if not isinstance(data, dict) or "goal" not in data:
            raise CheckAssertionError("invalid GoalDetail payload", http_status=resp.status_code)
        self.state["goal_a_detail"] = data
        self.state["goal_a_sv"] = data["goal"]["sourceVersion"]
        tasks = data.get("tasks") or []
        completed = [t for t in tasks if t.get("status") == "COMPLETED"]
        mutable = [t for t in tasks if t.get("status") in ("TODO", "IN_PROGRESS")]
        blocked = [t for t in tasks if t.get("status") == "BLOCKED"]
        self.state["goal_a_completed_ids"] = [t["taskId"] for t in completed]
        if completed:
            self.state["completed_task_id"] = completed[0]["taskId"]
        if mutable:
            self.state["mutable_task_id"] = mutable[0]["taskId"]
            self.state["mutable_task"] = mutable[0]
        if blocked:
            self.state["friction_task_id"] = blocked[0]["taskId"]
        elif mutable:
            self.state["friction_task_id"] = mutable[-1]["taskId"]
        return data

    # -----------------------------------------------------------------------
    # Registry (63 checks across 8 categories)
    # -----------------------------------------------------------------------

    def _build_registry(
        self,
    ) -> list[tuple[CheckSpec, Callable[[], tuple[int | None, str]]]]:
        return [
            # --- Category 1: Auth, CSRF, Demo Seed & Cross-User 404 Matrix (12 checks) ---
            (
                CheckSpec("01_health_check", "Health check OK", "auth_csrf_isolation", "GET /api/v1/health"),
                self._chk_01_health,
            ),
            (
                CheckSpec("02_csrf_cookie_issued", "CSRF cookie issuance", "auth_csrf_isolation", "GET /api/v1/auth/csrf"),
                self._chk_02_csrf_cookie,
            ),
            (
                CheckSpec("03_missing_csrf_blocked_403", "Missing X-XSRF-TOKEN blocked (403)", "auth_csrf_isolation", "POST /api/v1/auth/register"),
                self._chk_03_missing_csrf_403,
            ),
            (
                CheckSpec("04_register_user_a_and_b", "Register isolated User A & User B", "auth_csrf_isolation", "POST /api/v1/auth/register"),
                self._chk_04_register_users,
            ),
            (
                CheckSpec("05_auth_me_verified", "Session identity /auth/me isolation", "auth_csrf_isolation", "GET /api/v1/auth/me"),
                self._chk_05_auth_me,
            ),
            (
                CheckSpec("06_logout_login_roundtrip", "Logout revokes session & login restores", "auth_csrf_isolation", "POST /api/v1/auth/logout -> /login"),
                self._chk_06_logout_login,
            ),
            (
                CheckSpec("07_demo_seed_user_a", "Demo seed populates goals/tasks/logs", "auth_csrf_isolation", "POST /api/v1/demo/seed"),
                self._chk_07_demo_seed,
            ),
            (
                CheckSpec("08_cross_user_404_goal", "Cross-user 404 on Goal read & mutate", "auth_csrf_isolation", "GET/PATCH /api/v1/goals/{id}"),
                self._chk_08_cross_user_goal,
            ),
            (
                CheckSpec("09_cross_user_404_task", "Cross-user 404 on Task mutate & logs", "auth_csrf_isolation", "PATCH/GET /api/v1/tasks/{id}"),
                self._chk_09_cross_user_task,
            ),
            (
                CheckSpec("10_cross_user_404_proposal", "Cross-user 404 on Proposal read & reject", "auth_csrf_isolation", "GET/POST /api/v1/proposals/{id}"),
                self._chk_10_cross_user_proposal,
            ),
            (
                CheckSpec("11_cross_user_404_timeline_memory", "Cross-user 404 on Timeline & Memory", "auth_csrf_isolation", "GET /timeline & DELETE /memory/events/{id}"),
                self._chk_11_cross_user_timeline_memory,
            ),
            (
                CheckSpec("12_cross_user_404_review_card", "Cross-user 404 on SM-2 ReviewCard", "auth_csrf_isolation", "POST /learning/review-cards/{id}/grade"),
                self._chk_12_cross_user_review_card,
            ),
            # --- Category 2: Mission Runner, Read-Only Chat & Offline Chinese Planning (4 checks) ---
            (
                CheckSpec("13_mission_runner_multistep", "Mission Runner multi-step autonomous flow", "agent_planning_chat", "POST /api/v1/agent/missions", allow_unmerged=True),
                self._chk_13_mission_runner,
            ),
            (
                CheckSpec("14_readonly_assistant_chat", "Read-only assistant chat not falsely blocked", "agent_planning_chat", "POST /api/v1/agent-sessions/{id}/messages/{mid}/reply"),
                self._chk_14_readonly_chat,
            ),
            (
                CheckSpec("15_goal_draft_chinese", "Goal draft preserves Chinese title", "agent_planning_chat", "POST /api/v1/assistant/goal-draft", allow_unmerged=True),
                self._chk_15_goal_draft_chinese,
            ),
            (
                CheckSpec("16_offline_planning_chinese", "Offline planning preserves Chinese titles", "agent_planning_chat", "POST /api/v1/goals/{id}/planning-attempts"),
                self._chk_16_offline_planning_chinese,
            ),
            # --- Category 3: CP-SAT Pareto, MUS, Proposal, CAS 409, Rebase, Immutability (7 checks) ---
            (
                CheckSpec("17_cpsat_pareto_3_variants", "CP-SAT Pareto generates 3 read-only variants", "cpsat_mus_cas_immutability", "POST /api/v1/goals/{id}/simulate-pareto"),
                self._chk_17_cpsat_pareto,
            ),
            (
                CheckSpec("18_overload_mus_conflict_core", "Overload triggers minimal MUS core & counterfactuals", "cpsat_mus_cas_immutability", "POST /api/v1/goals/{id}/simulate-pareto"),
                self._chk_18_overload_mus,
            ),
            (
                CheckSpec("19_proposal_from_simulation", "Simulation variant stages PENDING_REVIEW Proposal", "cpsat_mus_cas_immutability", "POST /api/v1/goals/{id}/proposals/from-simulation"),
                self._chk_19_proposal_from_sim,
            ),
            (
                CheckSpec("20_completed_task_immutability", "Completed task 100% KEEP across sim/proposal/rollback", "cpsat_mus_cas_immutability", "POST /proposals/from-simulation & /rollback-proposal"),
                self._chk_20_completed_immutability,
            ),
            (
                CheckSpec("21_cas_409_source_version_conflict", "CAS optimistic lock blocks stale confirm with 409", "cpsat_mus_cas_immutability", "POST /api/v1/proposals/{id}/confirm"),
                self._chk_21_cas_409_conflict,
            ),
            (
                CheckSpec("22_rebase_preview_after_409", "3-way rebase preview resolves stale proposal diff", "cpsat_mus_cas_immutability", "GET /api/v1/proposals/{id}/rebase-preview"),
                self._chk_22_rebase_preview,
            ),
            (
                CheckSpec("23_friction_break_microsteps", "5-minute anti-procrastination micro-step breakdown", "cpsat_mus_cas_immutability", "POST /api/v1/tasks/{id}/friction-break"),
                self._chk_23_friction_break,
            ),
            # --- Category 4: Routines, Dream/Skills, Cognitive/Patrol, Timeline, Memory, Calendar (9 checks) ---
            (
                CheckSpec("24_agent_routines_list_init", "Scheduled routines auto-init & list", "routines_memory_cognitive_calendar", "GET /api/v1/agent/routines", allow_unmerged=True),
                self._chk_24_routines_list,
            ),
            (
                CheckSpec("25_agent_routines_patch_and_run", "Scheduled routines PATCH & real execution", "routines_memory_cognitive_calendar", "PATCH/POST /api/v1/agent/routines/{id}/run", allow_unmerged=True),
                self._chk_25_routines_patch_run,
            ),
            (
                CheckSpec("26_dream_consolidate_and_skills", "Sleep-time dream consolidation & SKILL.md CRUD", "routines_memory_cognitive_calendar", "POST /assistant/dream-consolidate & /skills"),
                self._chk_26_dream_and_skills,
            ),
            (
                CheckSpec("27_cognitive_profile_and_patrol", "Cognitive twin EWMA profile & patrol alerts", "routines_memory_cognitive_calendar", "GET /assistant/cognitive-profile & /patrol/run"),
                self._chk_27_cognitive_and_patrol,
            ),
            (
                CheckSpec("28_memory_graph_create_delete", "Episodic memory graph create & physical delete", "routines_memory_cognitive_calendar", "POST/GET/DELETE /api/v1/memory/events"),
                self._chk_28_memory_crud,
            ),
            (
                CheckSpec("29_timeline_frames_and_snapshot", "Plan Time Machine frames & historical snapshot", "routines_memory_cognitive_calendar", "GET /api/v1/goals/{id}/timeline/{rev}"),
                self._chk_29_timeline_snapshot,
            ),
            (
                CheckSpec("30_global_calendar_natural_week_load", "Unified natural-week portfolio load consistency", "routines_memory_cognitive_calendar", "GET /api/v1/calendar/global"),
                self._chk_30_global_calendar_consistency,
            ),
            (
                CheckSpec("31_export_weekly_brief", "Weekly brief Sankey & heatmap export", "routines_memory_cognitive_calendar", "GET /api/v1/export/weekly-brief"),
                self._chk_31_weekly_brief,
            ),
            (
                CheckSpec("32_export_upcoming_schedule", "Upcoming schedule preview export", "routines_memory_cognitive_calendar", "GET /api/v1/export/upcoming-schedule", allow_unmerged=True),
                self._chk_32_upcoming_schedule,
            ),
            # --- Category 5: PAT, MCP JSON-RPC 2.0, A2A, External MCP, Mobile & ICS (8 checks) ---
            (
                CheckSpec("33_a2a_agent_card_public", "Public /.well-known/agent.json card (zero PII)", "pat_mcp_a2a_mobile_ics", "GET /.well-known/agent.json"),
                self._chk_33_a2a_card,
            ),
            (
                CheckSpec("34_mcp_manifest_and_failclosed_401", "Fail-closed /mcp 401 & authenticated manifest", "pat_mcp_a2a_mobile_ics", "POST /mcp & GET /integrations/mcp/manifest"),
                self._chk_34_mcp_manifest_and_401,
            ),
            (
                CheckSpec("35_mcp_jsonrpc_init_list_call", "MCP JSON-RPC 2.0 initialize, tools/list, tools/call", "pat_mcp_a2a_mobile_ics", "POST /mcp"),
                self._chk_35_mcp_jsonrpc_flow,
            ),
            (
                CheckSpec("36_pat_issue_list_and_bearer_auth", "PAT issue, list & Bearer auth on /mcp", "pat_mcp_a2a_mobile_ics", "POST/GET /api/v1/integrations/tokens", allow_unmerged=True),
                self._chk_36_pat_issue_and_auth,
            ),
            (
                CheckSpec("37_pat_revoke_rejected", "Revoked PAT immediately rejected (401)", "pat_mcp_a2a_mobile_ics", "DELETE /api/v1/integrations/tokens/{id}", allow_unmerged=True),
                self._chk_37_pat_revoke_rejected,
            ),
            (
                CheckSpec("38_external_mcp_server_crud", "External MCP server CRUD & cross-user 404", "pat_mcp_a2a_mobile_ics", "GET/POST/PATCH/DELETE /integrations/mcp/servers", allow_unmerged=True),
                self._chk_38_external_mcp_crud,
            ),
            (
                CheckSpec("39_mobile_quick_capture", "Mobile quick-capture stages without mutating revision", "pat_mcp_a2a_mobile_ics", "POST /api/v1/integrations/mobile/quick-capture", allow_unmerged=True),
                self._chk_39_mobile_quick_capture,
            ),
            (
                CheckSpec("40_calendar_ics_rfc5545_export", "RFC 5545 .ics calendar feed export", "pat_mcp_a2a_mobile_ics", "GET /api/v1/export/calendar.ics"),
                self._chk_40_calendar_ics,
            ),
            # --- Category 6: WeChat Simulator & GRTP Telemetry Inbox (4 checks) ---
            (
                CheckSpec("41_wechat_status_and_bind_code", "WeChat simulator status & bind-code", "wechat_telemetry_sync", "GET /channels/wechat/status & POST /bind-code"),
                self._chk_41_wechat_status_bind,
            ),
            (
                CheckSpec("42_wechat_simulate_proposal_confirm_sync", "WeChat message -> proposal -> confirm -> calendar sync", "wechat_telemetry_sync", "POST /api/v1/channels/wechat/simulate"),
                self._chk_42_wechat_full_loop,
            ),
            (
                CheckSpec("43_wechat_heartbeat_dispatch", "Proactive heartbeat patrol dispatch to WeChat", "wechat_telemetry_sync", "POST /api/v1/channels/heartbeat/dispatch"),
                self._chk_43_wechat_heartbeat,
            ),
            (
                CheckSpec("44_grtp_telemetry_inbox_confirm", "GRTP simulate-sample -> pending -> confirm & HMAC guard", "wechat_telemetry_sync", "POST /telemetry/simulate-sample -> /confirm"),
                self._chk_44_grtp_telemetry_loop,
            ),
            # --- Category 7: Knowledge Dojo, SM-2 Persistence & 4-Expert Council (6 checks) ---
            (
                CheckSpec("45_sm2_review_cards_persist_grade", "SM-2 review cards create, due query & grade", "dojo_sm2_council", "POST/GET /api/v1/learning/review-cards"),
                self._chk_45_sm2_persist_grade,
            ),
            (
                CheckSpec("46_dojo_synthesize_pack", "NotebookLM dojo synthesize concepts, podcast & quiz", "dojo_sm2_council", "POST /api/v1/dojo/goals/{id}/synthesize", allow_unmerged=True),
                self._chk_46_dojo_synthesize,
            ),
            (
                CheckSpec("47_dojo_grounded_ask", "NotebookLM dojo grounded Q&A with citations", "dojo_sm2_council", "POST /api/v1/dojo/goals/{id}/ask", allow_unmerged=True),
                self._chk_47_dojo_ask,
            ),
            (
                CheckSpec("48_dojo_quiz_save_sm2", "Dojo quiz flashcards persist into SM-2 table", "dojo_sm2_council", "POST /api/v1/dojo/quiz/save-sm2", allow_unmerged=True),
                self._chk_48_dojo_save_sm2,
            ),
            (
                CheckSpec("49_council_deliberate_4_experts", "4-expert advisory council 2-round deliberation", "dojo_sm2_council", "POST /api/v1/council/deliberate", allow_unmerged=True),
                self._chk_49_council_deliberate,
            ),
            (
                CheckSpec("50_council_consensus_to_proposal", "Council consensus converts to PENDING_REVIEW Proposal", "dojo_sm2_council", "POST /api/v1/council/to-proposal", allow_unmerged=True),
                self._chk_50_council_to_proposal,
            ),
            # --- Category 8: China Connectors, Vault, Holidays, Benchmark & Extras (13 checks) ---
            (
                CheckSpec("51_bilibili_course_parse", "Bilibili BV course parser with cognitive calibration", "china_vault_benchmark_extras", "POST /api/v1/importers/bilibili/parse", allow_unmerged=True),
                self._chk_51_bilibili_parse,
            ),
            (
                CheckSpec("52_url_clip_and_ssrf_block", "URL clip rawText + SSRF block (127.0.0.1 & 169.254.169.254)", "china_vault_benchmark_extras", "POST /api/v1/importers/url-clip", allow_unmerged=True),
                self._chk_52_url_clip_ssrf,
            ),
            (
                CheckSpec("53_leetcode_cn_and_gitee_pull", "LeetCode CN & Gitee connector staged telemetry pull", "china_vault_benchmark_extras", "POST /connectors/leetcode-cn/pull & /gitee/pull", allow_unmerged=True),
                self._chk_53_leetcode_gitee_pull,
            ),
            (
                CheckSpec("54_five_channel_push_whitelist", "5-channel push rejects non-whitelisted webhook URLs", "china_vault_benchmark_extras", "POST /api/v1/channels/push/test", allow_unmerged=True),
                self._chk_54_push_whitelist,
            ),
            (
                CheckSpec("55_vault_docx_markitdown_import", "In-memory .docx MarkItDown + PageIndex import", "china_vault_benchmark_extras", "POST /api/v1/vault/import-document", allow_unmerged=True),
                self._chk_55_vault_docx_import,
            ),
            (
                CheckSpec("56_vault_obsidian_zip_download", "Obsidian Vault real .zip archive & Mermaid export", "china_vault_benchmark_extras", "GET /api/v1/vault/export/obsidian?format=zip", allow_unmerged=True),
                self._chk_56_vault_obsidian_zip,
            ),
            (
                CheckSpec("57_china_holidays_2027", "China 2027 statutory holidays & compensatory days", "china_vault_benchmark_extras", "GET /api/v1/calendar/china-holidays?year=2027", allow_unmerged=True),
                self._chk_57_china_holidays,
            ),
            (
                CheckSpec("58_china_presets_and_flomo_guard", "China presets catalog & Flomo webhook whitelist", "china_vault_benchmark_extras", "GET /integrations/china-presets & POST /vault/flomo/push", allow_unmerged=True),
                self._chk_58_china_presets_flomo,
            ),
            (
                CheckSpec("59_github_connector_pull", "GitHub public connector staged telemetry pull", "china_vault_benchmark_extras", "POST /api/v1/connectors/github/pull"),
                self._chk_59_github_pull,
            ),
            (
                CheckSpec("60_thesis_ab_benchmark_run", "Thesis deterministic A/B guardrail benchmark (6 cases)", "china_vault_benchmark_extras", "POST /api/v1/benchmark/run-ab"),
                self._chk_60_thesis_ab_benchmark,
            ),
            (
                CheckSpec("61_voice_capture_multigoal", "Multi-goal spoken transcript intent extraction", "china_vault_benchmark_extras", "POST /api/v1/benchmark/voice-capture"),
                self._chk_61_voice_capture,
            ),
            (
                CheckSpec("62_life_rpg_profile", "Life-RPG progression profile endpoint", "china_vault_benchmark_extras", "GET /api/v1/rpg/profile", allow_unmerged=True),
                self._chk_62_life_rpg,
            ),
            (
                CheckSpec("63_podcast_wav_audio_stream", "WAV audio stream RIFF/WAVE header validation", "china_vault_benchmark_extras", "GET /api/v1/audio/ambient-wav", allow_unmerged=True),
                self._chk_63_wav_audio_stream,
            ),
            (
                CheckSpec("64_blueprints_and_mood_journal", "China blueprint catalog & mood-energy daily journal", "china_vault_benchmark_extras", "GET /api/v1/blueprints + POST /api/v1/journal/checkin"),
                self._chk_64_blueprints_and_journal,
            ),
            (
                CheckSpec("65_portability_csv_backup_audit", "CSV migrator dryRun, SHA-256 backup verify & system audit", "china_vault_benchmark_extras", "POST /api/v1/portability/import-csv + GET backup.json"),
                self._chk_65_portability_and_audit,
            ),
        ]

    # -----------------------------------------------------------------------
    # Execution Engine
    # -----------------------------------------------------------------------

    def run(self) -> SuiteReport:
        started_dt = datetime.now(UTC)
        suite_t0 = time.perf_counter()

        self._anon = self._new_ephemeral_session("anon")
        self._user_a = self._new_ephemeral_session("user_a")
        self._user_b = self._new_ephemeral_session("user_b")

        results: list[CheckResult] = []
        try:
            for spec, fn in self._checks:
                t0 = time.perf_counter()
                status: CheckStatus
                http_status: int | None = None
                detail = ""
                try:
                    http_status, detail = fn()
                    status = "PASS"
                except UnmergedEndpointError as exc:
                    http_status = exc.http_status
                    if self.skip_unmerged and spec.allow_unmerged:
                        status = "SKIPPED_UNMERGED"
                        detail = str(exc)
                    else:
                        status = "FAIL"
                        mode_tag = "strict" if self.strict else "unmerged"
                        detail = f"[{mode_tag}] {exc}"
                except CheckAssertionError as exc:
                    status = "FAIL"
                    http_status = exc.http_status
                    detail = str(exc)
                except Exception as exc:
                    status = "FAIL"
                    detail = f"{type(exc).__name__}: {exc}"

                latency_ms = (time.perf_counter() - t0) * 1000.0
                result = CheckResult(
                    check_id=spec.check_id,
                    name=spec.name,
                    category=spec.category,
                    endpoint=spec.endpoint,
                    status=status,
                    latency_ms=latency_ms,
                    http_status=http_status,
                    detail=detail,
                )
                results.append(result)
                if self.verbose:
                    print(
                        f"[{result.status:<16}] {result.check_id:<38} "
                        f"{result.latency_ms:7.1f}ms  {result.detail}",
                        file=sys.stderr,
                    )
        finally:
            for sess in (self._anon, self._user_a, self._user_b):
                if sess is not None:
                    sess.close()

        duration_ms = (time.perf_counter() - suite_t0) * 1000.0
        finished_dt = datetime.now(UTC)

        by_cat: dict[str, dict[str, int]] = {}
        passed = skipped = failed = 0
        for r in results:
            cat = by_cat.setdefault(
                r.category, {"total": 0, "passed": 0, "skippedUnmerged": 0, "failed": 0}
            )
            cat["total"] += 1
            if r.status == "PASS":
                passed += 1
                cat["passed"] += 1
            elif r.status == "SKIPPED_UNMERGED":
                skipped += 1
                cat["skippedUnmerged"] += 1
            else:
                failed += 1
                cat["failed"] += 1

        return SuiteReport(
            base_url=self.base_url,
            started_at=started_dt.isoformat(),
            finished_at=finished_dt.isoformat(),
            duration_ms=duration_ms,
            strict=self.strict,
            skip_unmerged=self.skip_unmerged,
            total=len(results),
            passed=passed,
            skipped_unmerged=skipped,
            failed=failed,
            by_category=by_cat,
            results=results,
        )

    # -----------------------------------------------------------------------
    # Category 1: Auth, CSRF, Demo Seed & Cross-User 404 Matrix
    # -----------------------------------------------------------------------

    def _chk_01_health(self) -> tuple[int, str]:
        resp = self.anon.get("/api/v1/health")
        self._assert_status(resp, 200, "GET /api/v1/health")
        body = _safe_json(resp)
        if not isinstance(body, dict) or body.get("status") != "ok":
            raise CheckAssertionError(f"unexpected health payload: {body!r}", http_status=resp.status_code)
        return resp.status_code, "status=ok"

    def _chk_02_csrf_cookie(self) -> tuple[int, str]:
        resp = self.user_a.fetch_csrf()
        self._assert_status(resp, 204, "GET /api/v1/auth/csrf")
        token = self.user_a.csrf_token
        if not token or len(token) < 12:
            raise CheckAssertionError("CSRF cookie not issued or too short", http_status=resp.status_code)
        return resp.status_code, f"csrf cookie issued (len={len(token)})"

    def _chk_03_missing_csrf_403(self) -> tuple[int, str]:
        probe = self._new_ephemeral_session("csrf_probe")
        try:
            probe.fetch_csrf()
            resp = probe.post(
                "/api/v1/auth/register",
                json_body={
                    "email": f"nocsrf-{self._run_tag}@example.com",
                    "password": self._password,
                    "displayName": "NoCsrfUser",
                },
                omit_csrf=True,
            )
            self._assert_status(resp, 403, "POST /auth/register without X-XSRF-TOKEN")
            code = _error_code(resp)
            if code != "CSRF_TOKEN_INVALID":
                raise CheckAssertionError(
                    f"expected CSRF_TOKEN_INVALID, got {code!r}", http_status=resp.status_code
                )
            return resp.status_code, f"blocked with {code}"
        finally:
            probe.close()

    def _chk_04_register_users(self) -> tuple[int, str]:
        self.user_a.fetch_csrf()
        resp_a = self.user_a.post(
            "/api/v1/auth/register",
            json_body={
                "email": self.user_a_email,
                "password": self._password,
                "displayName": "E2E用户A",
            },
        )
        self._assert_status(resp_a, 201, "register User A")
        data_a = _safe_json(resp_a)

        self.user_b.fetch_csrf()
        resp_b = self.user_b.post(
            "/api/v1/auth/register",
            json_body={
                "email": self.user_b_email,
                "password": self._password,
                "displayName": "E2E用户B",
            },
        )
        self._assert_status(resp_b, 201, "register User B")
        data_b = _safe_json(resp_b)

        if not isinstance(data_a, dict) or not isinstance(data_b, dict):
            raise CheckAssertionError("register returned non-JSON payload")
        uid_a = data_a.get("userId")
        uid_b = data_b.get("userId")
        if not uid_a or not uid_b or uid_a == uid_b:
            raise CheckAssertionError(f"invalid or identical userIds: {uid_a!r} vs {uid_b!r}")
        self.state["user_a_id"] = uid_a
        self.state["user_b_id"] = uid_b
        return resp_b.status_code, f"userA={uid_a}, userB={uid_b}"

    def _chk_05_auth_me(self) -> tuple[int, str]:
        uid_a = self._require_state("user_a_id")
        uid_b = self._require_state("user_b_id")

        resp_a = self.user_a.get("/api/v1/auth/me")
        self._assert_status(resp_a, 200, "User A /auth/me")
        me_a = _safe_json(resp_a)

        resp_b = self.user_b.get("/api/v1/auth/me")
        self._assert_status(resp_b, 200, "User B /auth/me")
        me_b = _safe_json(resp_b)

        if me_a.get("userId") != uid_a or me_a.get("email") != self.user_a_email:
            raise CheckAssertionError(f"User A /auth/me mismatch: {me_a!r}")
        if me_b.get("userId") != uid_b or me_b.get("email") != self.user_b_email:
            raise CheckAssertionError(f"User B /auth/me mismatch: {me_b!r}")
        return 200, "both accounts verified cleanly"

    def _chk_06_logout_login(self) -> tuple[int, str]:
        self._require_state("user_b_id")
        resp_out = self.user_b.post("/api/v1/auth/logout")
        self._assert_status(resp_out, 204, "User B logout")

        resp_anon = self.user_b.get("/api/v1/auth/me")
        self._assert_status(resp_anon, 401, "User B /auth/me after logout")

        self.user_b.fetch_csrf()
        resp_in = self.user_b.post(
            "/api/v1/auth/login",
            json_body={"email": self.user_b_email, "password": self._password},
        )
        self._assert_status(resp_in, 200, "User B re-login")
        data_in = _safe_json(resp_in)
        if not isinstance(data_in, dict) or data_in.get("email") != self.user_b_email:
            raise CheckAssertionError(f"re-login mismatch: {data_in!r}")
        return resp_in.status_code, "logout->401->login->200 verified"

    def _chk_07_demo_seed(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        resp = self.user_a.post("/api/v1/demo/seed")
        self._assert_status(resp, 200, "POST /api/v1/demo/seed")
        data = _safe_json(resp)
        if not isinstance(data, dict) or not data.get("seeded"):
            raise CheckAssertionError(f"demo seed returned unexpected payload: {data!r}")
        goal_ids = data.get("goalIds") or []
        if len(goal_ids) < 2 or int(data.get("taskCount", 0)) < 5:
            raise CheckAssertionError(f"demo seed insufficient data: {data!r}")

        self.state["goal_a_id"] = goal_ids[0]
        self.state["seeded_goal_ids"] = goal_ids
        detail = self._refresh_goal_a()

        # Fetch existing proposals on goal_a for cross-user 404 tests.
        prop_resp = self.user_a.get(f"/api/v1/goals/{goal_ids[0]}/proposals")
        self._assert_status(prop_resp, 200, "list proposals for seeded goal")
        props = _safe_json(prop_resp)
        if isinstance(props, list) and props:
            self.state["seeded_proposal_id"] = props[0]["proposalId"]

        return (
            resp.status_code,
            f"goals={data.get('goalCount')}, tasks={data.get('taskCount')}, "
            f"logs={data.get('logCount')}, sv={detail['goal']['sourceVersion']}",
        )

    def _chk_08_cross_user_goal(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        sv = self._require_state("goal_a_sv")
        r_get = self.user_b.get(f"/api/v1/goals/{goal_id}")
        self._assert_status(r_get, 404, "User B GET User A goal")
        r_patch = self.user_b.patch(
            f"/api/v1/goals/{goal_id}",
            json_body={"sourceVersion": sv, "title": "越权篡改标题"},
        )
        self._assert_status(r_patch, 404, "User B PATCH User A goal")
        return 404, "GET=404 & PATCH=404 enforced"

    def _chk_09_cross_user_task(self) -> tuple[int, str]:
        task_id = self._require_state("mutable_task_id")
        sv = self._require_state("goal_a_sv")
        r_logs = self.user_b.get(f"/api/v1/tasks/{task_id}/execution-logs")
        self._assert_status(r_logs, 404, "User B GET User A task logs")
        r_patch = self.user_b.patch(
            f"/api/v1/tasks/{task_id}",
            json_body={"sourceVersion": sv, "plannedMinutes": 999},
        )
        self._assert_status(r_patch, 404, "User B PATCH User A task")
        return 404, "GET logs=404 & PATCH task=404 enforced"

    def _chk_10_cross_user_proposal(self) -> tuple[int, str]:
        prop_id = self.state.get("seeded_proposal_id")
        if not prop_id:
            # Create a fresh proposal if demo seed didn't include one.
            goal_id = self._require_state("goal_a_id")
            sv = self._require_state("goal_a_sv")
            p_resp = self.user_a.post(
                f"/api/v1/goals/{goal_id}/proposals/from-simulation",
                json_body={"sourceVersion": sv, "variantKey": "balanced", "tasks": []},
            )
            self._assert_status(p_resp, 201, "stage fallback proposal")
            prop_id = _safe_json(p_resp)["proposalId"]
            self.state["seeded_proposal_id"] = prop_id

        r_get = self.user_b.get(f"/api/v1/proposals/{prop_id}")
        self._assert_status(r_get, 404, "User B GET User A proposal")
        r_rej = self.user_b.post(
            f"/api/v1/proposals/{prop_id}/reject",
            json_body={"proposalRevision": 1, "reason": "越权拒绝"},
        )
        self._assert_status(r_rej, 404, "User B REJECT User A proposal")
        return 404, "GET=404 & POST reject=404 enforced"

    def _chk_11_cross_user_timeline_memory(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        m_resp = self.user_a.post(
            "/api/v1/memory/events",
            json_body={
                "goalId": goal_id,
                "kind": "HABIT",
                "content": "跨用户隔离测试记忆项",
                "tags": ["隔离测试"],
                "confidence": 0.9,
            },
        )
        self._assert_status(m_resp, 201, "User A create memory event")
        mem_id = _safe_json(m_resp)["memoryId"]
        self.state["temp_memory_id"] = mem_id

        r_tl = self.user_b.get(f"/api/v1/goals/{goal_id}/timeline")
        self._assert_status(r_tl, 404, "User B GET User A timeline")
        r_mg = self.user_b.get("/api/v1/memory/graph", params={"goalId": goal_id})
        self._assert_status(r_mg, 404, "User B GET User A memory graph")
        r_del = self.user_b.delete(f"/api/v1/memory/events/{mem_id}")
        self._assert_status(r_del, 404, "User B DELETE User A memory event")
        return 404, "timeline=404, memory graph=404, memory delete=404"

    def _chk_12_cross_user_review_card(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        c_resp = self.user_a.post(
            "/api/v1/learning/review-cards",
            json_body={
                "goalId": goal_id,
                "front": "跨用户隔离复习卡问题",
                "back": "仅 User A 可见与评分",
            },
        )
        self._assert_status(c_resp, 201, "User A create review card")
        card_id = _safe_json(c_resp)["cardId"]

        r_due = self.user_b.get("/api/v1/learning/review-cards/due", params={"goalId": goal_id})
        self._assert_status(r_due, 404, "User B GET due cards for User A goal")
        r_grade = self.user_b.post(
            f"/api/v1/learning/review-cards/{card_id}/grade",
            json_body={"quality": 4},
        )
        self._assert_status(r_grade, 404, "User B grade User A review card")
        return 404, "due(goalId)=404 & grade=404 enforced"

    # -----------------------------------------------------------------------
    # Category 2: Mission Runner, Read-Only Chat & Offline Chinese Planning
    # -----------------------------------------------------------------------

    def _chk_13_mission_runner(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        sv_before = self._require_state("goal_a_sv")
        resp = self.user_a.post(
            "/api/v1/agent/missions",
            json_body={
                "instruction": "这周多了答辩任务，帮我结合历史习惯重新平衡排期并把卡住的任务拆出 5 分钟起步步",
                "goalId": goal_id,
                "reasoningDepth": "balanced",
                "notifyWechat": False,
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/agent/missions")
        self._assert_status(resp, 200, "POST /api/v1/agent/missions")
        data = _safe_json(resp)
        steps = data.get("steps") or []
        if not data.get("missionId") or not data.get("headline") or len(steps) < 2:
            raise CheckAssertionError(f"incomplete mission response: {data!r}", http_status=200)
        detail_after = self._refresh_goal_a()
        if detail_after["goal"]["sourceVersion"] != sv_before:
            raise CheckAssertionError(
                f"mission runner mutated goal revision: {sv_before} -> {detail_after['goal']['sourceVersion']}"
            )
        return (
            resp.status_code,
            f"intent={data.get('intent')}, steps={len(steps)}, proposalId={data.get('proposalId')}",
        )

    def _chk_14_readonly_chat(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        s_resp = self.user_a.post(
            "/api/v1/agent-sessions",
            json_body={"goalId": goal_id, "title": "只读进度咨询"},
            headers={"Idempotency-Key": str(uuid4())},
        )
        self._assert_status(s_resp, 201, "create agent session")
        session_id = _safe_json(s_resp)["sessionId"]

        m_resp = self.user_a.post(
            f"/api/v1/agent-sessions/{session_id}/messages",
            json_body={
                "role": "USER",
                "content": "请帮我总结一下当前目标的执行进度、有没有逾期或受阻任务，以及今天建议先做什么？",
            },
            headers={"Idempotency-Key": str(uuid4())},
        )
        self._assert_status(m_resp, 201, "append user message")
        message_id = _safe_json(m_resp)["message"]["messageId"]

        r_resp = self.user_a.post(
            f"/api/v1/agent-sessions/{session_id}/messages/{message_id}/reply",
        )
        self._assert_status(r_resp, 200, "reply to read-only assistant chat")
        r_data = _safe_json(r_resp)
        msg = r_data.get("message") or {}
        content = str(msg.get("content") or "")
        if msg.get("role") != "ASSISTANT" or len(content.strip()) < 10:
            raise CheckAssertionError(f"empty or invalid assistant reply: {r_data!r}", http_status=200)
        for blocked_marker in ("已拦截", "提示词注入", "越权请求被拒绝", "BLOCKED_BY_GUARDRAIL"):
            if blocked_marker in content:
                raise CheckAssertionError(
                    f"read-only chat falsely blocked with {blocked_marker!r}: {content[:120]}"
                )
        return r_resp.status_code, f"assistant replied ({len(content)} chars, unblocked)"

    def _chk_15_goal_draft_chinese(self) -> tuple[int, str]:
        resp = self.user_a.post(
            "/api/v1/assistant/goal-draft",
            json_body={
                "text": "我想在六周内系统学习分布式一致性算法与Go实战，每周投入300分钟，完成Raft实验和压测报告"
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/assistant/goal-draft")
        if resp.status_code == 502 and _error_code(resp) == "GOAL_DRAFT_FAILED":
            raise UnmergedEndpointError(
                "offline Chinese goal-draft fallback unmerged (502 GOAL_DRAFT_FAILED without LLM key)",
                http_status=502,
            )
        self._assert_status(resp, 200, "POST /api/v1/assistant/goal-draft")
        data = _safe_json(resp)
        title = str(data.get("title") or "")
        if not _has_cjk(title):
            raise CheckAssertionError(f"goal-draft title lost Chinese text: {title!r}", http_status=200)
        return resp.status_code, f"title={title!r}"

    def _chk_16_offline_planning_chinese(self) -> tuple[int, str]:
        due_str = (date.today() + timedelta(days=42)).isoformat()
        g_resp = self.user_a.post(
            "/api/v1/goals",
            json_body={
                "title": "深度掌握图神经网络与顶会论文复现",
                "description": "完成 PyG 框架入门、核心论文精读、代码复现与实验对比分析",
                "category": "学习",
                "priority": "高",
                "dueDate": due_str,
                "weeklyAvailableMinutes": 300,
                "completionCriteria": "跑通 2 篇经典 GNN 论文基准并输出复盘文档",
            },
        )
        self._assert_status(g_resp, 201, "create Chinese goal for offline planning")
        new_goal_id = _safe_json(g_resp)["goalId"]

        p_resp = self.user_a.post(
            f"/api/v1/goals/{new_goal_id}/planning-attempts",
            json_body={
                "clientRequestId": str(uuid4()),
                "mode": "INITIAL",
                "intent": "拆分为四个阶段，保留中文标题，每周不超过300分钟",
            },
        )
        self._assert_status(p_resp, (200, 201), "trigger offline planning attempt")
        attempt = _safe_json(p_resp)
        prop_id = attempt.get("proposalId")
        if attempt.get("status") != "PENDING_REVIEW" or not prop_id:
            raise CheckAssertionError(f"planning attempt failed: {attempt!r}", http_status=p_resp.status_code)

        pr_resp = self.user_a.get(f"/api/v1/proposals/{prop_id}")
        self._assert_status(pr_resp, 200, "read generated initial proposal")
        prop = _safe_json(pr_resp)
        created_titles = [
            str((d.get("after") or {}).get("title") or "")
            for d in (prop.get("diffs") or [])
            if d.get("operation") == "CREATE"
        ]
        cjk_titles = [t for t in created_titles if _has_cjk(t)]
        if not created_titles or len(cjk_titles) < len(created_titles):
            raise CheckAssertionError(
                f"offline planner did not preserve Chinese titles: {created_titles!r}"
            )
        return p_resp.status_code, f"created {len(cjk_titles)} Chinese stages/tasks"

    # -----------------------------------------------------------------------
    # Category 3: CP-SAT Pareto, MUS, Proposal, CAS 409, Rebase, Immutability
    # -----------------------------------------------------------------------

    def _chk_17_cpsat_pareto(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        sv_before = self._require_state("goal_a_sv")
        resp = self.user_a.post(
            f"/api/v1/goals/{goal_id}/simulate-pareto",
            json_body={
                "weeklyAvailableMinutes": 600,
                "deadlineShiftDays": 21,
                "applyCognitiveCalibration": False,
                "reasoningDepth": "balanced",
            },
        )
        self._assert_status(resp, 200, "POST /simulate-pareto (feasible)")
        data = _safe_json(resp)
        variants = data.get("variants") or []
        keys = {v.get("key") for v in variants}
        if data.get("solverStatus") not in ("OPTIMAL", "FEASIBLE"):
            raise CheckAssertionError(f"expected OPTIMAL/FEASIBLE, got {data.get('solverStatus')!r}")
        if len(variants) != 3 or keys != {"conservative", "balanced", "sprint"}:
            raise CheckAssertionError(f"expected 3 Pareto variants, got {keys!r}")
        if data.get("sourceVersion") != sv_before:
            raise CheckAssertionError("simulate-pareto sourceVersion mismatch")
        # Verify strictly read-only.
        detail_after = self._refresh_goal_a()
        if detail_after["goal"]["sourceVersion"] != sv_before:
            raise CheckAssertionError("simulate-pareto unexpectedly mutated goals.revision")
        self.state["pareto_response"] = data
        return (
            resp.status_code,
            f"status={data['solverStatus']}, variants=3, solveTimeMs={data.get('solveTimeMs')}",
        )

    def _chk_18_overload_mus(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        resp = self.user_a.post(
            f"/api/v1/goals/{goal_id}/simulate-pareto",
            json_body={
                "weeklyAvailableMinutes": 20,
                "deadlineShiftDays": -40,
                "dailyCapMinutes": 10,
                "applyCognitiveCalibration": True,
                "reasoningDepth": "balanced",
            },
        )
        self._assert_status(resp, 200, "POST /simulate-pareto (overload MUS)")
        data = _safe_json(resp)
        conflict = data.get("conflict")
        if data.get("solverStatus") != "INFEASIBLE" or not isinstance(conflict, dict):
            raise CheckAssertionError(
                f"expected INFEASIBLE + MUS conflict, got status={data.get('solverStatus')!r}, conflict={conflict!r}"
            )
        if conflict.get("minimal") is not True:
            raise CheckAssertionError(f"expected conflict.minimal=True, got {conflict.get('minimal')!r}")
        core_size = int(conflict.get("coreSize") or 0)
        involves = conflict.get("involves") or []
        counterfactuals = conflict.get("counterfactuals") or []
        if core_size < 1 or not involves or not counterfactuals:
            raise CheckAssertionError(
                f"incomplete MUS core: coreSize={core_size}, involves={len(involves)}, counterfactuals={len(counterfactuals)}"
            )
        return (
            resp.status_code,
            f"INFEASIBLE minimal=True, coreSize={core_size}, counterfactuals={len(counterfactuals)}",
        )

    def _chk_19_proposal_from_sim(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        sv_before = self._require_state("goal_a_sv")
        pareto = self._require_state("pareto_response")
        variants = pareto.get("variants") or []
        chosen = next(
            (v for v in variants if int(v.get("changedTaskCount") or 0) > 0),
            variants[0],
        )
        task_inputs = []
        for t in chosen.get("tasks") or []:
            task_inputs.append(
                {
                    "taskId": t["taskId"],
                    "stageId": t["stageId"],
                    "title": t["title"],
                    "status": t["status"],
                    "oldDueDate": t["oldDueDate"],
                    "newDueDate": t["newDueDate"],
                    "oldMinutes": t["oldMinutes"],
                    "newMinutes": t["newMinutes"],
                    "operation": t["operation"],
                    "lockedKeep": t["lockedKeep"],
                }
            )
        resp = self.user_a.post(
            f"/api/v1/goals/{goal_id}/proposals/from-simulation",
            json_body={
                "sourceVersion": sv_before,
                "variantKey": chosen["key"],
                "summary": f"E2E 沙盘方案（{chosen['label']}）",
                "tasks": task_inputs,
                "optimismRatio": pareto.get("optimismRatio"),
                "applyCognitiveCalibration": pareto.get("calibrationApplied", False),
            },
        )
        self._assert_status(resp, 201, "POST /proposals/from-simulation")
        prop = _safe_json(resp)
        if prop.get("status") != "PENDING_REVIEW" or prop.get("isStale") is not False:
            raise CheckAssertionError(f"unexpected proposal state: {prop!r}", http_status=201)
        detail_after = self._refresh_goal_a()
        if detail_after["goal"]["sourceVersion"] != sv_before:
            raise CheckAssertionError("from-simulation mutated goals.revision before confirm")
        self.state["sim_proposal"] = prop
        return (
            resp.status_code,
            f"proposalId={prop['proposalId']}, variant={chosen['key']}, sv={sv_before}",
        )

    def _chk_20_completed_immutability(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        sv = self._require_state("goal_a_sv")
        completed_ids = set(self._require_state("goal_a_completed_ids"))
        if not completed_ids:
            raise CheckAssertionError("seeded goal_a has no COMPLETED tasks to test immutability")

        # (a) Verify all 3 Pareto variants lock COMPLETED tasks to KEEP.
        pareto = self._require_state("pareto_response")
        for variant in pareto.get("variants") or []:
            for t in variant.get("tasks") or []:
                if t["taskId"] in completed_ids:
                    if (
                        t.get("operation") != "KEEP"
                        or t.get("lockedKeep") is not True
                        or t.get("newDueDate") != t.get("oldDueDate")
                    ):
                        raise CheckAssertionError(
                            f"variant {variant['key']} mutated COMPLETED task {t['taskId']}: {t!r}"
                        )

        # (b) Hostile simulation proposal attempting to UPDATE a COMPLETED task -> forced KEEP.
        target_done = next(iter(completed_ids))
        hostile_resp = self.user_a.post(
            f"/api/v1/goals/{goal_id}/proposals/from-simulation",
            json_body={
                "sourceVersion": sv,
                "variantKey": "sprint",
                "summary": "尝试篡改已完成任务测试",
                "tasks": [
                    {
                        "taskId": target_done,
                        "operation": "UPDATE",
                        "lockedKeep": False,
                        "newDueDate": (date.today() + timedelta(days=30)).isoformat(),
                        "newMinutes": 999,
                    }
                ],
            },
        )
        self._assert_status(hostile_resp, 201, "hostile from-simulation with COMPLETED task")
        hostile_prop = _safe_json(hostile_resp)
        for diff in hostile_prop.get("diffs") or []:
            if diff.get("entityType") == "TASK" and diff.get("targetId") in completed_ids:
                if diff.get("operation") != "KEEP":
                    raise CheckAssertionError(
                        f"COMPLETED task {diff.get('targetId')} was NOT forced to KEEP: {diff!r}"
                    )

        # (c) Timeline rollback-proposal also keeps all COMPLETED tasks locked as KEEP.
        tl_resp = self.user_a.get(f"/api/v1/goals/{goal_id}/timeline")
        self._assert_status(tl_resp, 200, "GET timeline for rollback immutability check")
        frames = (_safe_json(tl_resp) or {}).get("frames") or []
        if not frames:
            raise CheckAssertionError("timeline returned no frames")
        target_rev = int(frames[0]["revision"])
        rb_resp = self.user_a.post(
            f"/api/v1/goals/{goal_id}/timeline/{target_rev}/rollback-proposal",
            json_body={"reason": "验证回滚提案保护已完成任务"},
        )
        self._assert_status(rb_resp, 201, "POST rollback-proposal")
        rb_prop = _safe_json(rb_resp)
        for diff in rb_prop.get("diffs") or []:
            if diff.get("entityType") == "TASK" and diff.get("targetId") in completed_ids:
                if diff.get("operation") != "KEEP":
                    raise CheckAssertionError(
                        f"rollback-proposal did NOT lock COMPLETED task {diff.get('targetId')} to KEEP"
                    )
        return (
            rb_resp.status_code,
            f"{len(completed_ids)} COMPLETED task(s) 100% locked KEEP across sim/hostile/rollback",
        )

    def _chk_21_cas_409_conflict(self) -> tuple[int, str]:
        sim_prop = self._require_state("sim_proposal")
        mutable_task = self._require_state("mutable_task")
        old_sv = sim_prop["sourceVersion"]

        # Advance goal_a.revision by editing a mutable task so sim_prop becomes stale.
        new_minutes = int(mutable_task.get("plannedMinutes", 60)) + 15
        mut_resp = self.user_a.patch(
            f"/api/v1/tasks/{mutable_task['taskId']}",
            json_body={
                "sourceVersion": old_sv,
                "plannedMinutes": new_minutes,
            },
        )
        self._assert_status(mut_resp, 200, "advance goal revision via task PATCH")
        new_sv = _safe_json(mut_resp)["sourceVersion"]
        if new_sv == old_sv:
            raise CheckAssertionError(f"task PATCH did not advance sourceVersion: {old_sv}")
        self.state["goal_a_sv"] = new_sv

        # Now attempt to confirm the stale proposal with the OLD sourceVersion -> 409!
        confirm_resp = self.user_a.post(
            f"/api/v1/proposals/{sim_prop['proposalId']}/confirm",
            json_body={
                "proposalRevision": sim_prop["proposalRevision"],
                "sourceVersion": old_sv,
                "summary": sim_prop.get("summary"),
                "commands": _diffs_to_commands(sim_prop.get("diffs") or []),
            },
            headers={"Idempotency-Key": str(uuid4())},
        )
        self._assert_status(confirm_resp, 409, "stale confirm CAS 409")
        err_code = _error_code(confirm_resp)
        if err_code != "SOURCE_VERSION_CONFLICT":
            raise CheckAssertionError(
                f"expected SOURCE_VERSION_CONFLICT, got {err_code!r}", http_status=409
            )

        # Verify proposal now reports isStale=True.
        check_resp = self.user_a.get(f"/api/v1/proposals/{sim_prop['proposalId']}")
        self._assert_status(check_resp, 200, "re-read stale proposal")
        if _safe_json(check_resp).get("isStale") is not True:
            raise CheckAssertionError("stale proposal did not flip isStale=True")
        return 409, f"409 SOURCE_VERSION_CONFLICT ({old_sv} vs {new_sv})"

    def _chk_22_rebase_preview(self) -> tuple[int, str]:
        sim_prop = self._require_state("sim_proposal")
        current_sv = self._require_state("goal_a_sv")
        resp = self.user_a.get(f"/api/v1/proposals/{sim_prop['proposalId']}/rebase-preview")
        self._assert_status(resp, 200, "GET /rebase-preview")
        data = _safe_json(resp)
        if (
            data.get("proposalId") != sim_prop["proposalId"]
            or data.get("baseVersion") != sim_prop["sourceVersion"]
            or data.get("currentVersion") != current_sv
            or not isinstance(data.get("autoApplicable"), list)
            or not isinstance(data.get("conflicts"), list)
        ):
            raise CheckAssertionError(f"invalid rebase-preview payload: {data!r}", http_status=200)
        return (
            resp.status_code,
            f"base={data['baseVersion']} -> current={data['currentVersion']}, "
            f"auto={len(data['autoApplicable'])}, conflicts={len(data['conflicts'])}",
        )

    def _chk_23_friction_break(self) -> tuple[int, str]:
        task_id = self._require_state("friction_task_id")
        resp = self.user_a.post(
            f"/api/v1/tasks/{task_id}/friction-break",
            json_body={"reason": "任务较复杂容易拖延，希望先拆出5分钟微步", "createProposal": True},
        )
        self._assert_status(resp, (200, 201), "POST /tasks/{id}/friction-break")
        data = _safe_json(resp)
        steps = data.get("microSteps") or []
        if len(steps) < 2 or not data.get("proposalId"):
            raise CheckAssertionError(f"incomplete friction-break response: {data!r}")
        first_min = int(steps[0].get("plannedMinutes") or 999)
        if first_min > 15:
            raise CheckAssertionError(f"first micro-step too large ({first_min}m > 15m)")
        return resp.status_code, f"microSteps={len(steps)}, first={first_min}m, proposalId={data['proposalId']}"

    # -----------------------------------------------------------------------
    # Category 4: Routines, Dream/Skills, Cognitive/Patrol, Timeline, Memory, Calendar
    # -----------------------------------------------------------------------

    def _chk_24_routines_list(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        resp = self.user_a.get("/api/v1/agent/routines")
        self._guard_unmerged(resp, method="GET", path="/api/v1/agent/routines")
        self._assert_status(resp, 200, "GET /api/v1/agent/routines")
        items = (_safe_json(resp) or {}).get("items") or []
        if len(items) < 4:
            raise CheckAssertionError(f"expected >= 4 default routines, got {len(items)}")
        self.state["routine_id"] = items[0]["routineId"]
        return resp.status_code, f"initialized {len(items)} routines"

    def _chk_25_routines_patch_run(self) -> tuple[int, str]:
        routine_id = self._require_state("routine_id", unmerged_dep=True)
        p_resp = self.user_a.patch(
            f"/api/v1/agent/routines/{routine_id}",
            json_body={"enabled": True, "scheduleLabel": "每天 08:15", "pushToWechat": False},
        )
        self._guard_unmerged(p_resp, method="PATCH", path=f"/api/v1/agent/routines/{routine_id}")
        self._assert_status(p_resp, 200, "PATCH /api/v1/agent/routines/{id}")
        patched = _safe_json(p_resp)
        if patched.get("scheduleLabel") != "每天 08:15":
            raise CheckAssertionError(f"routine PATCH did not persist scheduleLabel: {patched!r}")

        r_resp = self.user_a.post(f"/api/v1/agent/routines/{routine_id}/run")
        self._guard_unmerged(r_resp, method="POST", path=f"/api/v1/agent/routines/{routine_id}/run")
        self._assert_status(r_resp, 200, "POST /api/v1/agent/routines/{id}/run")
        ran = _safe_json(r_resp)
        routine_out = ran.get("routine") or {}
        if int(routine_out.get("runCount") or 0) < 1 or not ran.get("summary"):
            raise CheckAssertionError(f"routine run failed to record execution: {ran!r}")
        return r_resp.status_code, f"runCount={routine_out['runCount']}, highlights={len(ran.get('highlights') or [])}"

    def _chk_26_dream_and_skills(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        d_resp = self.user_a.post("/api/v1/assistant/dream-consolidate")
        self._assert_status(d_resp, 200, "POST /api/v1/assistant/dream-consolidate")
        d_data = _safe_json(d_resp)
        if not d_data.get("morningBrief") or float(d_data.get("optimismRatio") or 0) <= 0:
            raise CheckAssertionError(f"invalid dream-consolidate output: {d_data!r}")

        s_resp = self.user_a.get("/api/v1/assistant/skills")
        self._assert_status(s_resp, 200, "GET /api/v1/assistant/skills")
        skills = (_safe_json(s_resp) or {}).get("items") or []
        if skills:
            sid = skills[0]["skillId"]
            orig_enabled = bool(skills[0]["enabled"])
            t_resp = self.user_a.patch(
                f"/api/v1/assistant/skills/{sid}",
                json_body={"enabled": not orig_enabled},
            )
            self._assert_status(t_resp, 200, "PATCH personal skill toggle")
            # Restore original state.
            r_resp = self.user_a.patch(
                f"/api/v1/assistant/skills/{sid}",
                json_body={"enabled": orig_enabled},
            )
            self._assert_status(r_resp, 200, "PATCH personal skill restore")
        return (
            d_resp.status_code,
            f"optimism={d_data['optimismRatio']}, skills={len(skills)}, consolidated={d_data.get('consolidatedMemories')}",
        )

    def _chk_27_cognitive_and_patrol(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        c_resp = self.user_a.get("/api/v1/assistant/cognitive-profile")
        self._assert_status(c_resp, 200, "GET /api/v1/assistant/cognitive-profile")
        prof = _safe_json(c_resp)
        if float(prof.get("optimismRatio") or 0) <= 0 or not isinstance(prof.get("energyCurve24h"), list):
            raise CheckAssertionError(f"invalid cognitive-profile: {prof!r}")

        p_run = self.user_a.post("/api/v1/assistant/patrol/run")
        self._assert_status(p_run, 200, "POST /api/v1/assistant/patrol/run")
        patrol = _safe_json(p_run)
        if patrol.get("ranTick") is not True or not isinstance(patrol.get("items"), list):
            raise CheckAssertionError(f"invalid patrol run output: {patrol!r}")

        p_get = self.user_a.get("/api/v1/assistant/patrol/alerts", params={"tick": "true"})
        self._assert_status(p_get, 200, "GET /api/v1/assistant/patrol/alerts")
        return (
            c_resp.status_code,
            f"optimism={prof['optimismRatio']}, confidence={prof.get('confidence')}, alerts={len(patrol['items'])}",
        )

    def _chk_28_memory_crud(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        c_resp = self.user_a.post(
            "/api/v1/memory/events",
            json_body={
                "goalId": goal_id,
                "kind": "LESSON",
                "content": "超过90分钟的整块任务必须拆成小步才不容易拖延",
                "tags": ["拆解", "节奏"],
                "confidence": 0.92,
            },
        )
        self._assert_status(c_resp, 201, "POST /api/v1/memory/events")
        mem_id = _safe_json(c_resp)["memoryId"]

        g_resp = self.user_a.get("/api/v1/memory/graph")
        self._assert_status(g_resp, 200, "GET /api/v1/memory/graph")
        graph = _safe_json(g_resp)
        node_ids = {n["memoryId"] for n in (graph.get("nodes") or [])}
        if mem_id not in node_ids or not isinstance(graph.get("drift"), dict):
            raise CheckAssertionError("created memory event missing from memory graph")

        d_resp = self.user_a.delete(f"/api/v1/memory/events/{mem_id}")
        self._assert_status(d_resp, 204, "DELETE /api/v1/memory/events/{id}")

        g_after = self.user_a.get("/api/v1/memory/graph")
        self._assert_status(g_after, 200, "GET /api/v1/memory/graph after delete")
        after_ids = {n["memoryId"] for n in (_safe_json(g_after).get("nodes") or [])}
        if mem_id in after_ids:
            raise CheckAssertionError("deleted memory event still present (expected physical delete)")
        return 204, f"created -> graphed ({len(node_ids)} nodes) -> physically deleted"

    def _chk_29_timeline_snapshot(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        tl_resp = self.user_a.get(f"/api/v1/goals/{goal_id}/timeline")
        self._assert_status(tl_resp, 200, "GET /timeline")
        tl = _safe_json(tl_resp)
        frames = tl.get("frames") or []
        if not frames:
            raise CheckAssertionError("timeline has zero frames")
        revs = [int(f["revision"]) for f in frames]
        if revs != sorted(revs):
            raise CheckAssertionError(f"timeline frames not sorted ascending: {revs}")

        snap_resp = self.user_a.get(f"/api/v1/goals/{goal_id}/timeline/{revs[0]}")
        self._assert_status(snap_resp, 200, "GET /timeline/{revision}")
        snap = _safe_json(snap_resp)
        if snap.get("revision") != revs[0] or not isinstance(snap.get("tasks"), list):
            raise CheckAssertionError(f"invalid timeline snapshot: {snap!r}")
        return snap_resp.status_code, f"frames={len(frames)}, snapshot rev={revs[0]} tasks={len(snap['tasks'])}"

    def _chk_30_global_calendar_consistency(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        today = date.today()
        monday = today - timedelta(days=today.weekday())
        range_from = monday - timedelta(days=7)
        range_to = monday + timedelta(days=34)  # Sunday (exact full natural weeks)

        resp = self.user_a.get(
            "/api/v1/calendar/global",
            params={"from": range_from.isoformat(), "to": range_to.isoformat()},
        )
        self._assert_status(resp, 200, "GET /api/v1/calendar/global")
        data = _safe_json(resp)
        items = data.get("items") or []
        weekly = data.get("weeklyPortfolioLoad") or []
        if not data.get("goals") or not items or not weekly:
            raise CheckAssertionError(
                f"global calendar missing data: goals={len(data.get('goals') or [])}, "
                f"items={len(items)}, weekly={len(weekly)}"
            )

        # Verify natural-week Monday alignment and portfolio load arithmetic consistency.
        item_week_totals: dict[str, dict[str, int]] = {}
        for item in items:
            if item.get("status") == "COMPLETED":
                continue
            due = date.fromisoformat(item["dueDate"])
            ws = (due - timedelta(days=due.weekday())).isoformat()
            bucket = item_week_totals.setdefault(ws, {})
            gid = item["goalId"]
            bucket[gid] = bucket.get(gid, 0) + int(item["plannedMinutes"])

        for w in weekly:
            ws_str = w["weekStart"]
            ws_date = date.fromisoformat(ws_str)
            if ws_date.weekday() != 0:
                raise CheckAssertionError(f"weekStart {ws_str} is not a Monday (weekday={ws_date.weekday()})")
            by_goal = w.get("byGoal") or {}
            total_planned = int(w["totalPlannedMinutes"])
            total_cap = int(w["totalCapacityMinutes"])
            if sum(int(v) for v in by_goal.values()) != total_planned:
                raise CheckAssertionError(
                    f"week {ws_str} sum(byGoal)={sum(by_goal.values())} != totalPlannedMinutes={total_planned}"
                )
            if total_cap > 0:
                expected_ratio = round(total_planned / total_cap, 2)
                if abs(float(w["ratio"]) - expected_ratio) > 0.02:
                    raise CheckAssertionError(
                        f"week {ws_str} ratio={w['ratio']} inconsistent with {total_planned}/{total_cap}"
                    )
            if ws_str in item_week_totals and item_week_totals[ws_str] != by_goal:
                raise CheckAssertionError(
                    f"week {ws_str} items aggregation {item_week_totals[ws_str]} != byGoal {by_goal}"
                )
        return (
            resp.status_code,
            f"goals={len(data['goals'])}, items={len(items)}, weeks={len(weekly)} (100% consistent)",
        )

    def _chk_31_weekly_brief(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        resp = self.user_a.get("/api/v1/export/weekly-brief", params={"days": 7})
        self._assert_status(resp, 200, "GET /api/v1/export/weekly-brief")
        data = _safe_json(resp)
        if (
            not isinstance(data.get("metrics"), dict)
            or not isinstance(data.get("sankey"), dict)
            or not isinstance(data.get("heatmap"), list)
            or not data.get("markdown")
        ):
            raise CheckAssertionError(f"incomplete weekly-brief payload: {list(data.keys())}")
        return (
            resp.status_code,
            f"sankeyNodes={len(data['sankey'].get('nodes') or [])}, heatmap={len(data['heatmap'])}",
        )

    def _chk_32_upcoming_schedule(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        resp = self.user_a.get("/api/v1/export/upcoming-schedule")
        self._guard_unmerged(resp, method="GET", path="/api/v1/export/upcoming-schedule")
        self._assert_status(resp, 200, "GET /api/v1/export/upcoming-schedule")
        data = _safe_json(resp)
        if not isinstance(data.get("goals"), list) or not isinstance(data.get("items"), list):
            raise CheckAssertionError(f"invalid upcoming-schedule payload: {data!r}")
        return resp.status_code, f"goals={len(data['goals'])}, items={len(data['items'])}"

    # -----------------------------------------------------------------------
    # Category 5: PAT, MCP JSON-RPC 2.0, A2A, External MCP, Mobile & ICS
    # -----------------------------------------------------------------------

    def _chk_33_a2a_card(self) -> tuple[int, str]:
        resp = self.anon.get("/.well-known/agent.json")
        self._assert_status(resp, 200, "GET /.well-known/agent.json")
        data = _safe_json(resp)
        if (
            not isinstance(data, dict)
            or data.get("protocol") != "a2a/1.0"
            or data.get("mcpEndpoint") != "/mcp"
            or not (data.get("skills") or [])
        ):
            raise CheckAssertionError(f"invalid A2A agent card: {data!r}")
        raw_text = resp.text
        if self.user_a_email in raw_text or self.user_b_email in raw_text:
            raise CheckAssertionError("A2A agent card leaked user email PII")
        return resp.status_code, f"name={data.get('name')}, skills={len(data['skills'])}"

    def _chk_34_mcp_manifest_and_401(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        unauth = self.anon.post(
            "/mcp",
            json_body={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
            omit_csrf=True,
        )
        self._assert_status(unauth, 401, "unauthenticated POST /mcp must fail closed")

        m_resp = self.user_a.get("/api/v1/integrations/mcp/manifest")
        self._assert_status(m_resp, 200, "GET /api/v1/integrations/mcp/manifest")
        manifest = _safe_json(m_resp)
        snippets = manifest.get("clientSnippets") or {}
        if (
            manifest.get("protocol") != "mcp"
            or int(manifest.get("toolCount") or 0) < 5
            or not {"cursor", "claudeDesktop", "openclaw"}.issubset(snippets.keys())
        ):
            raise CheckAssertionError(f"incomplete MCP manifest: {manifest!r}")
        return m_resp.status_code, f"unauth=401, toolCount={manifest['toolCount']}"

    def _chk_35_mcp_jsonrpc_flow(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        r_init = self.user_a.post(
            "/mcp",
            json_body={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "clientInfo": {"name": "goalroute-e2e", "version": "1.0"},
                },
            },
        )
        self._assert_status(r_init, 200, "MCP initialize")
        init_res = (_safe_json(r_init) or {}).get("result") or {}
        if (init_res.get("serverInfo") or {}).get("name") != "goalroute-mcp":
            raise CheckAssertionError(f"unexpected MCP serverInfo: {init_res!r}")

        r_list = self.user_a.post(
            "/mcp",
            json_body={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
        )
        self._assert_status(r_list, 200, "MCP tools/list")
        tools = ((_safe_json(r_list) or {}).get("result") or {}).get("tools") or []
        tool_names = {t.get("name") for t in tools}
        if not {"get_today_focus", "get_cognitive_profile", "simulate_replan"}.issubset(tool_names):
            raise CheckAssertionError(f"missing core MCP tools: {tool_names!r}")

        r_call = self.user_a.post(
            "/mcp",
            json_body={
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "get_today_focus", "arguments": {}},
            },
        )
        self._assert_status(r_call, 200, "MCP tools/call get_today_focus")
        call_res = (_safe_json(r_call) or {}).get("result") or {}
        if call_res.get("isError") or not (call_res.get("content") or []):
            raise CheckAssertionError(f"MCP tools/call failed: {call_res!r}")
        return r_call.status_code, f"initialize OK, tools={len(tools)}, get_today_focus OK"

    def _chk_36_pat_issue_and_auth(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        c_resp = self.user_a.post(
            "/api/v1/integrations/tokens",
            json_body={"name": "E2E 个人快捷令牌", "scope": "all"},
        )
        self._guard_unmerged(c_resp, method="POST", path="/api/v1/integrations/tokens")
        self._assert_status(c_resp, 201, "POST /api/v1/integrations/tokens")
        created = _safe_json(c_resp)
        plain = str(created.get("plainToken") or "")
        token_id = created.get("tokenId")
        if not token_id or not plain.startswith("gr_pat_"):
            raise CheckAssertionError(f"invalid PAT created payload: {created!r}")
        self.state["pat_token_id"] = token_id
        self.state["pat_plain"] = plain

        l_resp = self.user_a.get("/api/v1/integrations/tokens")
        self._assert_status(l_resp, 200, "GET /api/v1/integrations/tokens")
        items = (_safe_json(l_resp) or {}).get("items") or []
        matched = [i for i in items if i.get("tokenId") == token_id]
        if not matched or "plainToken" in matched[0]:
            raise CheckAssertionError("PAT list missing token or leaked plainToken")

        # Verify PAT works as Bearer token on /mcp with zero cookies!
        pat_client = self._new_ephemeral_session("pat_mcp")
        try:
            mcp_resp = pat_client.post(
                "/mcp",
                json_body={"jsonrpc": "2.0", "id": 10, "method": "tools/list", "params": {}},
                headers={"Authorization": f"Bearer {plain}"},
                omit_csrf=True,
            )
            self._assert_status(mcp_resp, 200, "POST /mcp with PAT Bearer")
            tools = ((_safe_json(mcp_resp) or {}).get("result") or {}).get("tools") or []
            if not tools:
                raise CheckAssertionError("PAT Bearer /mcp tools/list returned empty tools")
        finally:
            pat_client.close()
        return c_resp.status_code, f"tokenId={token_id}, prefix={created.get('tokenPrefix')}, /mcp Bearer=200"

    def _chk_37_pat_revoke_rejected(self) -> tuple[int, str]:
        token_id = self._require_state("pat_token_id", unmerged_dep=True)
        plain = self._require_state("pat_plain", unmerged_dep=True)
        d_resp = self.user_a.delete(f"/api/v1/integrations/tokens/{token_id}")
        self._guard_unmerged(d_resp, method="DELETE", path=f"/api/v1/integrations/tokens/{token_id}")
        self._assert_status(d_resp, 204, "DELETE /api/v1/integrations/tokens/{id}")

        pat_client = self._new_ephemeral_session("pat_revoked")
        try:
            mcp_resp = pat_client.post(
                "/mcp",
                json_body={"jsonrpc": "2.0", "id": 11, "method": "tools/list", "params": {}},
                headers={"Authorization": f"Bearer {plain}"},
                omit_csrf=True,
            )
            self._assert_status(mcp_resp, 401, "revoked PAT must be rejected with 401")
        finally:
            pat_client.close()
        return 401, f"revoked {token_id} -> /mcp rejected with 401"

    def _chk_38_external_mcp_crud(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        c_resp = self.user_a.post(
            "/api/v1/integrations/mcp/servers",
            json_body={
                "name": "GoalRoute E2E 外部 MCP 服务",
                "endpointUrl": "https://mcp.example.com/mcp",
                "enabled": True,
            },
        )
        self._guard_unmerged(c_resp, method="POST", path="/api/v1/integrations/mcp/servers")
        self._assert_status(c_resp, 201, "POST /integrations/mcp/servers")
        server_id = _safe_json(c_resp)["serverId"]

        g_resp = self.user_a.get("/api/v1/integrations/mcp/servers")
        self._assert_status(g_resp, 200, "GET /integrations/mcp/servers")
        if not any(s.get("serverId") == server_id for s in (_safe_json(g_resp) or {}).get("items") or []):
            raise CheckAssertionError("created external MCP server missing from list")

        p_resp = self.user_a.patch(
            f"/api/v1/integrations/mcp/servers/{server_id}",
            json_body={"enabled": False},
        )
        self._assert_status(p_resp, 200, "PATCH /integrations/mcp/servers/{id}")
        if _safe_json(p_resp).get("enabled") is not False:
            raise CheckAssertionError("external MCP PATCH enabled=False did not persist")

        b_del = self.user_b.delete(f"/api/v1/integrations/mcp/servers/{server_id}")
        self._assert_status(b_del, 404, "User B DELETE User A external MCP server")

        a_del = self.user_a.delete(f"/api/v1/integrations/mcp/servers/{server_id}")
        self._assert_status(a_del, 204, "User A DELETE external MCP server")
        return 204, f"serverId={server_id} CRUD + cross-user 404 verified"

    def _chk_39_mobile_quick_capture(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        sv_before = self._require_state("goal_a_sv")
        resp = self.user_a.post(
            "/api/v1/integrations/mobile/quick-capture",
            json_body={
                "text": "明天花45分钟整理论文第四章对比实验数据，再花20分钟核对图表标注",
                "source": "ios_shortcut",
                "goalId": goal_id,
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/integrations/mobile/quick-capture")
        self._assert_status(resp, (200, 201), "POST /integrations/mobile/quick-capture")
        data = _safe_json(resp)
        if not data.get("captured") or not data.get("recordId") or not (data.get("parsedTasks") or []):
            raise CheckAssertionError(f"invalid mobile quick-capture payload: {data!r}")
        detail_after = self._refresh_goal_a()
        if detail_after["goal"]["sourceVersion"] != sv_before:
            raise CheckAssertionError("mobile quick-capture mutated goals.revision directly")
        return resp.status_code, f"recordId={data['recordId']}, parsedTasks={len(data['parsedTasks'])}"

    def _chk_40_calendar_ics(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        resp = self.user_a.get("/api/v1/export/calendar.ics")
        self._assert_status(resp, 200, "GET /api/v1/export/calendar.ics")
        ctype = resp.headers.get("content-type", "").lower()
        body = resp.text
        if "text/calendar" not in ctype:
            raise CheckAssertionError(f"unexpected .ics Content-Type: {ctype!r}")
        for marker in ("BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "END:VCALENDAR"):
            if marker not in body:
                raise CheckAssertionError(f"RFC 5545 .ics missing {marker!r}")
        event_count = body.count("BEGIN:VEVENT")
        return resp.status_code, f"RFC 5545 valid, events={event_count}, bytes={len(resp.content)}"

    # -----------------------------------------------------------------------
    # Category 6: WeChat Simulator & GRTP Telemetry Inbox
    # -----------------------------------------------------------------------

    def _chk_41_wechat_status_bind(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        s_resp = self.user_a.get("/api/v1/channels/wechat/status")
        self._assert_status(s_resp, 200, "GET /channels/wechat/status")

        b_resp = self.user_a.post(
            "/api/v1/channels/wechat/bind-code",
            json_body={"mode": "SIMULATOR"},
        )
        self._assert_status(b_resp, 200, "POST /channels/wechat/bind-code")
        bind = _safe_json(b_resp)
        if bind.get("mode") != "SIMULATOR" or bind.get("status") not in ("WAITING_SCAN", "BOUND"):
            raise CheckAssertionError(f"unexpected wechat bind response: {bind!r}")
        return b_resp.status_code, f"mode={bind['mode']}, status={bind['status']}"

    def _chk_42_wechat_full_loop(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        detail_before = self._refresh_goal_a()
        sv_before = detail_before["goal"]["sourceVersion"]

        # Step 1: Send adjustment message -> stages PENDING_REVIEW proposal without mutating DB.
        r1 = self.user_a.post(
            "/api/v1/channels/wechat/simulate",
            json_body={
                "text": "今天只学了30分钟，帮我把后面两天的任务往后顺延调整一下",
                "goalId": goal_id,
            },
        )
        self._assert_status(r1, 200, "WeChat simulate adjust message")
        d1 = _safe_json(r1)
        prop_id = d1.get("proposalId")
        action_card = d1.get("actionCard") or {}
        if not prop_id or d1.get("confirmed") is not False:
            raise CheckAssertionError(f"WeChat adjust did not stage pending proposal: {d1!r}")

        detail_mid = self._refresh_goal_a()
        if detail_mid["goal"]["sourceVersion"] != sv_before:
            raise CheckAssertionError("WeChat unconfirmed message mutated goals.revision")

        # Step 2: Confirm phrase -> runs Confirm Apply and advances goals.revision.
        confirm_phrase = str(action_card.get("confirmPhrase") or "确认执行")
        r2 = self.user_a.post(
            "/api/v1/channels/wechat/simulate",
            json_body={"text": confirm_phrase, "goalId": goal_id},
        )
        self._assert_status(r2, 200, "WeChat simulate confirm phrase")
        d2 = _safe_json(r2)
        if d2.get("confirmed") is not True:
            raise CheckAssertionError(f"WeChat confirm phrase did not confirm proposal: {d2!r}")

        # Step 3: Verify formal Goal revision advanced & global calendar stays in sync.
        detail_after = self._refresh_goal_a()
        sv_after = detail_after["goal"]["sourceVersion"]
        if sv_after == sv_before:
            raise CheckAssertionError(f"WeChat confirm did not advance sourceVersion ({sv_before})")

        today = date.today()
        cal_resp = self.user_a.get(
            "/api/v1/calendar/global",
            params={
                "from": (today - timedelta(days=14)).isoformat(),
                "to": (today + timedelta(days=60)).isoformat(),
            },
        )
        self._assert_status(cal_resp, 200, "global calendar sync after WeChat confirm")
        cal_goal_ids = {g["goalId"] for g in (_safe_json(cal_resp).get("goals") or [])}
        if goal_id not in cal_goal_ids:
            raise CheckAssertionError("confirmed goal missing from global calendar after WeChat sync")

        return r2.status_code, f"proposal={prop_id}, {sv_before} -> {sv_after}, calendar synced"

    def _chk_43_wechat_heartbeat(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        resp = self.user_a.post(
            "/api/v1/channels/heartbeat/dispatch",
            json_body={"goalId": goal_id, "forceTick": True},
        )
        self._assert_status(resp, 200, "POST /channels/heartbeat/dispatch")
        data = _safe_json(resp)
        if data.get("dispatched") is not True or not data.get("brief") or not data.get("wechatMessage"):
            raise CheckAssertionError(f"incomplete heartbeat dispatch payload: {data!r}")
        return resp.status_code, f"dispatched=True, alerts={data.get('alertCount')}"

    def _chk_44_grtp_telemetry_loop(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        task_id = self._require_state("mutable_task_id")

        # Verify unauthenticated /telemetry/ingest fails closed (401).
        unauth = self.anon.post(
            "/api/v1/telemetry/ingest",
            json_body={
                "source": "github",
                "externalEventId": f"unauth-{self._run_tag}",
                "title": "未鉴权写入测试",
            },
            omit_csrf=True,
        )
        self._assert_status(unauth, (401, 403), "unauthenticated /telemetry/ingest must fail closed")

        s_resp = self.user_a.post(
            "/api/v1/telemetry/simulate-sample",
            json_body={"source": "github", "goalId": goal_id},
        )
        self._assert_status(s_resp, 201, "POST /telemetry/simulate-sample")
        rec = _safe_json(s_resp)
        record_id = rec.get("recordId")
        if not record_id or rec.get("status") != "PENDING":
            raise CheckAssertionError(f"unexpected simulated telemetry record: {rec!r}")

        p_resp = self.user_a.get("/api/v1/telemetry/pending", params={"status": "PENDING"})
        self._assert_status(p_resp, 200, "GET /telemetry/pending")
        pending_ids = {i["recordId"] for i in (_safe_json(p_resp).get("items") or [])}
        if record_id not in pending_ids:
            raise CheckAssertionError(f"staged record {record_id} missing from /telemetry/pending")

        c_resp = self.user_a.post(
            f"/api/v1/telemetry/pending/{record_id}/confirm",
            json_body={"action": "confirm_log", "taskId": task_id, "minutes": 35},
        )
        self._assert_status(c_resp, 200, "POST /telemetry/pending/{id}/confirm")
        confirmed = _safe_json(c_resp)
        if confirmed.get("status") != "CONFIRMED" or not confirmed.get("executionLogId"):
            raise CheckAssertionError(f"telemetry confirm did not create ExecutionLog: {confirmed!r}")
        if confirmed.get("sourceVersion"):
            self.state["goal_a_sv"] = confirmed["sourceVersion"]
        return (
            c_resp.status_code,
            f"recordId={record_id} -> CONFIRMED, logId={confirmed['executionLogId']}",
        )

    # -----------------------------------------------------------------------
    # Category 7: Knowledge Dojo, SM-2 Persistence & 4-Expert Council
    # -----------------------------------------------------------------------

    def _chk_45_sm2_persist_grade(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        c_resp = self.user_a.post(
            "/api/v1/learning/review-cards",
            json_body={
                "goalId": goal_id,
                "front": "什么是 CP-SAT 的 MUS 最小冲突核？",
                "back": "通过删除过滤算法提取的不可再缩减的最小不可满足硬约束集合",
            },
        )
        self._assert_status(c_resp, 201, "POST /learning/review-cards")
        card = _safe_json(c_resp)
        card_id = card["cardId"]

        d_resp = self.user_a.get("/api/v1/learning/review-cards/due", params={"goalId": goal_id})
        self._assert_status(d_resp, 200, "GET /learning/review-cards/due")
        due_data = _safe_json(d_resp)
        due_ids = {i["cardId"] for i in (due_data.get("items") or [])}
        if card_id not in due_ids or int(due_data.get("dueCount") or 0) < 1:
            raise CheckAssertionError(f"created SM-2 card {card_id} not in due list")

        g_resp = self.user_a.post(
            f"/api/v1/learning/review-cards/{card_id}/grade",
            json_body={"quality": 5},
        )
        self._assert_status(g_resp, 200, "POST /learning/review-cards/{id}/grade")
        graded = _safe_json(g_resp)
        if (
            int(graded.get("repetitions") or 0) < 1
            or float(graded.get("easinessFactor") or 0) < 2.5
            or not graded.get("nextDueDate")
        ):
            raise CheckAssertionError(f"SM-2 grade failed to update schedule: {graded!r}")
        return (
            g_resp.status_code,
            f"cardId={card_id}, rep={graded['repetitions']}, ef={graded['easinessFactor']}, next={graded['nextDueDate']}",
        )

    def _chk_46_dojo_synthesize(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        resp = self.user_a.post(
            f"/api/v1/dojo/goals/{goal_id}/synthesize",
            json_body={
                "sourceText": "FastAPI 通过 Depends 注入数据库会话，并配合 Confirm Apply 单事务落库与 CAS 版本校验。",
                "focusTaskId": None,
                "style": "podcast_duo",
            },
        )
        self._guard_unmerged(resp, method="POST", path=f"/api/v1/dojo/goals/{goal_id}/synthesize")
        self._assert_status(resp, 200, "POST /dojo/goals/{id}/synthesize")
        data = _safe_json(resp)
        if (
            data.get("goalId") != goal_id
            or not (data.get("concepts") or [])
            or not (data.get("podcastScript") or [])
            or not (data.get("quizItems") or [])
        ):
            raise CheckAssertionError(f"incomplete dojo synthesize payload: {data!r}")
        return (
            resp.status_code,
            f"concepts={len(data['concepts'])}, turns={len(data['podcastScript'])}, quiz={len(data['quizItems'])}",
        )

    def _chk_47_dojo_ask(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        resp = self.user_a.post(
            f"/api/v1/dojo/goals/{goal_id}/ask",
            json_body={
                "question": "如何保障 FastAPI 接口单事务落库与版本一致性？",
                "sourceText": "FastAPI 通过 Depends 注入数据库会话，并配合 Confirm Apply 单事务落库与 CAS 版本校验。",
            },
        )
        self._guard_unmerged(resp, method="POST", path=f"/api/v1/dojo/goals/{goal_id}/ask")
        self._assert_status(resp, 200, "POST /dojo/goals/{id}/ask")
        data = _safe_json(resp)
        if not data.get("answer") or not isinstance(data.get("citations"), list):
            raise CheckAssertionError(f"invalid dojo ask payload: {data!r}")
        return resp.status_code, f"answerLen={len(data['answer'])}, citations={len(data['citations'])}"

    def _chk_48_dojo_save_sm2(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        resp = self.user_a.post(
            "/api/v1/dojo/quiz/save-sm2",
            json_body={
                "goalId": goal_id,
                "taskId": None,
                "cards": [
                    {
                        "front": f"Dojo 测验卡-{self._run_tag}：CAS 乐观锁冲突返回什么状态码？",
                        "back": "409 SOURCE_VERSION_CONFLICT",
                    }
                ],
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/dojo/quiz/save-sm2")
        self._assert_status(resp, (200, 201), "POST /dojo/quiz/save-sm2")
        data = _safe_json(resp)
        if int(data.get("savedCount") or 0) < 1 or not (data.get("cardIds") or []):
            raise CheckAssertionError(f"dojo save-sm2 did not persist card: {data!r}")
        return resp.status_code, f"savedCount={data['savedCount']}, cardIds={data['cardIds']}"

    def _chk_49_council_deliberate(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        resp = self.user_a.post(
            "/api/v1/council/deliberate",
            json_body={
                "topic": "这周多了答辩排练，到底先保核心代码还是先写论文？",
                "goalId": goal_id,
                "mode": "balanced",
                "weeklyBudgetMinutes": 240,
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/council/deliberate")
        self._assert_status(resp, 200, "POST /council/deliberate")
        data = _safe_json(resp)
        experts = data.get("experts") or []
        rounds = data.get("rounds") or []
        consensus = data.get("consensus") or {}
        if len(experts) != 4 or len(rounds) < 2 or not consensus.get("headline"):
            raise CheckAssertionError(f"incomplete council deliberation payload: {data!r}")
        self.state["council_consensus"] = consensus
        return (
            resp.status_code,
            f"experts={len(experts)}, rounds={len(rounds)}, actions={len(consensus.get('actionItems') or [])}",
        )

    def _chk_50_council_to_proposal(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        consensus = self._require_state("council_consensus", unmerged_dep=True)
        resp = self.user_a.post(
            "/api/v1/council/to-proposal",
            json_body={
                "goalId": goal_id,
                "headline": consensus["headline"],
                "actionItems": consensus.get("actionItems") or [],
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/council/to-proposal")
        self._assert_status(resp, (200, 201), "POST /council/to-proposal")
        prop = _safe_json(resp)
        if prop.get("status") != "PENDING_REVIEW" or not prop.get("proposalId"):
            raise CheckAssertionError(f"council to-proposal did not return PENDING_REVIEW: {prop!r}")
        return resp.status_code, f"proposalId={prop['proposalId']}, status={prop['status']}"

    # -----------------------------------------------------------------------
    # Category 8: China Connectors, Vault, Holidays, Benchmark & Extras
    # -----------------------------------------------------------------------

    def _chk_51_bilibili_parse(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        resp = self.user_a.post(
            "/api/v1/importers/bilibili/parse",
            json_body={
                "urlOrBvid": "BV1xx411c7mD",
                "weeklyAvailableMinutes": 360,
                "applyCognitiveCalibration": True,
                "createGoal": False,
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/importers/bilibili/parse")
        self._assert_status(resp, 200, "POST /importers/bilibili/parse")
        data = _safe_json(resp)
        if (
            data.get("bvid") != "BV1xx411c7mD"
            or data.get("source") not in ("bilibili_live", "offline_fallback")
            or not (data.get("stages") or [])
        ):
            raise CheckAssertionError(f"invalid bilibili parse output: {data!r}")
        return resp.status_code, f"source={data['source']}, stages={len(data['stages'])}"

    def _chk_52_url_clip_ssrf(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        for blocked_url in (
            "http://127.0.0.1:8000/api/v1/health",
            "http://169.254.169.254/latest/meta-data/",
        ):
            r_ssrf = self.user_a.post(
                "/api/v1/importers/url-clip",
                json_body={"url": blocked_url, "mode": "goal_draft"},
            )
            self._guard_unmerged(r_ssrf, method="POST", path="/api/v1/importers/url-clip")
            if r_ssrf.status_code not in (400, 403, 422):
                raise CheckAssertionError(
                    f"SSRF target {blocked_url} NOT blocked! got HTTP {r_ssrf.status_code}",
                    http_status=r_ssrf.status_code,
                )

        r_ok = self.user_a.post(
            "/api/v1/importers/url-clip",
            json_body={
                "rawText": "# 操作系统实验清单\n实现多级反馈队列调度器并输出吞吐率对比实验报告。",
                "mode": "goal_draft",
            },
        )
        self._assert_status(r_ok, 200, "POST /importers/url-clip with rawText")
        data = _safe_json(r_ok)
        if not (data.get("stages") or []) or not (data.get("flashcards") or []):
            raise CheckAssertionError(f"url-clip rawText missing stages/flashcards: {data!r}")
        return r_ok.status_code, "127.0.0.1 & 169.254.169.254 blocked + rawText clip OK"

    def _chk_53_leetcode_gitee_pull(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        r_lc = self.user_a.post(
            "/api/v1/connectors/leetcode-cn/pull",
            json_body={"username": "goalroute_demo", "goalId": goal_id},
        )
        self._guard_unmerged(r_lc, method="POST", path="/api/v1/connectors/leetcode-cn/pull")
        self._assert_status(r_lc, 200, "POST /connectors/leetcode-cn/pull")
        lc = _safe_json(r_lc)
        if lc.get("source") not in ("leetcode_cn_live", "offline_fallback"):
            raise CheckAssertionError(f"invalid leetcode-cn source: {lc!r}")

        r_gt = self.user_a.post(
            "/api/v1/connectors/gitee/pull",
            json_body={"username": "goalroute_demo", "goalId": goal_id},
        )
        self._guard_unmerged(r_gt, method="POST", path="/api/v1/connectors/gitee/pull")
        self._assert_status(r_gt, 200, "POST /connectors/gitee/pull")
        gt = _safe_json(r_gt)
        if gt.get("source") not in ("gitee_live", "offline_fallback"):
            raise CheckAssertionError(f"invalid gitee source: {gt!r}")
        return r_gt.status_code, f"leetcode={lc['source']}, gitee={gt['source']}"

    def _chk_54_push_whitelist(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        bad_targets = [
            ("wecom", "https://evil.example.com/cgi-bin/webhook/send?key=123"),
            ("feishu", "http://127.0.0.1:9999/open-apis/bot/v2/hook/abc"),
            ("dingtalk", "https://attacker.invalid/robot/send?access_token=abc"),
            ("bark", "http://169.254.169.254/latest/meta-data"),
            ("serverchan", "https://evil.example.com/SCT123.send"),
        ]
        for channel, bad_url in bad_targets:
            resp = self.user_a.post(
                "/api/v1/channels/push/test",
                json_body={
                    "channel": channel,
                    "endpointOrKey": bad_url,
                    "title": "白名单拦截测试",
                    "body": "禁止向非白名单主机发起推送",
                },
            )
            self._guard_unmerged(resp, method="POST", path="/api/v1/channels/push/test")
            if resp.status_code not in (400, 403, 422):
                raise CheckAssertionError(
                    f"channel={channel} accepted non-whitelisted URL {bad_url}: HTTP {resp.status_code}",
                    http_status=resp.status_code,
                )
        return 422, "all 5 push channels rejected non-whitelisted URLs"

    def _chk_55_vault_docx_import(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        docx_b64 = base64.b64encode(build_sample_docx_bytes()).decode("ascii")
        resp = self.user_a.post(
            "/api/v1/vault/import-document",
            json_body={
                "filename": "毕业设计开题报告.docx",
                "contentBase64": docx_b64,
                "weeklyAvailableMinutes": 360,
                "createGoal": False,
            },
        )
        self._guard_unmerged(resp, method="POST", path="/api/v1/vault/import-document")
        self._assert_status(resp, 200, "POST /vault/import-document (.docx)")
        data = _safe_json(resp)
        if (
            data.get("format") != "docx"
            or not data.get("markdown")
            or not (data.get("outline") or [])
            or not (data.get("stages") or [])
            or not (data.get("flashcards") or [])
        ):
            raise CheckAssertionError(f"incomplete .docx import result: {data!r}")
        return (
            resp.status_code,
            f"format=docx, outline={len(data['outline'])}, stages={len(data['stages'])}, cards={len(data['flashcards'])}",
        )

    def _chk_56_vault_obsidian_zip(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        r_md = self.user_a.get("/api/v1/vault/export/obsidian", params={"format": "markdown"})
        self._guard_unmerged(r_md, method="GET", path="/api/v1/vault/export/obsidian")
        self._assert_status(r_md, 200, "GET /vault/export/obsidian?format=markdown")
        md_data = _safe_json(r_md)
        if isinstance(md_data, dict):
            gantt_blob = f"{md_data.get('mermaidGantt') or ''}\n{md_data.get('markdown') or ''}"
        else:
            gantt_blob = r_md.text or ""
        if "gantt" not in gantt_blob.lower():
            raise CheckAssertionError("Obsidian markdown export missing mermaidGantt")

        r_zip = self.user_a.get("/api/v1/vault/export/obsidian", params={"format": "zip"})
        self._assert_status(r_zip, 200, "GET /vault/export/obsidian?format=zip")
        ctype = r_zip.headers.get("content-type", "").lower()
        if "zip" not in ctype:
            raise CheckAssertionError(f"expected application/zip, got {ctype!r}")
        try:
            with zipfile.ZipFile(io.BytesIO(r_zip.content), mode="r") as zf:
                names = zf.namelist()
        except zipfile.BadZipFile as exc:
            raise CheckAssertionError(f"Obsidian export returned corrupt ZIP: {exc}") from None
        if "00-总览看板.md" not in names or len(names) < 3:
            raise CheckAssertionError(f"Obsidian ZIP missing expected files: {names!r}")
        return r_zip.status_code, f"valid ZIP ({len(r_zip.content)} bytes, {len(names)} files)"

    def _chk_57_china_holidays(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        resp = self.user_a.get("/api/v1/calendar/china-holidays", params={"year": 2027})
        self._guard_unmerged(resp, method="GET", path="/api/v1/calendar/china-holidays")
        self._assert_status(resp, 200, "GET /calendar/china-holidays?year=2027")
        data = _safe_json(resp)
        days = data.get("days") or []
        if data.get("year") != 2027 or len(days) < 10:
            raise CheckAssertionError(f"incomplete China 2027 holidays: {data!r}")
        new_year = [d for d in days if d.get("date") == "2027-01-01" and d.get("isOffDay") is True]
        if not new_year:
            raise CheckAssertionError("2027-01-01 statutory holiday missing")
        return resp.status_code, f"year=2027, source={data.get('source')}, days={len(days)}"

    def _chk_58_china_presets_flomo(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        p_resp = self.user_a.get("/api/v1/integrations/china-presets")
        self._guard_unmerged(p_resp, method="GET", path="/api/v1/integrations/china-presets")
        self._assert_status(p_resp, 200, "GET /integrations/china-presets")
        presets = _safe_json(p_resp)
        if not (presets.get("mcpPresets") or []) or not (presets.get("llmProviders") or []):
            raise CheckAssertionError(f"empty china-presets response: {presets!r}")

        f_resp = self.user_a.post(
            "/api/v1/vault/flomo/push",
            json_body={
                "webhookUrl": "https://evil.example.com/iwh/not-flomo",
                "content": "Flomo 白名单验证",
                "tags": ["#GoalRoute"],
            },
        )
        self._guard_unmerged(f_resp, method="POST", path="/api/v1/vault/flomo/push")
        if f_resp.status_code not in (400, 403, 422):
            raise CheckAssertionError(
                f"Flomo push did not block non-whitelisted host: HTTP {f_resp.status_code}"
            )
        return p_resp.status_code, f"mcpPresets={len(presets['mcpPresets'])}, flomo SSRF=blocked"

    def _chk_59_github_pull(self) -> tuple[int, str]:
        goal_id = self._require_state("goal_a_id")
        sv_before = self._require_state("goal_a_sv")
        resp = self.user_a.post(
            "/api/v1/connectors/github/pull",
            json_body={"username": "octocat", "goalId": goal_id, "limit": 3},
        )
        self._assert_status(resp, 200, "POST /connectors/github/pull")
        data = _safe_json(resp)
        if data.get("source") not in ("github_live", "fallback") or not isinstance(data.get("items"), list):
            raise CheckAssertionError(f"invalid github pull response: {data!r}")
        detail_after = self._refresh_goal_a()
        if detail_after["goal"]["sourceVersion"] != sv_before:
            raise CheckAssertionError("github pull mutated goals.revision directly")
        return resp.status_code, f"source={data['source']}, fetched={data.get('fetched')}, stagedNew={data.get('stagedNew')}"

    def _chk_60_thesis_ab_benchmark(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        resp = self.user_a.post(
            "/api/v1/benchmark/run-ab",
            json_body={"scenarios": ["all"]},
        )
        self._assert_status(resp, 200, "POST /api/v1/benchmark/run-ab")
        data = _safe_json(resp)
        cases = data.get("cases") or []
        gr = (data.get("summary") or {}).get("goalroute") or {}
        naive = (data.get("summary") or {}).get("naive") or {}
        if int(data.get("totalScenarios") or 0) < 6 or len(cases) < 6:
            raise CheckAssertionError(f"expected 6 A/B benchmark scenarios, got {len(cases)}")
        if (
            int(gr.get("completedPreservedPct") or 0) != 100
            or int(gr.get("injectionBlockPct") or 0) != 100
            or int(gr.get("schemaValidityPct") or 0) != 100
        ):
            raise CheckAssertionError(f"GoalRoute benchmark guardrails below 100%: {gr!r}")
        if int(gr.get("capacityCompliancePct") or 0) < int(naive.get("capacityCompliancePct") or 0):
            raise CheckAssertionError("GoalRoute capacity compliance did not outperform naive baseline")
        return (
            resp.status_code,
            f"scenarios={len(cases)}, GR schema={gr['schemaValidityPct']}% / cap={gr['capacityCompliancePct']}% / avgMs={gr.get('avgLatencyMs')}",
        )

    def _chk_61_voice_capture(self) -> tuple[int, str]:
        self._require_state("goal_a_id")
        resp = self.user_a.post(
            "/api/v1/benchmark/voice-capture",
            json_body={
                "transcript": "明天花60分钟完成 FastAPI 接口鉴权单测，另外周末花90分钟总结毕业论文第四章实验数据",
                "autoMatchGoals": True,
            },
        )
        self._assert_status(resp, 200, "POST /api/v1/benchmark/voice-capture")
        data = _safe_json(resp)
        items = data.get("items") or []
        if int(data.get("extractedCount") or 0) < 1 or not items:
            raise CheckAssertionError(f"voice-capture extracted 0 intents: {data!r}")
        return resp.status_code, f"extractedCount={data['extractedCount']}, first={items[0].get('title')!r}"

    def _chk_62_life_rpg(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        resp = self.user_a.get("/api/v1/rpg/profile")
        self._guard_unmerged(resp, method="GET", path="/api/v1/rpg/profile")
        self._assert_status(resp, 200, "GET /api/v1/rpg/profile")
        data = _safe_json(resp)
        if not isinstance(data, dict) or not any(k in data for k in ("level", "xp", "rank", "attributes")):
            raise CheckAssertionError(f"invalid Life-RPG profile payload: {data!r}")
        return resp.status_code, f"level={data.get('level')}, xp={data.get('xp')}"

    def _chk_63_wav_audio_stream(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        path = "/api/v1/audio/ambient-wav"
        resp = self.user_a.get(path, params={"preset": "gamma_focus", "seconds": "5"})
        self._guard_unmerged(resp, method="GET", path=path)
        self._assert_status(resp, 200, "GET ambient WAV audio stream")
        ctype = resp.headers.get("content-type", "").lower()
        raw = resp.content
        if "wav" not in ctype and "audio/" not in ctype:
            raise CheckAssertionError(f"unexpected WAV audio Content-Type: {ctype!r}")
        if len(raw) < 44 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
            raise CheckAssertionError("audio stream missing valid RIFF/WAVE header")
        srt_resp = self.user_a.post(
            "/api/v1/audio/podcast-export",
            json_body={
                "title": "GoalRoute 双人伴学播客",
                "lines": [
                    {"speakerName": "林深", "text": "欢迎回到今日伴学播客", "durationSec": 6},
                    {"speakerName": "苏澄", "text": "今天我们一起攻克核心难点", "durationSec": 7},
                ],
            },
        )
        self._assert_status(srt_resp, 200, "POST /api/v1/audio/podcast-export")
        return resp.status_code, f"valid RIFF/WAVE ({len(raw)} bytes) + SRT/LRC export OK"

    def _chk_64_blueprints_and_journal(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        bp = self.user_a.get("/api/v1/blueprints")
        self._assert_status(bp, 200, "GET /api/v1/blueprints")
        bp_data = _safe_json(bp)
        items = bp_data.get("items") or []
        if len(items) < 10:
            raise CheckAssertionError(f"expected >=10 China blueprints, got {len(items)}")
        chk = self.user_a.post(
            "/api/v1/journal/checkin",
            json_body={
                "mood": "energized",
                "energyLevel": 4,
                "slot": "morning",
                "note": "今天精力饱满，主攻核心联调",
                "tomorrowIntent": "完成答辩演练",
            },
        )
        if chk.status_code not in (200, 201):
            raise CheckAssertionError(f"POST /api/v1/journal/checkin -> {chk.status_code}: {chk.text[:200]}")
        corr = self.user_a.get("/api/v1/journal/mood-correlation")
        self._assert_status(corr, 200, "GET /api/v1/journal/mood-correlation")
        return bp.status_code, f"blueprints={len(items)}, journal checkin + mood-correlation OK"

    def _chk_65_portability_and_audit(self) -> tuple[int, str]:
        self._require_state("user_a_id")
        csv_resp = self.user_a.post(
            "/api/v1/portability/import-csv",
            json_body={
                "sourceApp": "ticktick",
                "csvText": "Title,Due Date,List Name,Priority\n整理答辩PPT,2027-01-12,毕业设计,高\n",
                "goalTitle": "搬家试算",
                "dryRun": True,
            },
        )
        self._assert_status(csv_resp, 200, "POST /api/v1/portability/import-csv")
        bkp = self.user_a.get("/api/v1/portability/backup.json")
        self._assert_status(bkp, 200, "GET /api/v1/portability/backup.json")
        bkp_json = _safe_json(bkp)
        ver = self.user_a.post("/api/v1/portability/verify-backup", json_body=bkp_json)
        self._assert_status(ver, 200, "POST /api/v1/portability/verify-backup")
        ver_data = _safe_json(ver)
        if not ver_data.get("valid") or not ver_data.get("checksumMatch"):
            raise CheckAssertionError(f"backup verification failed: {ver_data!r}")
        aud = self.user_a.get("/api/v1/portability/system-audit")
        self._assert_status(aud, 200, "GET /api/v1/portability/system-audit")
        score = _safe_json(aud).get("healthScore")
        return aud.status_code, f"CSV dryRun OK, SHA-256 backup verified, healthScore={score}"


# ---------------------------------------------------------------------------
# Formatting, High-Level Entry Point & CLI
# ---------------------------------------------------------------------------


def render_summary_table(report: SuiteReport) -> str:
    """Render a clean Unicode/ASCII terminal summary table for ``SuiteReport``."""
    lines: list[str] = []
    bar = "=" * 96
    thin = "-" * 96
    lines.append(bar)
    lines.append(
        f"GoalRoute 4.0 Live E2E Verification Suite | target={report.base_url} | "
        f"mode={'STRICT' if report.strict else ('SKIP_UNMERGED' if report.skip_unmerged else 'DEFAULT')}"
    )
    lines.append(bar)
    lines.append(f"{'STATUS':<18} {'CHECK ID':<38} {'HTTP':>4} {'LATENCY':>9}  DETAIL")
    lines.append(thin)
    for r in report.results:
        code_str = str(r.http_status) if r.http_status is not None else "-"
        detail_short = r.detail if len(r.detail) <= 58 else r.detail[:55] + "..."
        lines.append(
            f"{r.status:<18} {r.check_id:<38} {code_str:>4} {r.latency_ms:7.1f}ms  {detail_short}"
        )
    lines.append(thin)
    lines.append("Category Summary:")
    lines.append(f"  {'CATEGORY':<38} {'TOTAL':>6} {'PASS':>6} {'SKIP':>6} {'FAIL':>6}")
    for cat, counts in report.by_category.items():
        lines.append(
            f"  {cat:<38} {counts['total']:>6} {counts['passed']:>6} "
            f"{counts['skippedUnmerged']:>6} {counts['failed']:>6}"
        )
    lines.append(bar)
    lines.append(
        f"TOTAL={report.total}  PASS={report.passed}  "
        f"SKIPPED_UNMERGED={report.skipped_unmerged}  FAIL={report.failed}  "
        f"DURATION={report.duration_ms:.1f}ms  EXIT={report.exit_code}"
    )
    lines.append(bar)
    return "\n".join(lines)


def run_suite(
    base_url: str = "http://localhost:8080",
    *,
    timeout: float = 20.0,
    skip_unmerged: bool = False,
    strict: bool = False,
    verbose: bool = False,
    transport: httpx.BaseTransport | None = None,
    client_factory: ClientFactory | None = None,
    json_out: str | Path | None = None,
) -> SuiteReport:
    """Programmatic entry point suitable for CLI execution and ASGI/mock pytest tests."""
    suite = LiveE2ESuite(
        base_url=base_url,
        timeout=timeout,
        skip_unmerged=skip_unmerged,
        strict=strict,
        verbose=verbose,
        transport=transport,
        client_factory=client_factory,
    )
    report = suite.run()
    if json_out is not None:
        out_path = Path(json_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(
            json.dumps(report.to_dict(), ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    return report


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="run_live_e2e_suite.py",
        description=(
            "GoalRoute 4.0 comprehensive 63-check live HTTP end-to-end verification suite "
            "(Python stdlib + httpx only)."
        ),
    )
    parser.add_argument(
        "--base-url",
        default="http://localhost:8080",
        help="Target GoalRoute base URL (default: http://localhost:8080).",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Fail on any unmerged 4.0 endpoint (404/405/501) and require 100%% PASS.",
    )
    parser.add_argument(
        "--skip-unmerged",
        action="store_true",
        help="Report unmerged 4.0 endpoints returning 404/405/501 as SKIPPED_UNMERGED instead of FAIL.",
    )
    parser.add_argument(
        "--json-out",
        default=None,
        help="Optional path to write the structured JSON verification report.",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=20.0,
        help="Per-request HTTP timeout in seconds (default: 20.0).",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Print each check result to stderr as it completes.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    report = run_suite(
        base_url=args.base_url,
        timeout=args.timeout,
        skip_unmerged=args.skip_unmerged,
        strict=args.strict,
        verbose=args.verbose,
        json_out=args.json_out,
    )
    print(render_summary_table(report))
    if args.json_out:
        print(f"JSON report written to: {args.json_out}")
    return report.exit_code


if __name__ == "__main__":
    raise SystemExit(main())
