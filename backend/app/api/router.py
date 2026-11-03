"""Register the local development route table.

Health/readiness, auth, goals, planning attempts, proposals and confirm are
mounted (D-2026-11-03-10). Task and execution-log routes stay unregistered:
no 501 stubs.
"""

from fastapi import FastAPI

from app.api.routes.auth import router as auth_router
from app.api.routes.confirm import router as confirm_router
from app.api.routes.goals import router as goals_router
from app.api.routes.health import root_router, v1_router
from app.api.routes.planning import router as planning_router
from app.api.routes.proposals import router as proposals_router


def register_routes(app: FastAPI) -> None:
    app.include_router(root_router)
    app.include_router(v1_router, prefix="/api/v1")
    app.include_router(auth_router, prefix="/api/v1")
    app.include_router(goals_router, prefix="/api/v1")
    app.include_router(planning_router, prefix="/api/v1")
    app.include_router(proposals_router, prefix="/api/v1")
    app.include_router(confirm_router, prefix="/api/v1")
