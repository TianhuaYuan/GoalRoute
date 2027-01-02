"""Route-surface, health and schema assertions for the local development shell."""

from collections.abc import Iterable
from pathlib import Path

from fastapi.testclient import TestClient

from app.models import Base

BACKEND_ROOT = Path(__file__).resolve().parents[2]
_DOC_PATHS = {"/openapi.json", "/docs", "/docs/oauth2-redirect", "/redoc"}

ALLOWED_OPENAPI_PATHS = {
    "/health",
    "/.well-known/agent.json",
    "/mcp",
    "/api/v1/health",
    "/api/v1/ready",
    "/api/v1/auth/csrf",
    "/api/v1/auth/register",
    "/api/v1/auth/login",
    "/api/v1/auth/logout",
    "/api/v1/auth/me",
    "/api/v1/goals",
    "/api/v1/goals/{goalId}",
    "/api/v1/goals/{goalId}/stats",
    "/api/v1/goals/{goalId}/calendar",
    "/api/v1/goals/{goalId}/proposals",
    "/api/v1/goals/{goalId}/audits",
    "/api/v1/goals/{goalId}/planning-attempts",
    "/api/v1/goals/{goalId}/planning-attempts/{attemptId}",
    "/api/v1/goals/{goalId}/planning-attempts/{attemptId}/trace",
    "/api/v1/goals/{goalId}/planning-attempts/{attemptId}/cancel",
    "/api/v1/proposals/{proposalId}",
    "/api/v1/proposals/{proposalId}/reject",
    "/api/v1/proposals/{proposalId}/confirm",
    "/api/v1/proposals/{proposalId}/confirmation",
    "/api/v1/proposals/{proposalId}/confirmations/{confirmationId}",
    "/api/v1/tasks/{taskId}",
    "/api/v1/tasks/{taskId}/execution-logs",
    "/api/v1/tasks/{taskId}/execution-logs/{logId}",
    "/api/v1/execution-logs",
    "/api/v1/diagnostics/errors",
    "/api/v1/diagnostics/metrics",
    "/api/v1/demo/seed",
    "/api/v1/demo/reset",
    "/api/v1/agent-sessions",
    "/api/v1/agent-sessions/{sessionId}",
    "/api/v1/agent-sessions/{sessionId}/messages",
    "/api/v1/agent-sessions/{sessionId}/messages/{messageId}/reply",
    "/api/v1/assistant/observations",
    "/api/v1/assistant/goal-draft",
    "/api/v1/assistant/preferences",
    "/api/v1/assistant/cognitive-profile",
    "/api/v1/assistant/patrol/alerts",
    "/api/v1/assistant/patrol/alerts/{alertId}/dismiss",
    "/api/v1/assistant/patrol/run",
    "/api/v1/assistant/dream-consolidate",
    "/api/v1/assistant/skills",
    "/api/v1/assistant/skills/{skillId}",
    "/api/v1/benchmark/run-ab",
    "/api/v1/benchmark/voice-capture",
    "/api/v1/calendar/global",
    "/api/v1/channels/heartbeat/dispatch",
    "/api/v1/channels/wechat/bind-code",
    "/api/v1/channels/wechat/simulate",
    "/api/v1/channels/wechat/status",
    "/api/v1/connectors/github/pull",
    "/api/v1/export/calendar.ics",
    "/api/v1/export/weekly-brief",
    "/api/v1/integrations/mcp/manifest",
    "/api/v1/goals/{goalId}/proposals/from-simulation",
    "/api/v1/goals/{goalId}/simulate-pareto",
    "/api/v1/goals/{goalId}/timeline",
    "/api/v1/goals/{goalId}/timeline/{revision}",
    "/api/v1/goals/{goalId}/timeline/{revision}/rollback-proposal",
    "/api/v1/learning/review-cards",
    "/api/v1/learning/review-cards/due",
    "/api/v1/learning/review-cards/{cardId}/grade",
    "/api/v1/memory/events",
    "/api/v1/memory/events/{eventId}",
    "/api/v1/memory/graph",
    "/api/v1/proposals/{proposalId}/rebase-preview",
    "/api/v1/tasks/{taskId}/friction-break",
    "/api/v1/telemetry/ingest",
    "/api/v1/telemetry/pending",
    "/api/v1/telemetry/pending/{recordId}/confirm",
    "/api/v1/telemetry/simulate-sample",
    "/api/v1/planning-quality/tools",
    "/api/v1/planning-quality/infer",
    "/api/v1/planning-quality/okr/check",
    "/api/v1/webhooks/ingest",
    "/api/v1/model-settings",
    "/api/v1/model-settings/test-connection",
}

