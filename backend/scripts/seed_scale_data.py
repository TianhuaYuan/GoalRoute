"""Seed and clean a throwaway 1k-task scale dataset (performance evidence).

The script registers a ``perf-scale-<uuid>`` user through the real API, then
inserts one goal with many stages/tasks/execution logs directly through the
same SQLAlchemy models used by the backend. Direct inserts are intentional:
creating 1k tasks through confirm apply would take hundreds of planning cycles
and would not measure the read projections under test.

Every row belongs to the throwaway user. ``--cleanup --email`` removes that
user and all dependent rows in foreign-key order; no other user's data is
touched and no table is truncated.

Usage:
    python scripts/seed_scale_data.py --tasks 1000 --stages 20 --logs 1000
    python scripts/seed_scale_data.py --cleanup --email perf-scale-...@example.com
"""

from __future__ import annotations

import argparse
import asyncio
import json
import uuid
from datetime import UTC, date, datetime, timedelta

import httpx
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.entities import ExecutionLog, Goal, Stage, Task, User

PASSWORD = "PerfPass123!"
CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"


def _headers(client: httpx.Client) -> dict[str, str]:
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


async def _register(base_url: str, email: str) -> None:
    async with httpx.AsyncClient(base_url=base_url, timeout=30.0) as client:
        response = await client.get("/api/v1/auth/csrf")
        response.raise_for_status()
        register = await client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": PASSWORD, "displayName": "Perf Scale"},
            headers=_headers(client),
        )
        register.raise_for_status()


def _seed(args, email: str) -> dict:
    engine = create_engine(Settings.from_env().database_url, pool_pre_ping=True)
    with Session(engine) as session:
        user = session.execute(
            select(User).where(func.lower(User.email) == email.lower())
        ).scalar_one()

        today = date.today()
        goal = Goal(
            user_id=user.id,
            title="Perf scale goal",
            description="Synthetic 1k-task dataset for read-projection timing.",
            category="learning",
            priority="NORMAL",
            due_date=today + timedelta(days=args.tasks),
            weekly_available_minutes=1200,
            completion_criteria="All planned tasks are reviewed.",
        )
        session.add(goal)
        session.flush()

        stages = [
            Stage(goal_id=goal.id, title=f"Stage {index + 1}", order_index=index + 1)
            for index in range(args.stages)
        ]
        session.add_all(stages)
        session.flush()

        statuses = ("TODO", "IN_PROGRESS", "BLOCKED")
        tasks = []
        for index in range(args.tasks):
            status = "COMPLETED" if index % 10 == 0 else statuses[index % 3]
            completed_at = datetime.now(UTC) if status == "COMPLETED" else None
            tasks.append(
                Task(
                    goal_id=goal.id,
                    stage_id=stages[index % len(stages)].id,
                    title=f"Scale task {index + 1}",
                    status=status,
                    due_date=today + timedelta(days=index + 1),
                    priority="NORMAL",
                    planned_minutes=30,
                    completion_criteria="Complete the planned practice.",
                    completed_at=completed_at,
                )
            )
        session.add_all(tasks)
        session.flush()

        logs = []
        for index in range(min(args.logs, len(tasks))):
            task = tasks[index]
            logs.append(
                ExecutionLog(
                    user_id=user.id,
                    goal_id=goal.id,
                    task_id=task.id,
                    actual_minutes=30,
                    content=f"Scale log {index + 1}",
                    recorded_at=datetime.now(UTC) - timedelta(minutes=index),
                )
            )
        session.add_all(logs)
        session.commit()

        result = {
            "email": email,
            "userId": user.id,
            "goalInternalId": goal.id,
            "goalPublicId": goal.public_id,
            "taskInternalId": tasks[0].id,
            "taskPublicId": tasks[0].public_id,
            "stages": len(stages),
            "tasks": len(tasks),
            "logs": len(logs),
        }
    engine.dispose()
    return result


def _cleanup(email: str) -> dict:
    engine = create_engine(Settings.from_env().database_url, pool_pre_ping=True)
    counts: dict[str, int] = {}
    with Session(engine) as session:
        user_id = session.execute(
            select(User.id).where(func.lower(User.email) == email.lower())
        ).scalar_one_or_none()
        if user_id is None:
            return {"email": email, "deleted": counts, "found": False}

        statements = {
            "goal_audits": "DELETE FROM goal_audits WHERE user_id = :uid",
            "confirmation_executions": (
                "DELETE FROM confirmation_executions WHERE user_id = :uid"
            ),
            "proposals": "DELETE FROM proposals WHERE user_id = :uid",
            "planning_attempts": "DELETE FROM planning_attempts WHERE user_id = :uid",
            "execution_logs": "DELETE FROM execution_logs WHERE user_id = :uid",
            "tasks": (
                "DELETE FROM tasks WHERE goal_id IN "
                "(SELECT id FROM goals WHERE user_id = :uid)"
            ),
            "stages": (
                "DELETE FROM stages WHERE goal_id IN "
                "(SELECT id FROM goals WHERE user_id = :uid)"
            ),
            "goals": "DELETE FROM goals WHERE user_id = :uid",
            "auth_sessions": "DELETE FROM auth_sessions WHERE user_id = :uid",
            "users": "DELETE FROM users WHERE id = :uid",
        }
        for name, statement in statements.items():
            result = session.execute(text(statement), {"uid": user_id})
            counts[name] = result.rowcount or 0
        session.commit()
    engine.dispose()
    return {"email": email, "deleted": counts, "found": True}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--tasks", type=int, default=1000)
    parser.add_argument("--stages", type=int, default=20)
    parser.add_argument("--logs", type=int, default=1000)
    parser.add_argument("--email", default=None)
    parser.add_argument("--cleanup", action="store_true")
    parser.add_argument("--out", default="/tmp/perf-seed.json")
    args = parser.parse_args()

    if args.cleanup:
        if not args.email:
            print("--cleanup requires --email", flush=True)
            return 2
        payload = _cleanup(args.email)
    else:
        email = args.email or f"perf-scale-{uuid.uuid4().hex}@example.com"
        asyncio.run(_register(args.base_url, email))
        payload = _seed(args, email)

    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
    print(json.dumps(payload, ensure_ascii=False))
    print(f"json={args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
