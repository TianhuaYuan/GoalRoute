"""The generated OpenAPI surface must match the documented route table.

The expected set mirrors `docs/design/14-接口契约总表.md` §14.1. Adding, removing
or renaming a registered route therefore fails this test until the document
(and this list) are updated together, which keeps the contract check honest.
"""

from __future__ import annotations

from fastapi.testclient import TestClient

EXPECTED_OPERATIONS: set[tuple[str, str]] = {
    # Liveness / readiness
    ("GET", "/health"),
    ("GET", "/api/v1/health"),
    ("GET", "/api/v1/ready"),
    # Auth (U-13)
    ("GET", "/api/v1/auth/csrf"),
    ("POST", "/api/v1/auth/register"),
    ("POST", "/api/v1/auth/login"),
    ("POST", "/api/v1/auth/logout"),
    ("GET", "/api/v1/auth/me"),
    # Goals
    ("GET", "/api/v1/goals"),
    ("POST", "/api/v1/goals"),
    ("GET", "/api/v1/goals/{goalId}"),
    ("PATCH", "/api/v1/goals/{goalId}"),
    ("GET", "/api/v1/goals/{goalId}/stats"),
    ("GET", "/api/v1/goals/{goalId}/calendar"),
    ("GET", "/api/v1/goals/{goalId}/proposals"),
    ("GET", "/api/v1/goals/{goalId}/audits"),
    # Planning attempts
    ("POST", "/api/v1/goals/{goalId}/planning-attempts"),
    ("GET", "/api/v1/goals/{goalId}/planning-attempts"),
    ("GET", "/api/v1/goals/{goalId}/planning-attempts/{attemptId}"),
    ("GET", "/api/v1/goals/{goalId}/planning-attempts/{attemptId}/trace"),
    ("POST", "/api/v1/goals/{goalId}/planning-attempts/{attemptId}/cancel"),
    # Proposals and confirm
    ("GET", "/api/v1/proposals/{proposalId}"),
    ("PUT", "/api/v1/proposals/{proposalId}"),
    ("POST", "/api/v1/proposals/{proposalId}/reject"),
    ("POST", "/api/v1/proposals/{proposalId}/confirm"),
    ("GET", "/api/v1/proposals/{proposalId}/confirmation"),
    ("GET", "/api/v1/proposals/{proposalId}/confirmations/{confirmationId}"),
    # Tasks and execution logs
    ("PATCH", "/api/v1/tasks/{taskId}"),
    ("GET", "/api/v1/tasks/{taskId}/execution-logs"),
    ("POST", "/api/v1/tasks/{taskId}/execution-logs"),
    ("PATCH", "/api/v1/tasks/{taskId}/execution-logs/{logId}"),
    ("GET", "/api/v1/execution-logs"),
    ("POST", "/api/v1/webhooks/ingest"),
    # Planning quality (copied OKR rules; read-only evaluation)
    ("GET", "/api/v1/planning-quality/tools"),
    ("GET", "/api/v1/planning-quality/infer"),
    ("POST", "/api/v1/planning-quality/okr/check"),
    # Local-only diagnostics (D-2026-11-04-13/-15)
    ("GET", "/api/v1/diagnostics/errors"),
    ("GET", "/api/v1/diagnostics/metrics"),
    # Demo data (local-only, DEMO_DATA_ENABLED, default off)
    ("POST", "/api/v1/demo/seed"),
    ("POST", "/api/v1/demo/reset"),
    # Agent sessions (R12, D-2026-11-04-46)
    ("GET", "/api/v1/assistant/observations"),
    ("POST", "/api/v1/assistant/goal-draft"),
    ("GET", "/api/v1/assistant/preferences"),
    ("PUT", "/api/v1/assistant/preferences"),
    ("POST", "/api/v1/agent-sessions"),
    ("GET", "/api/v1/agent-sessions"),
    ("GET", "/api/v1/agent-sessions/{sessionId}"),
    ("PATCH", "/api/v1/agent-sessions/{sessionId}"),
    ("POST", "/api/v1/agent-sessions/{sessionId}/messages"),
    ("POST", "/api/v1/agent-sessions/{sessionId}/messages/{messageId}/reply"),
    # Runtime model settings (hot-reloadable provider configuration)
    ("GET", "/api/v1/model-settings"),
    ("PUT", "/api/v1/model-settings"),
    ("POST", "/api/v1/model-settings/test-connection"),
    # GoalRoute 2.0 B1: Pareto/MUS simulation & 5-min friction breaker
    ("POST", "/api/v1/goals/{goalId}/simulate-pareto"),
    ("POST", "/api/v1/goals/{goalId}/proposals/from-simulation"),
    ("POST", "/api/v1/tasks/{taskId}/friction-break"),
    # GoalRoute 2.0 B2: Global calendar, timeline/rebase, cognitive twin, patrol, memory
    ("GET", "/api/v1/calendar/global"),
    ("GET", "/api/v1/goals/{goalId}/timeline"),
    ("GET", "/api/v1/goals/{goalId}/timeline/{revision}"),
    ("POST", "/api/v1/goals/{goalId}/timeline/{revision}/rollback-proposal"),
    ("GET", "/api/v1/proposals/{proposalId}/rebase-preview"),
    ("GET", "/api/v1/assistant/cognitive-profile"),
    ("GET", "/api/v1/assistant/patrol/alerts"),
    ("POST", "/api/v1/assistant/patrol/run"),
    ("POST", "/api/v1/assistant/patrol/alerts/{alertId}/dismiss"),
    ("GET", "/api/v1/memory/graph"),
    ("POST", "/api/v1/memory/events"),
    ("DELETE", "/api/v1/memory/events/{eventId}"),
    # GoalRoute 2.0 B3: WeChat channel, GRTP telemetry inbox, SM-2 review
    ("GET", "/api/v1/channels/wechat/status"),
    ("POST", "/api/v1/channels/wechat/bind-code"),
    ("POST", "/api/v1/channels/wechat/simulate"),
    ("POST", "/api/v1/telemetry/ingest"),
    ("POST", "/api/v1/telemetry/simulate-sample"),
    ("GET", "/api/v1/telemetry/pending"),
    ("POST", "/api/v1/telemetry/pending/{recordId}/confirm"),
    ("GET", "/api/v1/learning/review-cards/due"),
    ("POST", "/api/v1/learning/review-cards"),
    ("POST", "/api/v1/learning/review-cards/{cardId}/grade"),
    # GoalRoute 3.0 Round 3: Dream/Skills (B2), MCP/A2A/Heartbeat (B3), Benchmark (B4), Connectors/Export (B5)
    ("GET", "/.well-known/agent.json"),
    ("POST", "/mcp"),
    ("POST", "/api/v1/assistant/dream-consolidate"),
    ("GET", "/api/v1/assistant/skills"),
    ("PATCH", "/api/v1/assistant/skills/{skillId}"),
    ("DELETE", "/api/v1/assistant/skills/{skillId}"),
    ("GET", "/api/v1/integrations/mcp/manifest"),
    ("POST", "/api/v1/channels/heartbeat/dispatch"),
    ("POST", "/api/v1/benchmark/run-ab"),
    ("POST", "/api/v1/benchmark/voice-capture"),
    ("POST", "/api/v1/connectors/github/pull"),
    ("GET", "/api/v1/export/calendar.ics"),
    ("GET", "/api/v1/export/weekly-brief"),
    # GoalRoute 4.0: Missions, Routines, Multi-Goal Export, Open MCP/PAT/Mobile,
    # Knowledge Dojo, 4-Expert Council, China Connectors, Vault/Holidays, RPG/Audio, Blueprints/Journal, Portability
    ("POST", "/api/v1/agent/missions"),
    ("GET", "/api/v1/agent/routines"),
    ("PATCH", "/api/v1/agent/routines/{routineId}"),
    ("POST", "/api/v1/agent/routines/{routineId}/run"),
    ("GET", "/api/v1/audio/ambient-presets"),
    ("GET", "/api/v1/audio/ambient-wav"),
    ("POST", "/api/v1/audio/podcast-export"),
    ("GET", "/api/v1/blueprints"),
    ("GET", "/api/v1/blueprints/{slug}"),
    ("POST", "/api/v1/blueprints/{slug}/install"),
    ("GET", "/api/v1/calendar/china-holidays"),
    ("POST", "/api/v1/channels/push/test"),
    ("POST", "/api/v1/connectors/gitee/pull"),
    ("POST", "/api/v1/connectors/leetcode-cn/pull"),
    ("POST", "/api/v1/council/deliberate"),
    ("POST", "/api/v1/council/to-proposal"),
    ("POST", "/api/v1/dojo/goals/{goalId}/ask"),
    ("POST", "/api/v1/dojo/goals/{goalId}/synthesize"),
    ("POST", "/api/v1/dojo/quiz/save-sm2"),
    ("GET", "/api/v1/export/upcoming-schedule"),
    ("POST", "/api/v1/importers/bilibili/parse"),
    ("POST", "/api/v1/importers/url-clip"),
    ("GET", "/api/v1/integrations/china-presets"),
    ("GET", "/api/v1/integrations/mcp/servers"),
    ("POST", "/api/v1/integrations/mcp/servers"),
    ("PATCH", "/api/v1/integrations/mcp/servers/{serverId}"),
    ("DELETE", "/api/v1/integrations/mcp/servers/{serverId}"),
    ("POST", "/api/v1/integrations/mcp/servers/{serverId}/call"),
    ("POST", "/api/v1/integrations/mcp/servers/{serverId}/discover"),
    ("POST", "/api/v1/integrations/mobile/quick-capture"),
    ("GET", "/api/v1/integrations/tokens"),
    ("POST", "/api/v1/integrations/tokens"),
    ("DELETE", "/api/v1/integrations/tokens/{tokenId}"),
    ("POST", "/api/v1/journal/checkin"),
    ("GET", "/api/v1/journal/entries"),
    ("GET", "/api/v1/journal/mood-correlation"),
    ("GET", "/api/v1/portability/backup.json"),
    ("POST", "/api/v1/portability/import-csv"),
    ("GET", "/api/v1/portability/system-audit"),
    ("POST", "/api/v1/portability/verify-backup"),
    ("GET", "/api/v1/rpg/profile"),
    ("GET", "/api/v1/rpg/weekly-chronicle"),
    ("GET", "/api/v1/vault/automation-blueprints"),
    ("GET", "/api/v1/vault/export/obsidian"),
    ("POST", "/api/v1/vault/flomo/push"),
    ("POST", "/api/v1/vault/import-document"),
}


def _operations(spec: dict) -> set[tuple[str, str]]:
    return {
        (method.upper(), path)
        for path, item in spec["paths"].items()
        for method in item
        if method in {"get", "post", "put", "patch", "delete", "head", "options"}
    }


def test_openapi_matches_documented_route_table(client: TestClient) -> None:
    response = client.get("/openapi.json")
    assert response.status_code == 200
    spec = response.json()

    actual = _operations(spec)
    assert actual == EXPECTED_OPERATIONS, {
        "missing_from_code": sorted(EXPECTED_OPERATIONS - actual),
        "missing_from_docs": sorted(actual - EXPECTED_OPERATIONS),
    }


def test_openapi_operations_have_unique_ids(client: TestClient) -> None:
    spec = client.get("/openapi.json").json()
    operation_ids = [
        item[method].get("operationId")
        for item in spec["paths"].values()
        for method in item
        if method in {"get", "post", "put", "patch", "delete"}
    ]
    assert all(operation_ids), "Every operation must expose an operationId."
    assert len(operation_ids) == len(set(operation_ids)), "operationIds must be unique."
