"""Gate 1 residual: process-level kill -9 of a real uvicorn during confirm apply.

Runs inside goalroute-kill9-lab (scratch DB). Phases are separate processes so a
SIGKILL of the uvicorn process does not kill the controller.

subcommands:
  prepare            - register user/goal/proposal, save ctx
  install-trigger    - pg_sleep BEFORE INSERT on tasks (blocks apply inside tx)
  fire               - emit confirm HTTP request (blocks in trigger)
  probe              - print DB rows + advisory locks (safe while request blocked)
  cleanup-trigger    - drop trigger
  expire-lease       - force lease_expires_at to past
  replay             - POST confirm again with same Idempotency-Key

No secrets printed. DATABASE_URL comes from container env, never echoed.
"""
from __future__ import annotations

import json
import os
import sys
import uuid

import httpx
from sqlalchemy import create_engine, text

BASE = "http://127.0.0.1:8099"
DB = os.environ["DATABASE_URL"]
engine = create_engine(DB, pool_pre_ping=True)
CTX = "/lab/ctx.json"
EMAIL = f"kill9-{uuid.uuid4().hex}@example.com"
PASSWORD = "GateExp-2026!"


def log(tag, obj):
    print(f"[{tag}] {json.dumps(obj, ensure_ascii=False, default=str, sort_keys=True)}", flush=True)


def dbq(sql, params=None):
    with engine.connect() as c:
        return [tuple(r) for r in c.execute(text(sql), params or {}).fetchall()]


def dbx(sql, params=None):
    with engine.begin() as c:
        c.execute(text(sql), params or {})


def client():
    c = httpx.Client(base_url=BASE, timeout=15.0, trust_env=False)
    try:
        ctx = json.load(open(CTX))
        if ctx.get("cookies"):
            c.cookies.update(ctx["cookies"])
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    return c


def hdrs(c):
    if c.cookies.get("XSRF-TOKEN") is None:
        r = c.get("/api/v1/auth/csrf")
        assert r.status_code == 204, r.text
    return {"X-XSRF-TOKEN": c.cookies.get("XSRF-TOKEN") or ""}


def prepare():
    c = client()
    r = c.post("/api/v1/auth/register", json={"email": EMAIL, "password": PASSWORD, "displayName": "Gate"}, headers=hdrs(c))
    assert r.status_code == 201, r.text
    goal = c.post("/api/v1/goals", json={
        "title": "Gate1 kill9", "description": "isolation", "category": "learning",
        "priority": "NORMAL", "dueDate": "2026-12-31", "weeklyAvailableMinutes": 600,
        "completionCriteria": "x",
    }, headers=hdrs(c)).json()
    attempt = c.post(f"/api/v1/goals/{goal['goalId']}/planning-attempts",
                     json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"}, headers=hdrs(c)).json()
    prop = c.get(f"/api/v1/proposals/{attempt['proposalId']}", headers=hdrs(c)).json()
    commands = []
    for d in prop["diffs"]:
        cmd = {"operation": d["operation"], "entityType": d["entityType"], "reason": d["reason"]}
        if d["operation"] == "CREATE":
            cmd["localRef"] = d["localRef"]
            cmd["after"] = dict(d["after"])
        else:
            cmd["targetId"] = d["targetId"]
            if d["operation"] == "UPDATE":
                cmd["after"] = dict(d["after"])
        commands.append(cmd)
    body = {"proposalRevision": prop["proposalRevision"], "sourceVersion": prop["sourceVersion"],
            "summary": prop["summary"], "commands": commands}
    ctx = {"goalId": goal["goalId"], "proposalId": prop["proposalId"], "body": body,
           "key": str(uuid.uuid4()), "email": EMAIL}
    # persist auth cookies + csrf so the fire/replay processes (which may run
    # after the controller restarts) reuse the same authenticated session
    ctx["cookies"] = dict(c.cookies)
    with open(CTX, "w") as f:
        json.dump(ctx, f)
    log("PREPARE", {"goalId": ctx["goalId"], "proposalId": ctx["proposalId"], "commands": len(commands), "cookie_keys": list(ctx["cookies"].keys())})


def install_trigger():
    dbx("DROP TRIGGER IF EXISTS gate_sleep ON tasks")
    dbx("DROP FUNCTION IF EXISTS gate_sleep_fn()")
    dbx("CREATE FUNCTION gate_sleep_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(30); RETURN NEW; END $$")
    dbx("CREATE TRIGGER gate_sleep BEFORE INSERT ON tasks FOR EACH ROW EXECUTE FUNCTION gate_sleep_fn()")
    log("TRIGGER", {"installed": True, "sleepSeconds": 30})


def cleanup_trigger():
    dbx("DROP TRIGGER IF EXISTS gate_sleep ON tasks")
    dbx("DROP FUNCTION IF EXISTS gate_sleep_fn()")
    log("TRIGGER", {"removed": True})


def fire():
    ctx = json.load(open(CTX))
    c = client()
    log("FIRE_START", {"key": ctx["key"], "at": "before POST"})
    try:
        r = c.post(f"/api/v1/proposals/{ctx['proposalId']}/confirm", json=ctx["body"],
                   headers={**hdrs(c), "Idempotency-Key": ctx["key"]})
        log("FIRE_RESPONSE", {"status": r.status_code, "body": r.text[:300]})
    except Exception as e:
        log("FIRE_EXCEPTION", {"type": type(e).__name__, "msg": str(e)[:200]})


def probe():
    rows = dbq("""SELECT ce.status, ce.http_status, ce.saved_error_code, ce.applied_at,
                         ce.executor_backend_pid, ce.lease_expires_at
                  FROM confirmation_executions ce ORDER BY ce.id DESC LIMIT 3""")
    locks = dbq("SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND granted=true")
    goals = dbq("SELECT count(*) FROM goals")
    tasks = dbq("SELECT count(*) FROM tasks")
    active = dbq("SELECT count(*) FROM pg_stat_activity WHERE state='active' AND query LIKE '%pg_sleep%'")
    log("PROBE", {"confirmations": rows, "granted_advisory": locks[0][0] if locks else None,
                  "goals": goals[0][0], "tasks": tasks[0][0], "sleeping_tx": active[0][0]})


def expire_lease():
    n = dbq("SELECT count(*) FROM confirmation_executions WHERE status='PROCESSING'")[0][0]
    dbx("UPDATE confirmation_executions SET lease_expires_at = :p WHERE status='PROCESSING'",
        {"p": __import__("datetime").datetime.now(__import__("datetime").timezone.utc) - __import__("datetime").timedelta(minutes=5)})
    log("EXPIRE_LEASE", {"processing_rows": n})


def replay():
    ctx = json.load(open(CTX))
    c = client()
    r = c.post(f"/api/v1/proposals/{ctx['proposalId']}/confirm", json=ctx["body"],
               headers={**hdrs(c), "Idempotency-Key": ctx["key"]})
    log("REPLAY", {"status": r.status_code, "body": r.text[:400]})
    g = c.get(f"/api/v1/goals/{ctx['goalId']}", headers=hdrs(c)).json()
    log("GOAL_AFTER_REPLAY", {"sourceVersion": g["goal"]["sourceVersion"]})


def main():
    cmd = sys.argv[1]
    {"prepare": prepare, "install-trigger": install_trigger, "fire": fire, "probe": probe,
     "cleanup-trigger": cleanup_trigger, "expire-lease": expire_lease, "replay": replay}[cmd]()


if __name__ == "__main__":
    main()
