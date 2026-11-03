"""Register the ALLOW route table.

Only health and readiness are mounted. Auth, goals, tasks, planning,
proposals, and confirm are not imported and not registered.
"""

from fastapi import FastAPI

from app.api.routes.health import root_router, v1_router


def register_routes(app: FastAPI) -> None:
    app.include_router(root_router)
    app.include_router(v1_router, prefix="/api/v1")
