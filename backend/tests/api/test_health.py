"""Health routes for the ALLOW shell. No database is required."""

from collections.abc import Iterable
from pathlib import Path

from fastapi.testclient import TestClient

from app.models import Base

BACKEND_ROOT = Path(__file__).resolve().parents[2]
_DOC_PATHS = {"/openapi.json", "/docs", "/docs/oauth2-redirect", "/redoc"}
ALLOWED_OPENAPI_PATHS = {"/health", "/api/v1/health", "/api/v1/ready"}
FORBIDDEN_SEGMENTS = (
    "auth",
    "goals",
    "tasks",
    "planning",
    "proposals",
    "confirm",
    "execution",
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
            starlette_route = getattr(candidate, "starlette_route", None)
            methods = getattr(starlette_route, "methods", None)
            if methods is not None:
                assert set(methods) <= {"GET", "HEAD"}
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


def test_openapi_lists_only_health_and_ready(client: TestClient) -> None:
    schema = client.app.openapi()
    paths = set(schema["paths"])
    assert paths == ALLOWED_OPENAPI_PATHS
    for path in paths:
        assert set(schema["paths"][path]) == {"get"}
        lowered = path.lower()
        for segment in FORBIDDEN_SEGMENTS:
            assert segment not in lowered

    mounted = _mounted_paths(client.app.routes)
    assert mounted == ALLOWED_OPENAPI_PATHS


def test_block_paths_are_absent(client: TestClient) -> None:
    for path in (
        "/api/v1/auth/login",
        "/api/v1/goals",
        "/api/v1/tasks/task-1",
        "/api/v1/planning-attempts",
        "/api/v1/proposals/proposal-1/confirm",
    ):
        response = client.post(path)
        assert response.status_code == 404


def test_route_modules_follow_the_allow_list() -> None:
    route_files = sorted(path.name for path in (BACKEND_ROOT / "app" / "api" / "routes").glob("*.py"))
    assert route_files == ["__init__.py", "health.py"]


def test_business_schema_is_mapped_with_two_revisions() -> None:
    # The local development gate opened on 2026-11-03 (D-2026-11-03-10).
    assert set(Base.metadata.tables) == {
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
    }
    # I-05: attempts and proposals must not reference each other.
    assert "proposal_id" not in Base.metadata.tables["planning_attempts"].columns
    versions = sorted(path.name for path in (BACKEND_ROOT / "alembic" / "versions").glob("*.py"))
    assert versions == ["0001_baseline.py", "0002_business_schema.py"]
