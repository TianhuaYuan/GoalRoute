"""Response-loss controller: prepare, send confirm through the dropping proxy,
then replay with the same Idempotency-Key to prove no double-write.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
import uuid

import httpx

BASE = "http://127.0.0.1:8099"
CTX = "/lab/ctx.json"


def log(tag, obj):
    print(f"[{tag}] {json.dumps(obj, ensure_ascii=False, default=str, sort_keys=True)}", flush=True)


def main():
    cmd = sys.argv[1]
    if cmd == "prepare2":
        c = httpx.Client(base_url=BASE, timeout=15.0, trust_env=False)
        def h():
            if c.cookies.get("XSRF-TOKEN") is None:
                assert c.get("/api/v1/auth/csrf").status_code == 204
            return {"X-XSRF-TOKEN": c.cookies.get("XSRF-TOKEN") or ""}
        email = f"loss-{uuid.uuid4().hex}@example.com"
        assert c.post("/api/v1/auth/register", json={"email": email, "password": "GateExp-2026!", "displayName": "Loss"}, headers=h()).status_code == 201
        goal = c.post("/api/v1/goals", json={"title": "Gate1 loss", "description": "isolation", "category": "learning",
            "priority": "NORMAL", "dueDate": "2026-12-31", "weeklyAvailableMinutes": 600, "completionCriteria": "x"}, headers=h()).json()
        attempt = c.post(f"/api/v1/goals/{goal['goalId']}/planning-attempts", json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"}, headers=h()).json()
        prop = c.get(f"/api/v1/proposals/{attempt['proposalId']}", headers=h()).json()
        commands = []
        for d in prop["diffs"]:
            cmd2 = {"operation": d["operation"], "entityType": d["entityType"], "reason": d["reason"]}
            if d["operation"] == "CREATE":
                cmd2["localRef"] = d["localRef"]; cmd2["after"] = dict(d["after"])
            else:
                cmd2["targetId"] = d["targetId"]
                if d["operation"] == "UPDATE":
                    cmd2["after"] = dict(d["after"])
            commands.append(cmd2)
        ctx = {"goalId": goal["goalId"], "proposalId": prop["proposalId"], "email": email,
               "body": {"proposalRevision": prop["proposalRevision"], "sourceVersion": prop["sourceVersion"],
                        "summary": prop["summary"], "commands": commands}, "key": str(uuid.uuid4()),
               "cookies": dict(c.cookies)}
        json.dump(ctx, open(CTX, "w"))
        log("PREPARE2", {"goalId": ctx["goalId"], "proposalId": ctx["proposalId"], "cookie_keys": list(ctx["cookies"].keys())})
    elif cmd == "fire":
        ctx = json.load(open(CTX))
        proxy = subprocess.Popen([sys.executable, "/lab/proxy.py", "8098", "8099", "1"],
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        time.sleep(0.8)
        # reuse the EXACT cookies saved by prepare2; do not re-seed CSRF (that
        # would rotate XSRF-TOKEN and desync the session for the proxied POST)
        c = httpx.Client(base_url=BASE, timeout=8.0, trust_env=False)
        c.cookies.update(ctx["cookies"])
        csrf = c.cookies.get("XSRF-TOKEN")
        log("COOKIE_DIAG", {"cookie_keys": list(ctx["cookies"].keys()), "csrf_present": bool(csrf)})
        pc = httpx.Client(base_url="http://127.0.0.1:8098", timeout=8.0, trust_env=False)
        pc.cookies.update(ctx["cookies"])
        try:
            r = pc.post(f"/api/v1/proposals/{ctx['proposalId']}/confirm", json=ctx["body"],
                        headers={"X-XSRF-TOKEN": csrf, "Idempotency-Key": ctx["key"], "Connection": "close"})
            log("CLIENT_GOT", {"status": r.status_code, "body": r.text[:200]})
        except Exception as e:
            log("CLIENT_EXCEPTION", {"type": type(e).__name__, "msg": str(e)[:200]})
        time.sleep(1.5)
        proxy.terminate()
        try:
            print(proxy.communicate(timeout=3)[0], end="")
        except subprocess.TimeoutExpired:
            proxy.kill()
    elif cmd == "verify":
        ctx = json.load(open(CTX))
        c = httpx.Client(base_url=BASE, timeout=15.0, trust_env=False)
        def h():
            if c.cookies.get("XSRF-TOKEN") is None:
                c.get("/api/v1/auth/csrf")
            return {"X-XSRF-TOKEN": c.cookies.get("XSRF-TOKEN") or ""}
        # re-login to own the same account
        c.post("/api/v1/auth/login", json={"email": ctx["email"], "password": "GateExp-2026!"}, headers=h())
        r = c.post(f"/api/v1/proposals/{ctx['proposalId']}/confirm", json=ctx["body"],
                   headers={**h(), "Idempotency-Key": ctx["key"]})
        log("REPLAY_AFTER_LOSS", {"status": r.status_code, "body": r.text[:500]})
        g = c.get(f"/api/v1/goals/{ctx['goalId']}", headers=h()).json()
        log("GOAL_AFTER_REPLAY", {"sourceVersion": g["goal"]["sourceVersion"]})
    else:
        raise SystemExit(cmd)


if __name__ == "__main__":
    main()