EXPECTED_METHODS = {
    "/health": {"get"},
    "/.well-known/agent.json": {"get"},
    "/mcp": {"post"},
    "/api/v1/health": {"get"},
    "/api/v1/ready": {"get"},
    "/api/v1/auth/csrf": {"get"},
    "/api/v1/auth/register": {"post"},
    "/api/v1/auth/login": {"post"},
    "/api/v1/auth/logout": {"post"},
    "/api/v1/auth/me": {"get"},
    "/api/v1/goals": {"get", "post"},
    "/api/v1/goals/{goalId}": {"get", "patch"},
    "/api/v1/goals/{goalId}/stats": {"get"},
    "/api/v1/goals/{goalId}/calendar": {"get"},
    "/api/v1/goals/{goalId}/proposals": {"get"},
    "/api/v1/goals/{goalId}/audits": {"get"},
    "/api/v1/goals/{goalId}/planning-attempts": {"get", "post"},
    "/api/v1/goals/{goalId}/planning-attempts/{attemptId}": {"get"},
    "/api/v1/goals/{goalId}/planning-attempts/{attemptId}/trace": {"get"},
    "/api/v1/goals/{goalId}/planning-attempts/{attemptId}/cancel": {"post"},
    "/api/v1/proposals/{proposalId}": {"get", "put"},
    "/api/v1/proposals/{proposalId}/reject": {"post"},
    "/api/v1/proposals/{proposalId}/confirm": {"post"},
    "/api/v1/proposals/{proposalId}/confirmation": {"get"},
    "/api/v1/proposals/{proposalId}/confirmations/{confirmationId}": {"get"},
    "/api/v1/tasks/{taskId}": {"patch"},
    "/api/v1/tasks/{taskId}/execution-logs": {"get", "post"},
    "/api/v1/tasks/{taskId}/execution-logs/{logId}": {"patch"},
    "/api/v1/execution-logs": {"get"},
    "/api/v1/diagnostics/errors": {"get"},
    "/api/v1/diagnostics/metrics": {"get"},
    "/api/v1/demo/seed": {"post"},
    "/api/v1/demo/reset": {"post"},
    "/api/v1/agent-sessions": {"get", "post"},
    "/api/v1/agent-sessions/{sessionId}": {"get", "patch"},
    "/api/v1/agent-sessions/{sessionId}/messages": {"post"},
    "/api/v1/agent-sessions/{sessionId}/messages/{messageId}/reply": {"post"},
    "/api/v1/assistant/observations": {"get"},
    "/api/v1/assistant/goal-draft": {"post"},
    "/api/v1/assistant/preferences": {"get", "put"},
    "/api/v1/assistant/cognitive-profile": {"get"},
    "/api/v1/assistant/patrol/alerts": {"get"},
    "/api/v1/assistant/patrol/alerts/{alertId}/dismiss": {"post"},
    "/api/v1/assistant/patrol/run": {"post"},
    "/api/v1/assistant/dream-consolidate": {"post"},
    "/api/v1/assistant/skills": {"get"},
    "/api/v1/assistant/skills/{skillId}": {"delete", "patch"},
    "/api/v1/benchmark/run-ab": {"post"},
    "/api/v1/benchmark/voice-capture": {"post"},
    "/api/v1/calendar/global": {"get"},
    "/api/v1/channels/heartbeat/dispatch": {"post"},
    "/api/v1/channels/wechat/bind-code": {"post"},
    "/api/v1/channels/wechat/simulate": {"post"},
    "/api/v1/channels/wechat/status": {"get"},
    "/api/v1/connectors/github/pull": {"post"},
    "/api/v1/export/calendar.ics": {"get"},
    "/api/v1/export/weekly-brief": {"get"},
    "/api/v1/integrations/mcp/manifest": {"get"},
    "/api/v1/goals/{goalId}/proposals/from-simulation": {"post"},
    "/api/v1/goals/{goalId}/simulate-pareto": {"post"},
    "/api/v1/goals/{goalId}/timeline": {"get"},
    "/api/v1/goals/{goalId}/timeline/{revision}": {"get"},
    "/api/v1/goals/{goalId}/timeline/{revision}/rollback-proposal": {"post"},
    "/api/v1/learning/review-cards": {"post"},
    "/api/v1/learning/review-cards/due": {"get"},
    "/api/v1/learning/review-cards/{cardId}/grade": {"post"},
    "/api/v1/memory/events": {"post"},
    "/api/v1/memory/events/{eventId}": {"delete"},
    "/api/v1/memory/graph": {"get"},
    "/api/v1/proposals/{proposalId}/rebase-preview": {"get"},
    "/api/v1/tasks/{taskId}/friction-break": {"post"},
    "/api/v1/telemetry/ingest": {"post"},
    "/api/v1/telemetry/pending": {"get"},
    "/api/v1/telemetry/pending/{recordId}/confirm": {"post"},
    "/api/v1/telemetry/simulate-sample": {"post"},
    "/api/v1/planning-quality/tools": {"get"},
    "/api/v1/planning-quality/infer": {"get"},
    "/api/v1/planning-quality/okr/check": {"post"},
    "/api/v1/model-settings": {"get", "put"},
    "/api/v1/model-settings/test-connection": {"post"},
}

