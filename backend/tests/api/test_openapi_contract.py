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
