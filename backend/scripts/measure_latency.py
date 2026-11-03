"""Measure real HTTP latency of the core endpoints against a running backend.

This is a local baseline only: it talks to the real API and the real PostgreSQL
database in Docker, creates a throwaway user plus goals, and never touches
another user's rows. It does NOT clean up by itself (there is no delete-user
endpoint); the operator removes the `perf-` user afterwards, as documented in
the evidence package.

Usage (inside the backend container):
    docker compose exec -T backend python scripts/measure_latency.py
    docker compose exec -T backend python scripts/measure_latency.py --out /tmp/perf.json

Method:
- each sample is one synchronous request measured with time.perf_counter()
- samples are sequential, no concurrency, warm-up samples are discarded
- p50/p90/p95 are nearest-rank on the recorded samples
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
import uuid
from datetime import UTC, datetime

import httpx

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "PerfPass123!"


def _csrf(client: httpx.Client) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        response = client.get("/api/v1/auth/csrf")
        response.raise_for_status()
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _percentile(samples: list[float], fraction: float) -> float:
    ordered = sorted(samples)
    index = max(0, min(len(ordered) - 1, int(round(fraction * (len(ordered) - 1)))))
    return ordered[index]


def _record(samples: list[float], client: httpx.Client, method: str, url: str, **kwargs) -> httpx.Response:
    started = time.perf_counter()
    response = client.request(method, url, **kwargs)
    elapsed_ms = (time.perf_counter() - started) * 1000
    response.raise_for_status()
    samples.append(elapsed_ms)
    return response


def _goal_payload(index: int, due: str = "2026-12-31") -> dict:
    return {
        "title": f"Perf goal {index}",
        "description": "Latency baseline goal.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": due,
        "weeklyAvailableMinutes": 600,
        "completionCriteria": "Explain it without notes.",
    }


def _proposal_commands(proposal: dict) -> list[dict]:
    commands = []
    for diff in proposal["diffs"]:
        command = {
            "operation": diff["operation"],
            "entityType": diff["entityType"],
            "reason": diff["reason"],
        }
        if diff["operation"] == "CREATE":
            command["localRef"] = diff["localRef"]
            command["after"] = dict(diff["after"])
        else:
            command["targetId"] = diff["targetId"]
            if diff["operation"] == "UPDATE":
                command["after"] = dict(diff["after"])
        commands.append(command)
    return commands


def _create_proposal(client: httpx.Client, goal_id: str) -> dict:
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_csrf(client),
    )
    attempt.raise_for_status()
    proposal_id = attempt.json()["proposalId"]
    proposal = client.get(f"/api/v1/proposals/{proposal_id}", headers=_csrf(client))
    proposal.raise_for_status()
    return proposal.json()


def _summary(samples: list[float]) -> dict:
    return {
        "n": len(samples),
        "min": round(min(samples), 2),
        "p50": round(_percentile(samples, 0.50), 2),
        "p90": round(_percentile(samples, 0.90), 2),
        "p95": round(_percentile(samples, 0.95), 2),
        "max": round(max(samples), 2),
        "mean": round(statistics.fmean(samples), 2),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default=os.environ.get("GOALROUTE_BASE_URL", "http://127.0.0.1:8000"))
    parser.add_argument("--out", default="/tmp/perf-baseline.json")
    parser.add_argument("--samples", type=int, default=20)
    args = parser.parse_args()

    email = f"perf-{uuid.uuid4().hex}@example.com"
    results: dict[str, dict] = {}
    created_goals: list[str] = []

    with httpx.Client(base_url=args.base_url, timeout=30.0, follow_redirects=False) as client:
        # warm-up: schema + csrf before any measurement
        client.get("/api/v1/health").raise_for_status()
        _csrf(client)

        register = client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": PASSWORD, "displayName": "Perf"},
            headers=_csrf(client),
        )
        register.raise_for_status()

        # 1. login
        login_samples: list[float] = []
        for _ in range(15):
            _record(
                login_samples,
                client,
                "POST",
                "/api/v1/auth/login",
                json={"email": email, "password": PASSWORD},
                headers=_csrf(client),
            )
        results["login"] = _summary(login_samples)

        # 2. create goal
        create_samples: list[float] = []
        for index in range(10):
            response = _record(
                create_samples,
                client,
                "POST",
                "/api/v1/goals",
                json=_goal_payload(index),
                headers=_csrf(client),
            )
            created_goals.append(response.json()["goalId"])
        results["createGoal"] = _summary(create_samples)

        # setup: one confirmed goal with tasks for status/log/stats/calendar
        base_goal = created_goals[0]
        proposal = _create_proposal(client, base_goal)
        confirm_setup = client.post(
            f"/api/v1/proposals/{proposal['proposalId']}/confirm",
            json={
                "proposalRevision": proposal["proposalRevision"],
                "sourceVersion": proposal["sourceVersion"],
                "summary": proposal["summary"],
                "commands": _proposal_commands(proposal),
            },
            headers={**_csrf(client), "Idempotency-Key": str(uuid.uuid4())},
        )
        confirm_setup.raise_for_status()
        detail = client.get(f"/api/v1/goals/{base_goal}", headers=_csrf(client))
        detail.raise_for_status()
        tasks = detail.json()["tasks"]
        if not tasks:
            print("setup produced no tasks; cannot measure task endpoints", file=sys.stderr)
            return 2
        task_id = tasks[0]["taskId"]

        # 3. generate plan (INITIAL attempts on the base goal, each returns a proposal)
        plan_samples: list[float] = []
        for _ in range(10):
            _record(
                plan_samples,
                client,
                "POST",
                f"/api/v1/goals/{base_goal}/planning-attempts",
                json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
                headers=_csrf(client),
            )
        results["generatePlan"] = _summary(plan_samples)

        # 4. confirm: fresh goal + untimed proposal per sample, so the write set is stable
        confirm_samples: list[float] = []
        for index in range(8):
            goal = client.post(
                "/api/v1/goals",
                json=_goal_payload(100 + index),
                headers=_csrf(client),
            )
            goal.raise_for_status()
            goal_id = goal.json()["goalId"]
            created_goals.append(goal_id)
            proposal = _create_proposal(client, goal_id)
            _record(
                confirm_samples,
                client,
                "POST",
                f"/api/v1/proposals/{proposal['proposalId']}/confirm",
                json={
                    "proposalRevision": proposal["proposalRevision"],
                    "sourceVersion": proposal["sourceVersion"],
                    "summary": proposal["summary"],
                    "commands": _proposal_commands(proposal),
                },
                headers={**_csrf(client), "Idempotency-Key": str(uuid.uuid4())},
            )
        results["confirm"] = _summary(confirm_samples)

        # 5. task status toggle (TODO <-> IN_PROGRESS are both allowed)
        status_samples: list[float] = []
        task_status = tasks[0]["status"]
        target = "IN_PROGRESS" if task_status == "TODO" else "TODO"
        source_version = detail.json()["goal"]["sourceVersion"]
        for _ in range(20):
            response = _record(
                status_samples,
                client,
                "PATCH",
                f"/api/v1/tasks/{task_id}",
                json={"status": target, "sourceVersion": source_version},
                headers=_csrf(client),
            )
            source_version = response.json()["sourceVersion"]
            target = "TODO" if target == "IN_PROGRESS" else "IN_PROGRESS"
        results["updateTaskStatus"] = _summary(status_samples)

        # 6. execution log append
        log_samples: list[float] = []
        for index in range(15):
            _record(
                log_samples,
                client,
                "POST",
                f"/api/v1/tasks/{task_id}/execution-logs",
                json={"actualMinutes": 30 + index, "content": f"Perf sample {index}"},
                headers={**_csrf(client), "Idempotency-Key": str(uuid.uuid4())},
            )
        results["createExecutionLog"] = _summary(log_samples)

        # 7/8. read projections
        stats_samples: list[float] = []
        for _ in range(args.samples):
            _record(stats_samples, client, "GET", f"/api/v1/goals/{base_goal}/stats", headers=_csrf(client))
        results["goalStats"] = _summary(stats_samples)

        calendar_samples: list[float] = []
        for _ in range(args.samples):
            _record(calendar_samples, client, "GET", f"/api/v1/goals/{base_goal}/calendar", headers=_csrf(client))
        results["goalCalendar"] = _summary(calendar_samples)

    slowest = max(results.items(), key=lambda item: item[1]["p95"])
    payload = {
        "baseUrl": args.base_url,
        "sampledAt": datetime.now(UTC).isoformat(timespec="seconds"),
        "method": "sequential synchronous httpx requests, time.perf_counter(), warm-up discarded",
        "perfEmail": email,
        "createdGoalIds": created_goals,
        "endpoints": results,
        "slowestP95": {"endpoint": slowest[0], **slowest[1]},
    }
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)

    print(f"{'endpoint':<20}{'n':>4}{'min':>9}{'p50':>9}{'p90':>9}{'p95':>9}{'max':>9}{'mean':>9}")
    for name, row in results.items():
        print(
            f"{name:<20}{row['n']:>4}{row['min']:>9}{row['p50']:>9}"
            f"{row['p90']:>9}{row['p95']:>9}{row['max']:>9}{row['mean']:>9}"
        )
    print(f"slowestP95={slowest[0]} p95={slowest[1]['p95']}ms")
    print(f"json={args.out}")
    print(f"perfEmail={email}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