# These business areas are not registered in this revision (no 501 stubs).
BLOCKED_PATHS = (
    "/api/v1/goals/goal-1/tasks",
    "/api/v1/goals/goal-1/stages",
    "/api/v1/goals/goal-1/execution-logs",
)


def _mounted_paths(routes: Iterable[object]) -> set[str]:
    found: set[str] = set()
    for route in routes:
        path = getattr(route, "path", None)
        if isinstance(path, str) and path not in _DOC_PATHS:
            found.add(path)
        candidates = getattr(route, "effective_candidates", None)
        if not callable(candidates):
            continue
        for candidate in candidates():
            candidate_path = getattr(candidate, "path", None)
            if isinstance(candidate_path, str):
                found.add(candidate_path)
    return found


def test_health_liveness(client: TestClient) -> None:
    for path in ("/health", "/api/v1/health"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}


def test_ready_unavailable_without_database(client: TestClient) -> None:
    response = client.get("/api/v1/ready")
    assert response.status_code == 503
    body = response.json()
    assert body["error"]["code"] == "NOT_READY"
    assert body["error"]["message"] == "Database is unavailable."
    assert "requestId" in body["error"]
    lowered = response.text.lower()
    assert "mysql" not in lowered
    assert "password" not in lowered
    assert "goalroute" not in lowered


def test_openapi_lists_auth_and_goals_but_no_confirm(client: TestClient) -> None:
    schema = client.app.openapi()
    paths = set(schema["paths"])
    assert paths == ALLOWED_OPENAPI_PATHS
    for path, methods in EXPECTED_METHODS.items():
        assert set(schema["paths"][path]) == methods

    mounted = _mounted_paths(client.app.routes)
    # WebSocket routes are mounted but never appear in the OpenAPI schema.
    assert mounted == ALLOWED_OPENAPI_PATHS | {"/api/v1/agent-sessions/{thread_id}/ws"}


def test_business_write_routes_are_not_registered(client: TestClient) -> None:
    for path in BLOCKED_PATHS:
        for method in ("get", "post", "put", "patch", "delete"):
            response = client.request(method.upper(), path)
            assert response.status_code == 404


def test_route_modules_follow_the_allow_list() -> None:
    route_files = sorted(path.name for path in (BACKEND_ROOT / "app" / "api" / "routes").glob("*.py"))
    assert route_files == [
        "__init__.py",
        "agent_sessions.py",
        "assistant.py",
        "auth.py",
        "benchmark.py",
        "calendar_global.py",
        "cognitive.py",
        "confirm.py",
        "connectors_export.py",
        "demo.py",
        "diagnostics.py",
        "execution_logs.py",
        "goals.py",
        "health.py",
        "learning_review.py",
        "mcp_a2a.py",
        "memory.py",
        "model_settings.py",
        "planning.py",
        "planning_quality.py",
        "proposals.py",
        "simulation.py",
        "skills_dream.py",
        "tasks.py",
        "telemetry.py",
        "timeline.py",
        "webhooks.py",
        "wechat.py",
    ]


def test_business_schema_is_mapped_with_all_revisions() -> None:
    # GoalRoute 3.0 schema: 15 core tables + 6 additive 2.0/3.0 tables (0012..0014).
    base_tables = {
        "users",
        "auth_sessions",
        "goals",
        "stages",
        "tasks",
        "execution_logs",
        "planning_attempts",
        "proposals",
        "confirmation_executions",
        "goal_audits",
        "planning_traces",
        "agent_sessions",
        "agent_messages",
        "model_settings",
        "model_settings_audits",
        "user_memory_items",
        "patrol_alerts",
        "personal_skills",
        "wechat_bindings",
        "pending_telemetry_records",
        "review_cards",
    }
    mapped = set(Base.metadata.tables)
    assert base_tables == mapped
    assert "completion_criteria" in Base.metadata.tables["goals"].columns
    # I-05: attempts and proposals must not reference each other.
    assert "proposal_id" not in Base.metadata.tables["planning_attempts"].columns
    versions = sorted(path.name for path in (BACKEND_ROOT / "alembic" / "versions").glob("*.py"))
    assert versions == [
        "0001_baseline.py",
        "0002_business_schema.py",
        "0003_goal_completion_criteria.py",
        "0004_execution_log_idempotency.py",
        "0005_planning_trace.py",
        "0006_agent_sessions.py",
        "0007_agent_message_idempotency.py",
        "0008_model_settings.py",
        "0009_model_settings_audit.py",
        "0010_assistant_preferences.py",
        "0011_session_create_idempotency.py",
        "0012_agent_memory_and_patrol.py",
        "0013_wechat_telemetry_sm2.py",
        "0014_personal_skills_and_dream.py",
    ]
