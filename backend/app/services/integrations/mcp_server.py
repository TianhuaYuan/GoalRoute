"""Native GoalRoute MCP (Model Context Protocol) JSON-RPC 2.0 Server & A2A Discovery Engine.

Pure Python + FastAPI + existing SQLAlchemy/Pydantic/OR-Tools dependencies (zero
external MCP SDK pip packages, zero new database tables).

Contract reference: ``docs/design/20-GoalRoute2.0共享契约.md`` (§6.3).

Hard invariants:
- Every tool execution is strictly scoped to the authenticated ``User`` (``user.id``).
- Cross-user or missing ``goalId`` / ``taskId`` always fails with ``404 RESOURCE_NOT_FOUND``
  and leaks zero foreign resource metadata.
- Read-only L0 tools (``get_today_focus``, ``get_cognitive_profile``, ``list_patrol_alerts``)
  never mutate formal ``goals`` / ``stages`` / ``tasks`` / ``execution_logs``.
- Staged L1 proposal tools (``simulate_replan`` with ``createProposal=True``,
  ``create_friction_break_proposal``) ONLY create ``Proposal(status="PENDING_REVIEW")``
  validated through ``evaluate_commands`` with ``COMPLETED -> KEEP`` enforcement,
  and NEVER bypass Confirm Apply or advance ``goals.revision``.
- A2A Agent Discovery Card (``/.well-known/agent.json``) and MCP manifest
  (``/api/v1/integrations/mcp/manifest``) contain ZERO user PII and ZERO hardcoded secrets.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal, cast
from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.agent_memory import PatrolAlert
from app.models.entities import (
    ExecutionLog,
    Goal,
    PlanningAttempt,
    Proposal,
    Stage,
    Task,
    User,
)
from app.services.cognitive_twin import build_cognitive_profile, resolve_user_zone
from app.services.friction_breaker import break_task_friction
from app.services.patrol import run_patrol
from app.services.planning import capture_source, evaluate_commands, normalize_commands
from app.services.scheduling.pareto_sim import (
    ParetoSimulateRequest,
    SimGoalInput,
    SimTaskInput,
    run_pareto_simulation,
)

# ---------------------------------------------------------------------------
# Protocol Constants
# ---------------------------------------------------------------------------

MCP_PROTOCOL_VERSION = "2025-03-26"
SUPPORTED_MCP_PROTOCOL_VERSIONS: tuple[str, ...] = ("2025-03-26", "2024-11-05")
MCP_SERVER_NAME = "goalroute-mcp"
MCP_SERVER_VERSION = "3.0.0"

A2A_AGENT_NAME = "GoalRoute Personal Execution OS"
A2A_AGENT_VERSION = "3.0.0"
A2A_PROTOCOL_VERSION = "a2a/1.0"

MCP_TOKEN_PLACEHOLDER = "<YOUR_GOALROUTE_MCP_TOKEN>"

# Standard JSON-RPC 2.0 error codes
JSONRPC_PARSE_ERROR = -32700
JSONRPC_INVALID_REQUEST = -32600
JSONRPC_METHOD_NOT_FOUND = -32601
JSONRPC_INVALID_PARAMS = -32602
JSONRPC_INTERNAL_ERROR = -32603

GOAL_NOT_FOUND_MSG = "The goal does not exist."
_VALID_VARIANT_KEYS: tuple[Literal["conservative", "balanced", "sprint"], ...] = (
    "conservative",
    "balanced",
    "sprint",
)
_VARIANT_LABELS: dict[str, str] = {
    "conservative": "稳健保底",
    "balanced": "均衡推进",
    "sprint": "极限冲刺",
}


# ---------------------------------------------------------------------------
# Tool Catalog & Metadata (5 Real Tools, Strict camelCase)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class McpToolSpec:
    name: str
    title: str
    description: str
    safety_tier: Literal["L0", "L1"]
    read_only: bool
    idempotent: bool
    input_schema: dict[str, Any]

    def to_mcp_descriptor(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "title": self.title,
            "description": self.description,
            "inputSchema": self.input_schema,
            "annotations": {
                "readOnlyHint": self.read_only,
                "destructiveHint": False,
                "idempotentHint": self.idempotent,
                "openWorldHint": False,
            },
        }

    def to_manifest_item(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "title": self.title,
            "description": self.description,
            "safetyTier": self.safety_tier,
            "readOnly": self.read_only,
            "mutatesDirectly": False,
            "inputSchema": self.input_schema,
            "annotations": {
                "readOnlyHint": self.read_only,
                "destructiveHint": False,
                "idempotentHint": self.idempotent,
                "openWorldHint": False,
            },
        }


MCP_TOOL_SPECS: tuple[McpToolSpec, ...] = (
    McpToolSpec(
        name="get_today_focus",
        title="Get Today Focus",
        description=(
            "Read-only L0 summary of the authenticated user's active goals, "
            "today/overdue/BLOCKED/IN_PROGRESS focus tasks, open patrol alert count, "
            "and pending review proposal count."
        ),
        safety_tier="L0",
        read_only=True,
        idempotent=True,
        input_schema={
            "type": "object",
            "properties": {
                "goalId": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64,
                    "description": "Optional goal public ID owned by the authenticated user.",
                },
                "dueSoonDays": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 30,
                    "default": 3,
                    "description": "Include upcoming TODO tasks due within this many days.",
                },
            },
            "additionalProperties": False,
        },
    ),
    McpToolSpec(
        name="get_cognitive_profile",
        title="Get Cognitive Twin Profile",
        description=(
            "Read-only L0 personal cognitive calibration computed via SQL + EWMA "
            "from confirmed execution history: optimismRatio, 30d completion rate, "
            "24h circadian energy curve, goldenWindows, and high-friction candidates."
        ),
        safety_tier="L0",
        read_only=True,
        idempotent=True,
        input_schema={
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    ),
    McpToolSpec(
        name="list_patrol_alerts",
        title="List Proactive Patrol Alerts",
        description=(
            "Read-only L0 listing of OPEN proactive patrol alerts for the authenticated "
            "user (STALE_GOAL, DEADLINE_RISK, BLOCKED_CASCADE, CROSS_GOAL_OVERLOAD, "
            "CHRONIC_DEFERRAL). Set tick=true to trigger lazy rule evaluation."
        ),
        safety_tier="L0",
        read_only=True,
        idempotent=True,
        input_schema={
            "type": "object",
            "properties": {
                "tick": {
                    "type": "boolean",
                    "default": False,
                    "description": "Evaluate proactive patrol rules subject to cooldown before listing.",
                },
                "force": {
                    "type": "boolean",
                    "default": False,
                    "description": "Force immediate patrol rule evaluation bypassing cooldown.",
                },
            },
            "additionalProperties": False,
        },
    ),
    McpToolSpec(
        name="simulate_replan",
        title="Simulate CP-SAT Pareto Replan",
        description=(
            "Run read-only CP-SAT Pareto replanning and MUS conflict analysis for a user-owned "
            "goal. When createProposal=true, stages a PENDING_REVIEW Proposal validated with "
            "COMPLETED -> KEEP invariants and NEVER mutates formal goals or tasks directly."
        ),
        safety_tier="L1",
        read_only=False,
        idempotent=False,
        input_schema={
            "type": "object",
            "properties": {
                "goalId": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64,
                    "description": "Target goal public ID owned by the authenticated user.",
                },
                "weeklyAvailableMinutes": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 10080,
                    "description": "Optional override for weekly available minutes.",
                },
                "deadlineShiftDays": {
                    "type": "integer",
                    "minimum": -365,
                    "maximum": 365,
                    "default": 0,
                    "description": "Shift goal/task deadlines by this many days.",
                },
                "dailyCapMinutes": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 1440,
                    "description": "Optional daily capacity cap in minutes.",
                },
                "applyCognitiveCalibration": {
                    "type": "boolean",
                    "default": True,
                    "description": "Apply personal EWMA optimismRatio calibration during simulation.",
                },
                "relaxedAssumptions": {
                    "type": "array",
                    "items": {"type": "string"},
                    "default": [],
                    "description": "Optional MUS assumption IDs to relax during simulation.",
                },
                "createProposal": {
                    "type": "boolean",
                    "default": False,
                    "description": (
                        "When true, stage a PENDING_REVIEW Proposal from the selected variant "
                        "(never directly mutates formal goals/tasks)."
                    ),
                },
                "variantKey": {
                    "type": "string",
                    "enum": ["conservative", "balanced", "sprint"],
                    "default": "balanced",
                    "description": "Pareto variant to stage when createProposal=true.",
                },
                "summary": {
                    "type": "string",
                    "maxLength": 2000,
                    "description": "Optional custom summary when staging a Proposal.",
                },
            },
            "required": ["goalId"],
            "additionalProperties": False,
        },
    ),
    McpToolSpec(
        name="create_friction_break_proposal",
        title="Create 5-Minute Friction-Break Proposal",
        description=(
            "L1 staged proposal tool: break a blocked or high-friction incomplete task "
            "into 3 progressive micro-steps starting with a 5-minute zero-friction step, "
            "staging a PENDING_REVIEW Proposal without mutating formal goals or tasks."
        ),
        safety_tier="L1",
        read_only=False,
        idempotent=False,
        input_schema={
            "type": "object",
            "properties": {
                "taskId": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64,
                    "description": "Target task public ID owned by the authenticated user.",
                },
                "reason": {
                    "type": "string",
                    "maxLength": 1000,
                    "description": "Optional description of why the task feels blocked or high-friction.",
                },
            },
            "required": ["taskId"],
            "additionalProperties": False,
        },
    ),
)

MCP_TOOLS_BY_NAME: dict[str, McpToolSpec] = {spec.name: spec for spec in MCP_TOOL_SPECS}


# ---------------------------------------------------------------------------
# JSON-RPC 2.0 & Serialization Helpers
# ---------------------------------------------------------------------------


def _json_default(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def _to_json_safe(payload: Any) -> Any:
    """Normalize datetimes/dates recursively into plain JSON-compatible primitives."""
    return json.loads(json.dumps(payload, default=_json_default, ensure_ascii=False))


def jsonrpc_result(req_id: int | str | None, result: dict[str, Any]) -> dict[str, Any]:
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "result": _to_json_safe(result),
    }


def jsonrpc_error(
    req_id: int | str | None,
    code: int,
    message: str,
    *,
    data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = _to_json_safe(data)
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": err,
    }


def _mcp_tool_result(
    structured: dict[str, Any],
    *,
    is_error: bool = False,
) -> dict[str, Any]:
    safe = _to_json_safe(structured)
    text_blob = json.dumps(safe, ensure_ascii=False)
    return {
        "content": [{"type": "text", "text": text_blob}],
        "structuredContent": safe,
        "isError": is_error,
    }


def _clean_base_url(base_url: str | None) -> str:
    raw = (base_url or "").strip().rstrip("/")
    return raw if raw else "http://localhost:8000"


# ---------------------------------------------------------------------------
# Public Manifest & A2A Agent Card Builders (Zero PII / Zero Secrets)
# ---------------------------------------------------------------------------


def build_a2a_agent_card(base_url: str | None = None) -> dict[str, Any]:
    """Build the public read-only A2A Agent Discovery Card (`/.well-known/agent.json`).

    Strictly contains ZERO user PII, emails, tokens, or environment secrets.
    """
    origin = _clean_base_url(base_url)
    return {
        "name": A2A_AGENT_NAME,
        "version": A2A_AGENT_VERSION,
        "protocol": A2A_PROTOCOL_VERSION,
        "description": (
            "GoalRoute Personal Execution OS: neuro-symbolic goal planning, CP-SAT Pareto "
            "replanning with MUS conflict diagnosis, SQL+EWMA cognitive twin calibration, "
            "proactive patrol alerts, and strict Proposal-then-Confirm-Apply governance."
        ),
        "url": origin,
        "mcpEndpoint": "/mcp",
        "authentication": {
            "schemes": ["cookie", "X-MCP-Token", "Bearer"],
            "failClosed": True,
        },
        "capabilities": [
            "mcp-jsonrpc-2.0",
            "neuro-symbolic-planning",
            "pareto-cpsat-simulation",
            "mus-conflict-diagnosis",
            "cognitive-twin-calibration",
            "proactive-patrol-monitoring",
            "confirm-before-write-governance",
        ],
        "skills": [
            {
                "id": "today-focus",
                "name": "Today Focus & Active Goals Brief",
                "description": (
                    "Inspect active goals, overdue/blocked/in-progress tasks, "
                    "open patrol alerts, and pending proposals."
                ),
                "mode": "readOnly",
                "mcpTool": "get_today_focus",
                "tags": ["focus", "tasks", "goals", "read-only"],
                "examples": ["What are my blocked or due-today tasks right now?"],
            },
            {
                "id": "cognitive-twin-profile",
                "name": "Cognitive Twin Calibration Profile",
                "description": (
                    "Compute personal EWMA optimismRatio, 24h circadian energy curve, "
                    "golden focus windows, and high-friction task candidates."
                ),
                "mode": "readOnly",
                "mcpTool": "get_cognitive_profile",
                "tags": ["cognitive-twin", "ewma", "calibration", "read-only"],
                "examples": ["What is my current optimism ratio and golden focus window?"],
            },
            {
                "id": "proactive-patrol-alerts",
                "name": "Proactive Execution Patrol Alerts",
                "description": (
                    "List or evaluate deterministic risk alerts across goals "
                    "(deadline risk, blocked cascade, cross-goal overload, chronic deferral)."
                ),
                "mode": "readOnly",
                "mcpTool": "list_patrol_alerts",
                "tags": ["patrol", "risk", "alerts", "read-only"],
                "examples": ["Run a patrol check and list all open schedule risks."],
            },
            {
                "id": "pareto-replan-simulation",
                "name": "CP-SAT Pareto Replan & Proposal Staging",
                "description": (
                    "Simulate conservative/balanced/sprint replanning frontiers with MUS "
                    "conflict explanations and optionally stage a PENDING_REVIEW Proposal."
                ),
                "mode": "stagedProposal",
                "mcpTool": "simulate_replan",
                "tags": ["cpsat", "pareto", "replan", "proposal"],
                "examples": ["Simulate shifting my goal budget to 240 min/week and stage a balanced proposal."],
            },
            {
                "id": "friction-breaker",
                "name": "5-Minute Friction-Break Micro-Step Proposal",
                "description": (
                    "Decompose a blocked or large task into 3 progressive micro-steps starting "
                    "with a 5-minute zero-friction action as a PENDING_REVIEW Proposal."
                ),
                "mode": "stagedProposal",
                "mcpTool": "create_friction_break_proposal",
                "tags": ["anti-procrastination", "micro-steps", "proposal"],
                "examples": ["Break my blocked task into a 5-minute starter step proposal."],
            },
        ],
    }


def build_mcp_manifest(base_url: str | None = None) -> dict[str, Any]:
    """Build the authenticated MCP manifest with copy-pasteable client snippets.

    Uses only safe placeholder ``<YOUR_GOALROUTE_MCP_TOKEN>`` (zero real secrets).
    All object keys are strictly camelCase.
    """
    origin = _clean_base_url(base_url)
    mcp_url = f"{origin}/mcp"
    a2a_url = f"{origin}/.well-known/agent.json"

    cursor_snippet = json.dumps(
        {
            "mcpServers": {
                "goalroute": {
                    "url": mcp_url,
                    "transport": "streamable-http",
                    "method": "POST",
                    "headers": {
                        "X-MCP-Token": MCP_TOKEN_PLACEHOLDER,
                        "Content-Type": "application/json",
                    },
                }
            }
        },
        indent=2,
        ensure_ascii=False,
    )
    claude_desktop_snippet = json.dumps(
        {
            "mcpServers": {
                "goalroute": {
                    "type": "http",
                    "url": mcp_url,
                    "method": "POST",
                    "headers": {
                        "X-MCP-Token": MCP_TOKEN_PLACEHOLDER,
                        "Content-Type": "application/json",
                    },
                }
            }
        },
        indent=2,
        ensure_ascii=False,
    )
    openclaw_snippet = json.dumps(
        {
            "agents": {
                "goalroute": {
                    "protocol": "mcp",
                    "endpoint": mcp_url,
                    "method": "POST",
                    "a2aCardUrl": a2a_url,
                    "headers": {
                        "X-MCP-Token": MCP_TOKEN_PLACEHOLDER,
                        "Content-Type": "application/json",
                    },
                }
            }
        },
        indent=2,
        ensure_ascii=False,
    )

    return {
        "protocol": "mcp",
        "protocolVersion": MCP_PROTOCOL_VERSION,
        "serverName": MCP_SERVER_NAME,
        "serverVersion": MCP_SERVER_VERSION,
        "transport": "streamable-http-jsonrpc",
        "endpoint": "/mcp",
        "endpointUrl": mcp_url,
        "a2aCardUrl": "/.well-known/agent.json",
        "status": "active",
        "authModes": [
            {
                "mode": "X-MCP-Token",
                "header": "X-MCP-Token",
                "description": (
                    "Active GoalRoute session token or configured MCP access token "
                    "(paired with X-MCP-User-Email)."
                ),
            },
            {
                "mode": "Bearer",
                "header": "Authorization",
                "description": "Authorization: Bearer <token> using an active session or MCP token.",
            },
            {
                "mode": "cookie",
                "header": "Cookie",
                "description": "Authenticated GoalRoute session cookie with X-XSRF-TOKEN header.",
            },
        ],
        "toolCount": len(MCP_TOOL_SPECS),
        "tools": [spec.to_manifest_item() for spec in MCP_TOOL_SPECS],
        "clientSnippets": {
            "cursor": cursor_snippet,
            "claudeDesktop": claude_desktop_snippet,
            "openclaw": openclaw_snippet,
        },
    }


# ---------------------------------------------------------------------------
# Tool Implementations (Strictly Scoped to Authenticated User)
# ---------------------------------------------------------------------------


def _require_optional_str(args: dict[str, Any], key: str, *, max_length: int) -> str | None:
    if key not in args or args[key] is None:
        return None
    raw = args[key]
    if not isinstance(raw, str):
        raise ApiError(422, "INVALID_REQUEST", f"{key} must be a string.")
    cleaned = raw.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise ApiError(422, "INVALID_REQUEST", f"{key} exceeds max length {max_length}.")
    return cleaned


def _require_non_empty_str(args: dict[str, Any], key: str, *, max_length: int = 64) -> str:
    value = _require_optional_str(args, key, max_length=max_length)
    if value is None:
        raise ApiError(422, "INVALID_REQUEST", f"{key} is required and must be a non-empty string.")
    return value


def _require_optional_int(
    args: dict[str, Any],
    key: str,
    *,
    minimum: int,
    maximum: int,
    default: int | None = None,
) -> int | None:
    if key not in args or args[key] is None:
        return default
    raw = args[key]
    if isinstance(raw, bool) or not isinstance(raw, int):
        raise ApiError(422, "INVALID_REQUEST", f"{key} must be an integer.")
    if raw < minimum or raw > maximum:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            f"{key} must be between {minimum} and {maximum}.",
        )
    return raw


def _require_bool(args: dict[str, Any], key: str, *, default: bool) -> bool:
    if key not in args or args[key] is None:
        return default
    raw = args[key]
    if not isinstance(raw, bool):
        raise ApiError(422, "INVALID_REQUEST", f"{key} must be a boolean.")
    return raw


def _reject_unknown_args(args: dict[str, Any], allowed: set[str]) -> None:
    unknown = sorted(set(args.keys()) - allowed)
    if unknown:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            f"Unsupported tool argument(s): {', '.join(unknown)}.",
        )


def _load_owned_goal(session: Session, goal_public_id: str, user_id: int) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND_MSG)
    return goal


def _tool_get_today_focus(
    session: Session,
    user: User,
    args: dict[str, Any],
) -> dict[str, Any]:
    _reject_unknown_args(args, {"goalId", "dueSoonDays"})
    goal_public_id = _require_optional_str(args, "goalId", max_length=64)
    due_soon_days = _require_optional_int(
        args, "dueSoonDays", minimum=0, maximum=30, default=3
    )
    assert due_soon_days is not None

    zone = resolve_user_zone(user.timezone)
    today = datetime.now(UTC).astimezone(zone).date()
    due_soon_cutoff = today + timedelta(days=due_soon_days)

    scoped_goal: Goal | None = None
    if goal_public_id is not None:
        scoped_goal = _load_owned_goal(session, goal_public_id, user.id)
        goals = [scoped_goal]
    else:
        goals = list(
            session.execute(
                select(Goal)
                .where(Goal.user_id == user.id)
                .order_by(Goal.updated_at.desc(), Goal.id.desc())
            )
            .scalars()
            .all()
        )

    goal_by_id = {g.id: g for g in goals}

    task_stmt = (
        select(Task)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Goal.user_id == user.id)
        .order_by(Task.due_date.asc().nulls_last(), Task.id.asc())
    )
    if scoped_goal is not None:
        task_stmt = task_stmt.where(Task.goal_id == scoped_goal.id)
    tasks = list(session.execute(task_stmt).scalars().all())

    tasks_by_goal: dict[int, list[Task]] = {g.id: [] for g in goals}
    for task in tasks:
        tasks_by_goal.setdefault(task.goal_id, []).append(task)

    active_goals: list[dict[str, Any]] = []
    for goal in goals:
        g_tasks = tasks_by_goal.get(goal.id, [])
        completed_count = sum(1 for t in g_tasks if t.status == "COMPLETED")
        incomplete_tasks = [t for t in g_tasks if t.status != "COMPLETED"]
        blocked_count = sum(1 for t in incomplete_tasks if t.status == "BLOCKED")
        overdue_count = sum(
            1 for t in incomplete_tasks if t.due_date is not None and t.due_date < today
        )
        if not g_tasks or incomplete_tasks:
            active_goals.append(
                {
                    "goalId": goal.public_id,
                    "title": goal.title,
                    "category": goal.category,
                    "priority": goal.priority,
                    "dueDate": goal.due_date.isoformat() if goal.due_date else None,
                    "revision": goal.revision,
                    "sourceVersion": f"sv-{goal.revision}",
                    "totalTasks": len(g_tasks),
                    "completedTasks": completed_count,
                    "incompleteTasks": len(incomplete_tasks),
                    "blockedTasks": blocked_count,
                    "overdueTasks": overdue_count,
                }
            )

    focus_ranked: list[tuple[tuple[int, date, int], dict[str, Any]]] = []
    upcoming_candidates: list[tuple[tuple[date, int], dict[str, Any]]] = []
    overdue_total = 0
    blocked_total = 0
    in_progress_total = 0

    for task in tasks:
        if task.status == "COMPLETED":
            continue
        task_goal = goal_by_id.get(task.goal_id)
        if task_goal is None:
            continue

        is_overdue = task.due_date is not None and task.due_date < today
        is_blocked = task.status == "BLOCKED"
        is_in_progress = task.status == "IN_PROGRESS"
        is_due_today = task.due_date == today
        is_due_soon = (
            task.due_date is not None
            and today < task.due_date <= due_soon_cutoff
        )

        if is_overdue:
            overdue_total += 1
        if is_blocked:
            blocked_total += 1
        if is_in_progress:
            in_progress_total += 1

        focus_reason: str | None = None
        rank_bucket = 9
        if is_blocked:
            focus_reason = "blocked"
            rank_bucket = 0
        elif is_overdue:
            focus_reason = "overdue"
            rank_bucket = 1
        elif is_in_progress:
            focus_reason = "in_progress"
            rank_bucket = 2
        elif is_due_today:
            focus_reason = "due_today"
            rank_bucket = 3
        elif is_due_soon:
            focus_reason = "due_soon"
            rank_bucket = 4

        item_dict = {
            "taskId": task.public_id,
            "goalId": task_goal.public_id,
            "goalTitle": task_goal.title,
            "title": task.title,
            "status": task.status,
            "priority": task.priority,
            "dueDate": task.due_date.isoformat() if task.due_date else None,
            "plannedMinutes": task.planned_minutes,
            "isOverdue": is_overdue,
        }
        sort_date = task.due_date or date.max
        if focus_reason is not None:
            item_dict["focusReason"] = focus_reason
            focus_ranked.append(((rank_bucket, sort_date, task.id), item_dict))
        else:
            item_dict["focusReason"] = "upcoming"
            upcoming_candidates.append(((sort_date, task.id), item_dict))

    focus_ranked.sort(key=lambda entry: entry[0])
    upcoming_candidates.sort(key=lambda entry: entry[0])
    focus_tasks = [entry[1] for entry in focus_ranked[:20]]
    upcoming_tasks = [entry[1] for entry in upcoming_candidates[:5]]

    alert_count_stmt = select(func.count(PatrolAlert.id)).where(
        PatrolAlert.user_id == user.id,
        PatrolAlert.status == "OPEN",
    )
    if scoped_goal is not None:
        alert_count_stmt = alert_count_stmt.where(PatrolAlert.goal_id == scoped_goal.id)
    open_patrol_alert_count = int(session.execute(alert_count_stmt).scalar_one() or 0)

    proposal_count_stmt = select(func.count(Proposal.id)).where(
        Proposal.user_id == user.id,
        Proposal.status == "PENDING_REVIEW",
    )
    if scoped_goal is not None:
        proposal_count_stmt = proposal_count_stmt.where(Proposal.goal_id == scoped_goal.id)
    pending_proposal_count = int(session.execute(proposal_count_stmt).scalar_one() or 0)

    return {
        "date": today.isoformat(),
        "timezone": user.timezone or "Asia/Shanghai",
        "activeGoalCount": len(active_goals),
        "activeGoals": active_goals,
        "focusTasks": focus_tasks,
        "upcomingTasks": upcoming_tasks,
        "openPatrolAlertCount": open_patrol_alert_count,
        "pendingProposalCount": pending_proposal_count,
        "counts": {
            "focusTasks": len(focus_tasks),
            "overdueTasks": overdue_total,
            "blockedTasks": blocked_total,
            "inProgressTasks": in_progress_total,
            "openPatrolAlerts": open_patrol_alert_count,
            "pendingProposals": pending_proposal_count,
        },
    }


def _tool_get_cognitive_profile(
    session: Session,
    user: User,
    args: dict[str, Any],
) -> dict[str, Any]:
    _reject_unknown_args(args, set())
    return build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
    )


def _tool_list_patrol_alerts(
    session: Session,
    user: User,
    args: dict[str, Any],
) -> dict[str, Any]:
    _reject_unknown_args(args, {"tick", "force"})
    tick = _require_bool(args, "tick", default=False)
    force = _require_bool(args, "force", default=False)
    result = run_patrol(session, user, tick=tick or force, force=force)
    items = result.get("items", [])
    return {
        "generatedAt": result["generatedAt"],
        "ranTick": bool(result["ranTick"]),
        "openCount": len(items),
        "items": items,
    }


def _build_sim_goal_input(session: Session, goal: Goal, user: User) -> SimGoalInput:
    """Build immutable CP-SAT simulation input strictly from user-owned rows."""
    stages = (
        session.execute(
            select(Stage).where(Stage.goal_id == goal.id).order_by(Stage.order_index, Stage.id)
        )
        .scalars()
        .all()
    )
    tasks = (
        session.execute(select(Task).where(Task.goal_id == goal.id).order_by(Task.id))
        .scalars()
        .all()
    )
    log_rows = session.execute(
        select(
            ExecutionLog.task_id,
            func.coalesce(func.sum(ExecutionLog.actual_minutes), 0),
            func.max(ExecutionLog.recorded_at),
        )
        .where(ExecutionLog.goal_id == goal.id, ExecutionLog.user_id == user.id)
        .group_by(ExecutionLog.task_id)
    ).all()

    log_stats: dict[int, tuple[int, datetime | None]] = {
        int(task_id): (int(total_min or 0), latest_at)
        for task_id, total_min, latest_at in log_rows
    }
    stage_by_id = {s.id: (s.public_id, s.order_index) for s in stages}
    task_public_by_id = {t.id: t.public_id for t in tasks}

    sim_tasks: list[SimTaskInput] = []
    for t in tasks:
        stage_pub, stage_ord = stage_by_id[t.stage_id]
        actual_total, latest_at = log_stats.get(t.id, (0, None))
        sim_tasks.append(
            SimTaskInput(
                public_id=t.public_id,
                stage_public_id=stage_pub,
                stage_order=stage_ord,
                parent_public_id=(
                    task_public_by_id.get(t.parent_task_id)
                    if t.parent_task_id is not None
                    else None
                ),
                title=t.title,
                status=cast(
                    Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"], t.status
                ),
                due_date=t.due_date,
                priority=t.priority,
                planned_minutes=t.planned_minutes,
                actual_minutes_total=actual_total,
                latest_log_at=latest_at,
            )
        )

    profile = build_cognitive_profile(session, user.id, user_timezone=user.timezone)
    raw_ratio = profile.get("optimismRatio")
    calibrated_ratio = (
        float(raw_ratio)
        if isinstance(raw_ratio, (int, float)) and raw_ratio > 0
        else None
    )

    zone = resolve_user_zone(user.timezone)
    today = datetime.now(UTC).astimezone(zone).date()

    sim_tasks.sort(key=lambda item: (item.stage_order, item.public_id))
    return SimGoalInput(
        goal_public_id=goal.public_id,
        revision=goal.revision,
        title=goal.title,
        due_date=goal.due_date,
        weekly_available_minutes=goal.weekly_available_minutes,
        today=today,
        tasks=tuple(sim_tasks),
        calibrated_optimism_ratio=calibrated_ratio,
    )


def _stage_simulation_proposal(
    session: Session,
    *,
    goal: Goal,
    user: User,
    variant_key: str,
    variant_tasks: list[dict[str, Any]],
    summary: str | None,
    relaxed_assumptions: list[str],
    optimism_ratio: float,
    apply_calibration: bool,
    executor_owner: str | None,
) -> tuple[str, int]:
    """Stage a PENDING_REVIEW Proposal from a simulated Pareto variant.

    Enforces ``evaluate_commands`` validation and hard-locks ``COMPLETED -> KEEP``.
    NEVER mutates formal ``goals`` / ``stages`` / ``tasks`` or ``goals.revision``.
    """
    now = datetime.now(UTC)
    snapshot = capture_source(session, goal)
    snapshot["capturedAt"] = now.isoformat()

    variant_by_task = {
        str(item["taskId"]): item for item in variant_tasks if isinstance(item, dict) and item.get("taskId")
    }
    variant_label = _VARIANT_LABELS.get(variant_key, variant_key)

    raw_commands: list[dict[str, Any]] = [
        {
            "operation": "KEEP",
            "entityType": "STAGE",
            "targetId": stage["stageId"],
            "localRef": None,
            "after": None,
            "reason": "保留现有阶段结构。",
        }
        for stage in snapshot["stages"]
    ]

    updated_count = 0
    for snap_task in snapshot["tasks"]:
        tid = snap_task["taskId"]
        # Hard invariant: COMPLETED tasks are unconditionally KEEP.
        if snap_task["status"] == "COMPLETED":
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": "已完成任务受 COMPLETED -> KEEP 不变量强锁保护。",
                }
            )
            continue

        sim_item = variant_by_task.get(tid)
        if sim_item is None or sim_item.get("lockedKeep"):
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": f"MCP 沙盘重排（{variant_label}）保持该任务不变。",
                }
            )
            continue

        target_due = (
            sim_item.get("newDueDate")
            if sim_item.get("newDueDate") is not None
            else snap_task["dueDate"]
        )
        raw_new_min = sim_item.get("newMinutes")
        target_minutes = (
            int(raw_new_min)
            if isinstance(raw_new_min, int) and not isinstance(raw_new_min, bool)
            else snap_task["plannedMinutes"]
        )

        if target_due == snap_task["dueDate"] and target_minutes == snap_task["plannedMinutes"]:
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": f"MCP 沙盘重排（{variant_label}）无需调整该任务。",
                }
            )
            continue

        updated_count += 1
        raw_commands.append(
            {
                "operation": "UPDATE",
                "entityType": "TASK",
                "targetId": tid,
                "localRef": None,
                "after": {
                    "title": snap_task["title"],
                    "stageRef": snap_task["stageRef"],
                    "parentTaskRef": snap_task["parentTaskRef"],
                    "status": snap_task["status"],
                    "dueDate": target_due,
                    "priority": snap_task["priority"],
                    "plannedMinutes": target_minutes,
                    "completionCriteria": snap_task["completionCriteria"],
                },
                "reason": f"MCP 沙盘重排（{variant_label}）更新任务排期。",
            }
        )

    commands = normalize_commands(raw_commands)
    diffs = evaluate_commands(commands, snapshot)

    summary_text = (
        summary.strip()
        if summary and summary.strip()
        else f"MCP 帕累托重排方案（{variant_label}）：调整 {updated_count} 项任务，已完成任务强锁保留。"
    )
    fingerprint_payload = json.dumps(
        {
            "source": "mcp_simulate_replan",
            "goalId": goal.public_id,
            "variantKey": variant_key,
            "relaxedAssumptions": relaxed_assumptions,
            "optimismRatio": optimism_ratio,
            "applyCognitiveCalibration": apply_calibration,
            "commands": commands,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    fingerprint = hashlib.sha256(fingerprint_payload.encode("utf-8")).hexdigest()

    attempt = PlanningAttempt(
        user_id=user.id,
        goal_id=goal.id,
        client_request_id=str(uuid4()),
        request_fingerprint=fingerprint,
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        source_version=goal.revision,
        started_at=now,
        deadline_at=now + timedelta(seconds=60),
        finished_at=now,
        executor_owner=executor_owner or str(uuid4()),
        executor_epoch=1,
        lease_expires_at=now + timedelta(seconds=60),
    )
    session.add(attempt)
    session.flush()

    proposal = Proposal(
        user_id=user.id,
        goal_id=goal.id,
        attempt_id=attempt.id,
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        proposal_revision=1,
        source_version=goal.revision,
        source_captured_at=now,
        source_snapshot=snapshot,
        commands=commands,
        diffs=diffs,
        summary=summary_text[:2000],
    )
    session.add(proposal)
    session.commit()
    session.refresh(proposal)
    return proposal.public_id, updated_count


def _tool_simulate_replan(
    session_factory: sessionmaker[Session],
    user: User,
    args: dict[str, Any],
    *,
    executor_owner: str | None = None,
) -> dict[str, Any]:
    _reject_unknown_args(
        args,
        {
            "goalId",
            "weeklyAvailableMinutes",
            "deadlineShiftDays",
            "dailyCapMinutes",
            "applyCognitiveCalibration",
            "relaxedAssumptions",
            "createProposal",
            "variantKey",
            "summary",
        },
    )
    goal_public_id = _require_non_empty_str(args, "goalId", max_length=64)
    weekly_minutes = _require_optional_int(
        args, "weeklyAvailableMinutes", minimum=0, maximum=10080, default=None
    )
    deadline_shift = _require_optional_int(
        args, "deadlineShiftDays", minimum=-365, maximum=365, default=0
    )
    assert deadline_shift is not None
    daily_cap = _require_optional_int(
        args, "dailyCapMinutes", minimum=0, maximum=1440, default=None
    )
    apply_calibration = _require_bool(args, "applyCognitiveCalibration", default=True)
    create_proposal = _require_bool(args, "createProposal", default=False)
    variant_key = _require_optional_str(args, "variantKey", max_length=32) or "balanced"
    if variant_key not in _VALID_VARIANT_KEYS:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "variantKey must be one of conservative, balanced, sprint.",
        )
    summary = _require_optional_str(args, "summary", max_length=2000)

    raw_relaxed = args.get("relaxedAssumptions", [])
    if raw_relaxed is None:
        raw_relaxed = []
    if not isinstance(raw_relaxed, list) or not all(isinstance(x, str) for x in raw_relaxed):
        raise ApiError(422, "INVALID_REQUEST", "relaxedAssumptions must be an array of strings.")
    relaxed_assumptions = [x.strip() for x in raw_relaxed if x.strip()]

    try:
        sim_req = ParetoSimulateRequest(
            weeklyAvailableMinutes=weekly_minutes,
            deadlineShiftDays=deadline_shift,
            dailyCapMinutes=daily_cap,
            applyCognitiveCalibration=apply_calibration,
            relaxedAssumptions=relaxed_assumptions,
        )
    except ValidationError as exc:
        raise ApiError(422, "INVALID_REQUEST", f"Invalid simulation parameters: {exc.errors()[0]['msg']}") from exc

    # Close read-only DB session before running bounded CP-SAT solve.
    with session_scope(session_factory) as session:
        goal = _load_owned_goal(session, goal_public_id, user.id)
        sim_input = _build_sim_goal_input(session, goal, user)

    sim_response = run_pareto_simulation(sim_input, sim_req)
    output: dict[str, Any] = sim_response.model_dump(mode="json")
    output["selectedVariantKey"] = variant_key
    output["proposalCreated"] = False
    output["proposalId"] = None
    output["proposalStatus"] = None

    if create_proposal:
        chosen_variant = next(
            (v for v in output.get("variants", []) if v.get("key") == variant_key),
            None,
        )
        if chosen_variant is None:
            output["proposalSkippedReason"] = (
                "SOLVER_INFEASIBLE"
                if sim_response.solverStatus == "INFEASIBLE"
                else "VARIANT_NOT_AVAILABLE"
            )
        else:
            with session_scope(session_factory) as session:
                goal = _load_owned_goal(session, goal_public_id, user.id)
                proposal_id, updated_count = _stage_simulation_proposal(
                    session,
                    goal=goal,
                    user=user,
                    variant_key=variant_key,
                    variant_tasks=chosen_variant.get("tasks", []),
                    summary=summary,
                    relaxed_assumptions=relaxed_assumptions,
                    optimism_ratio=sim_response.optimismRatio,
                    apply_calibration=apply_calibration,
                    executor_owner=executor_owner,
                )
            output["proposalCreated"] = True
            output["proposalId"] = proposal_id
            output["proposalStatus"] = "PENDING_REVIEW"
            output["proposalChangedTaskCount"] = updated_count

    return output


def _tool_create_friction_break_proposal(
    session: Session,
    user: User,
    args: dict[str, Any],
    *,
    executor_owner: str | None = None,
) -> dict[str, Any]:
    _reject_unknown_args(args, {"taskId", "reason"})
    task_public_id = _require_non_empty_str(args, "taskId", max_length=64)
    reason = _require_optional_str(args, "reason", max_length=1000)

    result = break_task_friction(
        session,
        task_public_id=task_public_id,
        user_id=user.id,
        reason=reason,
        create_proposal=True,
        executor_owner=executor_owner,
        commit=True,
    )
    payload = result.model_dump(mode="json")
    payload["proposalStatus"] = "PENDING_REVIEW"
    return payload


# ---------------------------------------------------------------------------
# JSON-RPC 2.0 Dispatcher
# ---------------------------------------------------------------------------


def dispatch_mcp_jsonrpc(
    payload: Any,
    *,
    session_factory: sessionmaker[Session],
    user: User,
    executor_owner: str | None = None,
) -> dict[str, Any]:
    """Execute one MCP JSON-RPC 2.0 request strictly scoped to ``user``."""
    if not isinstance(payload, dict):
        return jsonrpc_error(
            None,
            JSONRPC_INVALID_REQUEST,
            "Invalid Request: JSON-RPC payload must be a JSON object.",
        )

    req_id = payload.get("id")
    if req_id is not None and (
        isinstance(req_id, bool) or not isinstance(req_id, (int, str))
    ):
        return jsonrpc_error(
            None,
            JSONRPC_INVALID_REQUEST,
            "Invalid Request: 'id' must be a string, integer, or null.",
        )

    if payload.get("jsonrpc") != "2.0":
        return jsonrpc_error(
            req_id,
            JSONRPC_INVALID_REQUEST,
            "Invalid Request: 'jsonrpc' must be '2.0'.",
        )

    method = payload.get("method")
    if not isinstance(method, str) or not method.strip():
        return jsonrpc_error(
            req_id,
            JSONRPC_INVALID_REQUEST,
            "Invalid Request: 'method' must be a non-empty string.",
        )

    raw_params = payload.get("params")
    if raw_params is None:
        params: dict[str, Any] = {}
    elif isinstance(raw_params, dict):
        params = raw_params
    else:
        return jsonrpc_error(
            req_id,
            JSONRPC_INVALID_PARAMS,
            "Invalid params: 'params' must be a JSON object.",
        )

    # 1. Handshake & lifecycle methods
    if method == "initialize":
        requested_version = params.get("protocolVersion")
        negotiated_version = (
            requested_version
            if isinstance(requested_version, str)
            and requested_version in SUPPORTED_MCP_PROTOCOL_VERSIONS
            else MCP_PROTOCOL_VERSION
        )
        return jsonrpc_result(
            req_id,
            {
                "protocolVersion": negotiated_version,
                "capabilities": {
                    "tools": {"listChanged": False},
                },
                "serverInfo": {
                    "name": MCP_SERVER_NAME,
                    "version": MCP_SERVER_VERSION,
                },
                "instructions": (
                    "GoalRoute Personal Execution OS MCP Server. Read-only tools inspect live "
                    "state; write-capable tools ONLY stage PENDING_REVIEW Proposals and never "
                    "bypass Confirm Apply."
                ),
            },
        )

    if method == "ping" or method.startswith("notifications/"):
        return jsonrpc_result(req_id, {})

    # 2. Tool discovery
    if method == "tools/list":
        return jsonrpc_result(
            req_id,
            {
                "tools": [spec.to_mcp_descriptor() for spec in MCP_TOOL_SPECS],
            },
        )

    # 3. Tool execution
    if method == "tools/call":
        tool_name = params.get("name")
        if not isinstance(tool_name, str) or not tool_name.strip():
            return jsonrpc_error(
                req_id,
                JSONRPC_INVALID_PARAMS,
                "Invalid params: 'name' must be a non-empty string.",
            )
        if tool_name not in MCP_TOOLS_BY_NAME:
            return jsonrpc_error(
                req_id,
                JSONRPC_INVALID_PARAMS,
                f"Unknown MCP tool: {tool_name}.",
            )

        raw_arguments = params.get("arguments")
        if raw_arguments is None:
            arguments: dict[str, Any] = {}
        elif isinstance(raw_arguments, dict):
            arguments = raw_arguments
        else:
            return jsonrpc_error(
                req_id,
                JSONRPC_INVALID_PARAMS,
                "Invalid params: 'arguments' must be a JSON object.",
            )

        try:
            if tool_name == "simulate_replan":
                tool_data = _tool_simulate_replan(
                    session_factory,
                    user,
                    arguments,
                    executor_owner=executor_owner,
                )
            else:
                with session_scope(session_factory) as session:
                    if tool_name == "get_today_focus":
                        tool_data = _tool_get_today_focus(session, user, arguments)
                    elif tool_name == "get_cognitive_profile":
                        tool_data = _tool_get_cognitive_profile(session, user, arguments)
                    elif tool_name == "list_patrol_alerts":
                        tool_data = _tool_list_patrol_alerts(session, user, arguments)
                    elif tool_name == "create_friction_break_proposal":
                        tool_data = _tool_create_friction_break_proposal(
                            session,
                            user,
                            arguments,
                            executor_owner=executor_owner,
                        )
                    else:  # pragma: no cover - guarded by MCP_TOOLS_BY_NAME
                        return jsonrpc_error(
                            req_id,
                            JSONRPC_INVALID_PARAMS,
                            f"Unknown MCP tool: {tool_name}.",
                        )
        except ApiError as exc:
            return jsonrpc_result(
                req_id,
                _mcp_tool_result(
                    {
                        "error": {
                            "code": exc.code,
                            "statusCode": exc.status_code,
                            "message": exc.message,
                        }
                    },
                    is_error=True,
                ),
            )

        return jsonrpc_result(req_id, _mcp_tool_result(tool_data, is_error=False))

    return jsonrpc_error(
        req_id,
        JSONRPC_METHOD_NOT_FOUND,
        f"Method not found: {method}.",
    )


__all__ = [
    "A2A_AGENT_NAME",
    "A2A_AGENT_VERSION",
    "A2A_PROTOCOL_VERSION",
    "JSONRPC_INTERNAL_ERROR",
    "JSONRPC_INVALID_PARAMS",
    "JSONRPC_INVALID_REQUEST",
    "JSONRPC_METHOD_NOT_FOUND",
    "JSONRPC_PARSE_ERROR",
    "MCP_PROTOCOL_VERSION",
    "MCP_SERVER_NAME",
    "MCP_SERVER_VERSION",
    "MCP_TOKEN_PLACEHOLDER",
    "MCP_TOOLS_BY_NAME",
    "MCP_TOOL_SPECS",
    "McpToolSpec",
    "SUPPORTED_MCP_PROTOCOL_VERSIONS",
    "build_a2a_agent_card",
    "build_mcp_manifest",
    "dispatch_mcp_jsonrpc",
    "jsonrpc_error",
    "jsonrpc_result",
]
