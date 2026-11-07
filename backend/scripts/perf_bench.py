"""Concurrent HTTP benchmark for the core GoalRoute endpoints (defense evidence).

This script talks to a running backend and the real PostgreSQL database. It only
writes rows owned by a throwaway ``perf-<uuid>`` user. Cleanup is done by
``seed_scale_data.py --cleanup --email <email>``.

Method:
- one ``time.perf_counter()`` sample per request, measured around the HTTP call
  only (CSRF bootstrap, login setup and payload construction are excluded);
- configurable concurrency levels with per-worker independent sessions;
- warm-up requests are executed before the timing start gate and discarded;
- p50/p95/p99 use the nearest-rank definition on the recorded samples;
- throughput = completed requests / wall-clock time of the measured phase.

Usage (inside a container that has the backend code and httpx):
    python scripts/perf_bench.py --base-url http://127.0.0.1:8000 \
        --samples 40 --concurrency 1,5,10 --out /tmp/perf-bench.json

Read-only re-run against a seeded 1k-task goal:
    python scripts/perf_bench.py --mode scale-read --base-url http://127.0.0.1:8000 \
        --email perf-scale-...@example.com --goal-id <goalPublicId> \
        --task-id <taskPublicId> --samples 30 --concurrency 1,5
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import platform
import statistics
import sys
import time
import uuid
from datetime import UTC, datetime

import httpx

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "PerfPass123!"


def _percentile(samples: list[float], fraction: float) -> float:
    ordered = sorted(samples)
    if not ordered:
        return 0.0
    rank = max(1, math.ceil(fraction * len(ordered)))
    return ordered[min(len(ordered) - 1, rank - 1)]


def _summary(samples: list[float]) -> dict[str, float | int]:
    if not samples:
        return {"n": 0, "min": 0.0, "p50": 0.0, "p95": 0.0, "p99": 0.0, "max": 0.0, "mean": 0.0}
    return {
        "n": len(samples),
        "min": round(min(samples), 2),
        "p50": round(_percentile(samples, 0.50), 2),
        "p95": round(_percentile(samples, 0.95), 2),
        "p99": round(_percentile(samples, 0.99), 2),
        "max": round(max(samples), 2),
        "mean": round(statistics.fmean(samples), 2),
    }


def _csrf(client: httpx.AsyncClient) -> dict[str, str]:
    token = client.cookies.get(CSRF_COOKIE)
    if token is None:
        raise RuntimeError("CSRF cookie is missing; call ensure_csrf() first")
    return {CSRF_HEADER: token}


async def _ensure_csrf(client: httpx.AsyncClient) -> None:
    if client.cookies.get(CSRF_COOKIE) is None:
        response = await client.get("/api/v1/auth/csrf")
        response.raise_for_status()


async def _login(client: httpx.AsyncClient, email: str) -> None:
    await _ensure_csrf(client)
    response = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": PASSWORD},
        headers=_csrf(client),
    )
    response.raise_for_status()


async def _register(client: httpx.AsyncClient, email: str) -> None:
    await _ensure_csrf(client)
    response = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Perf"},
        headers=_csrf(client),
    )
    response.raise_for_status()


def _goal_payload(index: int, title: str | None = None) -> dict:
    return {
        "title": title or f"Perf goal {index}",
        "description": "Latency baseline goal.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": "2026-12-31",
        "weeklyAvailableMinutes": 600,
        "completionCriteria": "Explain it without notes.",
    }


def _confirm_body(proposal: dict) -> dict:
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
    return {
        "proposalRevision": proposal["proposalRevision"],
        "sourceVersion": proposal["sourceVersion"],
        "summary": proposal["summary"],
        "commands": commands,
    }


async def _create_goal(client: httpx.AsyncClient, index: int, prefix: str) -> str:
    response = await client.post(
        "/api/v1/goals",
        json=_goal_payload(index, f"{prefix} goal {index}"),
        headers=_csrf(client),
    )
    response.raise_for_status()
    return response.json()["goalId"]


async def _create_proposal(client: httpx.AsyncClient, goal_id: str) -> dict:
    attempt = await client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_csrf(client),
    )
    attempt.raise_for_status()
    proposal_id = attempt.json()["proposalId"]
    proposal = await client.get(f"/api/v1/proposals/{proposal_id}", headers=_csrf(client))
    proposal.raise_for_status()
    return proposal.json()


async def _confirmed_goal(
    client: httpx.AsyncClient, index: int, prefix: str
) -> tuple[str, dict, str]:
    goal_id = await _create_goal(client, index, prefix)
    proposal = await _create_proposal(client, goal_id)
    confirm = await client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json=_confirm_body(proposal),
        headers={**_csrf(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    confirm.raise_for_status()
    detail = await client.get(f"/api/v1/goals/{goal_id}", headers=_csrf(client))
    detail.raise_for_status()
    payload = detail.json()
    tasks = payload["tasks"]
    if not tasks:
        raise RuntimeError("confirmed goal produced no tasks")
    return goal_id, payload["goal"], str(tasks[0]["taskId"])


def _client_with_cookies(base_url: str, cookies: httpx.Cookies, timeout: float = 60.0) -> httpx.AsyncClient:
    """Share one authenticated session across workers.

    Login revokes every previous session for the same user, so concurrent
    workers must reuse the cookie of a single login instead of logging in
    again. The session row is read-only after login.
    """

    client = httpx.AsyncClient(base_url=base_url, timeout=timeout)
    for name, value in cookies.items():
        client.cookies.set(name, value)
    return client


class _Worker:
    """One independent client plus a per-worker request callable."""

    def __init__(self, client: httpx.AsyncClient, call) -> None:
        self.client = client
        self._call = call

    async def warmup(self, count: int) -> list[str]:
        errors: list[str] = []
        for _ in range(count):
            try:
                await self._call()
            except Exception as exc:  # noqa: BLE001 - recorded, never blocks the gate
                errors.append(f"warmup {type(exc).__name__}: {str(exc)[:160]}")
        return errors

    async def measure(self, count: int) -> tuple[list[float], list[str]]:
        latencies: list[float] = []
        errors: list[str] = []
        for _ in range(count):
            started = time.perf_counter()
            try:
                await self._call()
            except Exception as exc:  # noqa: BLE001 - recorded as a failed sample
                errors.append(f"{type(exc).__name__}: {str(exc)[:160]}")
                continue
            latencies.append((time.perf_counter() - started) * 1000)
        return latencies, errors

    async def close(self) -> None:
        await self.client.aclose()


class _LoginWorker:
    """Stateless login worker: a fresh client per sample, login POST only timed."""

    def __init__(self, base_url: str, email: str) -> None:
        self.base_url = base_url
        self.email = email

    async def warmup(self, _count: int) -> list[str]:
        return []

    async def _call(self) -> float:
        async with httpx.AsyncClient(base_url=self.base_url, timeout=60.0) as client:
            await _ensure_csrf(client)
            started = time.perf_counter()
            response = await client.post(
                "/api/v1/auth/login",
                json={"email": self.email, "password": PASSWORD},
                headers=_csrf(client),
            )
            response.raise_for_status()
            return (time.perf_counter() - started) * 1000

    async def measure(self, count: int) -> tuple[list[float], list[str]]:
        latencies: list[float] = []
        errors: list[str] = []
        for _ in range(count):
            try:
                latencies.append(await self._call())
            except Exception as exc:  # noqa: BLE001 - recorded as a failed sample
                errors.append(f"{type(exc).__name__}: {str(exc)[:160]}")
        return latencies, errors

    async def close(self) -> None:
        return None


async def _run_level(
    label: str,
    concurrency: int,
    samples: int,
    warmup: int,
    worker_factory,
    setup=None,
) -> dict:
    per_worker = max(1, math.ceil(samples / concurrency))
    context = await setup(concurrency, per_worker) if setup is not None else None
    workers = [await worker_factory(context, index, per_worker) for index in range(concurrency)]
    barrier = asyncio.Barrier(concurrency + 1)

    async def _one(worker: _Worker | _LoginWorker) -> tuple[list[float], list[str]]:
        warmup_errors = await worker.warmup(warmup)
        await barrier.wait()
        latencies, errors = await worker.measure(per_worker)
        return latencies, warmup_errors + errors

    tasks = [asyncio.create_task(_one(worker)) for worker in workers]
    await barrier.wait()
    started = time.perf_counter()
    results = await asyncio.gather(*tasks)
    wall = time.perf_counter() - started

    latencies = [value for result in results for value in result[0]]
    errors = [value for result in results for value in result[1]]
    for worker in workers:
        await worker.close()

    row = {
        "endpoint": label,
        "concurrency": concurrency,
        "samples": len(latencies),
        "errors": len(errors),
        "throughputRps": round(len(latencies) / wall, 2) if wall > 0 else None,
        "wallSeconds": round(wall, 3),
        **_summary(latencies),
    }
    if errors:
        row["errorSamples"] = errors[:5]
    return row


async def _run_endpoint(
    rows: list[dict],
    label: str,
    levels: list[int],
    samples: int,
    warmup: int,
    factory,
    setup=None,
) -> None:
    for concurrency in levels:
        rows.append(
            await _run_level(label, concurrency, samples, warmup, factory, setup)
        )


async def _prepare_proposals(client: httpx.AsyncClient, count: int, prefix: str) -> list[dict]:
    proposals = []
    for index in range(count):
        goal_id = await _create_goal(client, index, prefix)
        proposals.append(await _create_proposal(client, goal_id))
    return proposals


async def _prepare_tasks(
    client: httpx.AsyncClient, count: int, prefix: str
) -> list[tuple[str, str, str]]:
    """Return (goalId, taskId, sourceVersion) for independent goals."""

    prepared = []
    for index in range(count):
        goal_id, goal, task_id = await _confirmed_goal(client, index, prefix)
        prepared.append((goal_id, task_id, goal["sourceVersion"]))
    return prepared


async def _bench_baseline(
    base_url: str, email: str, samples: int, levels: list[int], warmup: int
) -> list[dict]:
    rows: list[dict] = []
    setup = httpx.AsyncClient(base_url=base_url, timeout=60.0)
    await _register(setup, email)
    for index in range(10):
        await _create_goal(setup, index, "Perf")
    base_goal, base_goal_payload, base_task = await _confirmed_goal(setup, 99, "Perf base")
    for index in range(20):
        response = await setup.post(
            f"/api/v1/tasks/{base_task}/execution-logs",
            json={"actualMinutes": 30 + index, "content": f"Baseline log {index}"},
            headers={**_csrf(setup), "Idempotency-Key": str(uuid.uuid4())},
        )
        response.raise_for_status()

    # 1. login: each sample uses a fresh client so the cookie jar is not shared.
    async def login_factory(_context, _index: int, _per_worker: int):
        return _LoginWorker(base_url, email)

    await _run_endpoint(rows, "login", levels, samples, 0, login_factory)

    # Every concurrent login revoked the previous sessions, so restore one
    # session that all remaining workers share (login is not repeated later).
    await _login(setup, email)

    # 2. goal list (11 goals at this point, before write sampling creates more).
    async def list_factory(_context, _index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)

        async def call():
            response = await client.get("/api/v1/goals", headers=_csrf(client))
            response.raise_for_status()

        return _Worker(client, call)

    await _run_endpoint(rows, "goalList", levels, samples, warmup, list_factory)

    # 3. goal detail (3 tasks).
    async def detail_factory(_context, _index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)

        async def call():
            response = await client.get(
                f"/api/v1/goals/{base_goal}", headers=_csrf(client)
            )
            response.raise_for_status()

        return _Worker(client, call)

    await _run_endpoint(rows, "goalDetail", levels, samples, warmup, detail_factory)

    # 4. generate plan: new clientRequestId per request, worker-independent goal.
    async def plan_setup(concurrency: int, _per_worker: int):
        return [
            await _create_goal(setup, 200 + index, "Perf plan")
            for index in range(concurrency)
        ]

    async def plan_factory(context, index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)
        goal_id = context[index]

        async def call():
            response = await client.post(
                f"/api/v1/goals/{goal_id}/planning-attempts",
                json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
                headers=_csrf(client),
            )
            response.raise_for_status()

        return _Worker(client, call)

    await _run_endpoint(rows, "generatePlan", levels, samples, warmup, plan_factory, plan_setup)

    # 5. task status: independent goal per worker, status toggled with fresh sv.
    async def task_setup(concurrency: int, _per_worker: int):
        return await _prepare_tasks(setup, concurrency, "Perf status")

    async def status_factory(context, index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)
        _goal_id, task_id, sv = context[index]
        state = {"sv": sv, "target": "IN_PROGRESS"}

        async def call():
            response = await client.patch(
                f"/api/v1/tasks/{task_id}",
                json={"status": state["target"], "sourceVersion": state["sv"]},
                headers=_csrf(client),
            )
            response.raise_for_status()
            state["sv"] = response.json()["sourceVersion"]
            state["target"] = "TODO" if state["target"] == "IN_PROGRESS" else "IN_PROGRESS"

        return _Worker(client, call)

    await _run_endpoint(rows, "taskStatus", levels, samples, min(warmup, 3), status_factory, task_setup)

    # 6. execution log create: independent task per worker, unique idempotency key.
    async def log_setup(concurrency: int, _per_worker: int):
        prepared = await _prepare_tasks(setup, concurrency, "Perf log")
        return [(task_id,) for _goal_id, task_id, _sv in prepared]

    async def log_factory(context, index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)
        task_id = context[index][0]

        async def call():
            response = await client.post(
                f"/api/v1/tasks/{task_id}/execution-logs",
                json={"actualMinutes": 30, "content": "Concurrent perf sample"},
                headers={**_csrf(client), "Idempotency-Key": str(uuid.uuid4())},
            )
            response.raise_for_status()

        return _Worker(client, call)

    await _run_endpoint(rows, "executionLogCreate", levels, samples, min(warmup, 3), log_factory, log_setup)

    # 7. execution log list (20 logs on one task).
    async def logs_list_factory(_context, _index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)

        async def call():
            response = await client.get(
                f"/api/v1/tasks/{base_task}/execution-logs", headers=_csrf(client)
            )
            response.raise_for_status()

        return _Worker(client, call)

    await _run_endpoint(rows, "executionLogList", levels, samples, warmup, logs_list_factory)

    # 8/9. stats and calendar on the 3-task goal.
    async def stats_factory(_context, _index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)

        async def call():
            response = await client.get(
                f"/api/v1/goals/{base_goal}/stats", headers=_csrf(client)
            )
            response.raise_for_status()

        return _Worker(client, call)

    async def calendar_factory(_context, _index: int, _per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)

        async def call():
            response = await client.get(
                f"/api/v1/goals/{base_goal}/calendar", headers=_csrf(client)
            )
            response.raise_for_status()

        return _Worker(client, call)

    await _run_endpoint(rows, "goalStats", levels, samples, warmup, stats_factory)
    await _run_endpoint(rows, "goalCalendar", levels, samples, warmup, calendar_factory)

    # 10. confirm apply last: creates many goals, so it must not disturb goalList.
    async def confirm_setup(concurrency: int, per_worker: int):
        return await _prepare_proposals(setup, concurrency * per_worker, "Perf confirm")

    async def confirm_factory(context, index: int, per_worker: int):
        client = _client_with_cookies(base_url, setup.cookies)
        window = context[index * per_worker:(index + 1) * per_worker]
        cursor = {"value": 0}

        async def call():
            proposal = window[cursor["value"]]
            cursor["value"] += 1
            response = await client.post(
                f"/api/v1/proposals/{proposal['proposalId']}/confirm",
                json=_confirm_body(proposal),
                headers={**_csrf(client), "Idempotency-Key": str(uuid.uuid4())},
            )
            response.raise_for_status()

        return _Worker(client, call)

    await _run_endpoint(rows, "confirmApply", levels, samples, 0, confirm_factory, confirm_setup)

    await setup.aclose()
    return rows


async def _bench_scale_read(
    base_url: str,
    email: str,
    goal_id: str,
    task_id: str,
    samples: int,
    levels: list[int],
    warmup: int,
    only: list[str] | None = None,
) -> list[dict]:
    rows: list[dict] = []
    endpoints = {
        "goalList": "/api/v1/goals",
        "goalDetail": f"/api/v1/goals/{goal_id}",
        "goalStats": f"/api/v1/goals/{goal_id}/stats",
        "goalCalendar": f"/api/v1/goals/{goal_id}/calendar",
        "executionLogList": f"/api/v1/tasks/{task_id}/execution-logs",
    }

    setup = httpx.AsyncClient(base_url=base_url, timeout=120.0)
    await _login(setup, email)

    def make_factory(path: str):
        async def factory(_context, _index: int, _per_worker: int):
            client = _client_with_cookies(base_url, setup.cookies, timeout=120.0)

            async def call():
                response = await client.get(path, headers=_csrf(client))
                response.raise_for_status()

            return _Worker(client, call)

        return factory

    for label, path in endpoints.items():
        if only and label not in only:
            continue
        await _run_endpoint(rows, label, levels, samples, warmup, make_factory(path))
    await setup.aclose()
    return rows


def _print_rows(rows: list[dict]) -> None:
    print(
        f"{'endpoint':<20}{'c':>3}{'n':>5}{'p50':>9}{'p95':>9}{'p99':>9}"
        f"{'max':>9}{'rps':>9}{'err':>5}"
    )
    for row in rows:
        print(
            f"{row['endpoint']:<20}{row['concurrency']:>3}{row['n']:>5}"
            f"{row['p50']:>9}{row['p95']:>9}{row['p99']:>9}{row['max']:>9}"
            f"{row['throughputRps']:>9}{row['errors']:>5}"
        )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--base-url",
        default=os.environ.get("GOALROUTE_BASE_URL", "http://127.0.0.1:8000"),
    )
    parser.add_argument("--out", default="/tmp/perf-bench.json")
    parser.add_argument("--samples", type=int, default=40)
    parser.add_argument("--concurrency", default="1,5,10")
    parser.add_argument("--warmup", type=int, default=5)
    parser.add_argument("--mode", choices=("baseline", "scale-read"), default="baseline")
    parser.add_argument("--email", default=None)
    parser.add_argument("--goal-id", default=None)
    parser.add_argument("--task-id", default=None)
    parser.add_argument("--endpoints", default="")
    args = parser.parse_args()

    levels = [int(value) for value in args.concurrency.split(",") if value.strip()]
    email = args.email or f"perf-{uuid.uuid4().hex}@example.com"

    if args.mode == "baseline":
        rows = asyncio.run(
            _bench_baseline(args.base_url, email, args.samples, levels, args.warmup)
        )
    else:
        if not (args.email and args.goal_id and args.task_id):
            print("scale-read requires --email, --goal-id and --task-id", file=sys.stderr)
            return 2
        rows = asyncio.run(
            _bench_scale_read(
                args.base_url,
                email,
                args.goal_id,
                args.task_id,
                args.samples,
                levels,
                args.warmup,
                [value for value in args.endpoints.split(",") if value.strip()],
            )
        )

    payload = {
        "baseUrl": args.base_url,
        "sampledAt": datetime.now(UTC).isoformat(timespec="seconds"),
        "mode": args.mode,
        "perfEmail": email,
        "host": {
            "python": platform.python_version(),
            "cpuCount": os.cpu_count(),
            "platform": platform.platform(),
        },
        "method": (
            "async httpx, per-worker sessions, timing around request only, "
            "warm-up discarded, nearest-rank percentiles"
        ),
        "rows": rows,
    }
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
    _print_rows(rows)
    for row in rows:
        if row.get("errorSamples"):
            print(f"{row['endpoint']} c={row['concurrency']} errors: {row['errorSamples']}")
    print(f"perfEmail={email}")
    print(f"json={args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
