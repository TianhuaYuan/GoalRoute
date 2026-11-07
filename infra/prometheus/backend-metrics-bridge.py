#!/usr/bin/env python3
"""Bridge the backend JSON metrics endpoint into Prometheus text format.

The backend intentionally ships no /metrics exporter (D-2026-11-04-15). This
sidecar polls GET /api/v1/diagnostics/metrics (available when APP_ENV=local)
and converts its process-local counters, so Prometheus can scrape this stack
without touching backend code.

No third-party dependency: stdlib only, so the image stays python:3.12-slim.
"""

from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

BACKEND_URL = os.environ.get(
    "BACKEND_METRICS_URL", "http://backend:8000/api/v1/diagnostics/metrics"
)
POLL_SECONDS = float(os.environ.get("POLL_SECONDS", "10"))
PORT = int(os.environ.get("PORT", "9200"))

_lock = threading.Lock()
_exposed: dict[str, float] = {}
_prev_total = 0
_prev_status: dict[str, int] = {}
_up = 0.0
_uptime = 0.0
_avg = 0.0
_max = 0.0


def poll_once() -> None:
    global _prev_total, _prev_status, _up, _uptime, _avg, _max
    try:
        with urllib.request.urlopen(BACKEND_URL, timeout=5) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError):
        with _lock:
            _up = 0.0
        return

    total = int(payload.get("totalRequests", 0))
    counts = {str(k): int(v) for k, v in (payload.get("statusCounts") or {}).items()}

    with _lock:
        if total < _prev_total:
            # Backend restarted: counters restart from the new snapshot.
            _exposed.clear()
            _exposed.update({status: float(value) for status, value in counts.items()})
        else:
            for status, value in counts.items():
                delta = value - _prev_status.get(status, 0)
                if delta > 0:
                    _exposed[status] = _exposed.get(status, 0.0) + delta
        _prev_total = total
        _prev_status = counts
        _up = 1.0
        _uptime = float(payload.get("uptimeSeconds", 0))
        _avg = float(payload.get("averageDurationMs", 0)) / 1000.0
        _max = float(payload.get("maxDurationMs", 0)) / 1000.0


def render() -> bytes:
    lines = [
        "# HELP goalroute_up Backend metrics endpoint reachable.",
        "# TYPE goalroute_up gauge",
        f"goalroute_up {_up:.0f}",
        "# HELP goalroute_backend_uptime_seconds Process uptime.",
        "# TYPE goalroute_backend_uptime_seconds gauge",
        f"goalroute_backend_uptime_seconds {_uptime:.1f}",
        "# HELP goalroute_http_requests_total Requests by status since process start.",
        "# TYPE goalroute_http_requests_total counter",
    ]
    with _lock:
        for status, value in sorted(_exposed.items()):
            lines.append(f'goalroute_http_requests_total{{status="{status}"}} {value:.0f}')
        lines.extend(
            [
                "# HELP goalroute_http_server_errors_total Reserved for 5xx tracking.",
                "# TYPE goalroute_http_server_errors_total counter",
                "# HELP goalroute_http_request_duration_seconds_mean Mean request duration.",
                "# TYPE goalroute_http_request_duration_seconds_mean gauge",
                f"goalroute_http_request_duration_seconds_mean {_avg:.6f}",
                "# HELP goalroute_http_request_duration_seconds_max Max request duration.",
                "# TYPE goalroute_http_request_duration_seconds_max gauge",
                f"goalroute_http_request_duration_seconds_max {_max:.6f}",
            ]
        )
        # Derive the 5xx counter from the status-labelled counter.
        server_errors = sum(v for k, v in _exposed.items() if k.startswith("5"))
    lines.append(f"goalroute_http_server_errors_total {server_errors:.0f}")
    return ("\n".join(lines) + "\n").encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:  # noqa: N802 - stdlib API
        if self.path == "/metrics":
            body = render()
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; version=0.0.4")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self.path == "/healthz":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"ok\n")
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, *_args: object) -> None:
        return


def main() -> None:
    def loop() -> None:
        while True:
            poll_once()
            time.sleep(POLL_SECONDS)

    threading.Thread(target=loop, daemon=True).start()
    HTTPServer(("0.0.0.0", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
