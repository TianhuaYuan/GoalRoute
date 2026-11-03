"""Register the local development route table.

Health/readiness, auth (register/login/logout/me/csrf) and goal create/list/
read are mounted (D-2026-11-03-10). Tasks, planning attempts, proposals,
execution logs and confirm stay unregistered: no 501 stubs.
"""

from fastapi import FastAPI

from app.api.routes.auth import router as auth_router
from app.api.routes.goals import router as goals_router
from app.api.routes.health import root_router, v1_router


def register_routes(app: FastAPI) -> None:
    app.include_router(root_router)
    app.include_router(v1_router, prefix="/api/v1")
    app.include_router(auth_router, prefix="/api/v1")
    app.include_router(goals_router, prefix="/api/v1")
