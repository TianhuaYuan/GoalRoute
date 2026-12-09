#!/usr/bin/env python3
"""Minimal no-dependency secret scan for tracked files and HEAD history.

Design constraints:
  * Default mode never scans untracked files, so a real local .env is never read.
  * Fails if .env is tracked.
  * `--history` scans every blob reachable from HEAD and reports path + blob id.
  * Prints only file/line/rule ids for findings; values are withheld.
  * Allowlist entries are exact "path|RULE_ID|reason" triples.
"""

from __future__ import annotations

import re
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path

RULES: dict[str, re.Pattern[str]] = {
    "R1_PRIVATE_KEY": re.compile(r"BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY"),
    "R2_PROVIDER_TOKEN": re.compile(
        r"(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|"
        r"sk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|"
        r"AIza[0-9A-Za-z_-]{35})"
    ),
    "R3_SECRET_ASSIGNMENT": re.compile(
        r"(?i)(?:api[_-]?key|secret|token|passwd|password)\s*[:=]\s*"
        r"['\"][A-Za-z0-9+/=!@#$%^&*_-]{12,}['\"]"
    ),
    "R4_INLINE_DSN_PASSWORD": re.compile(
        r"postgresql(?:\+psycopg)?://[^:/\s]+:[^@\s]+@"
    ),
}

ALLOWLIST_PATH = Path(".github/secret-scan-allowlist.txt")
MAX_HISTORY_BLOB_BYTES = 5_000_000


def git(args: list[str], root: Path) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", "-C", str(root), *args],
        capture_output=True,
        check=False,
    )


def load_allowlist(root: Path) -> set[tuple[str, str]]:
    path = root / ALLOWLIST_PATH
    if not path.exists():
        return set()
    entries: set[tuple[str, str]] = set()
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = [part.strip() for part in line.split("|")]
        if len(parts) != 3 or not parts[0] or not parts[1]:
            raise SystemExit(f"[secret-scan] FAIL: malformed allowlist line: {line}")
        entries.add((parts[0].replace("\\", "/"), parts[1]))
    return entries


def scan_text(
    text: str, relative: str, allowlist: set[tuple[str, str]]
) -> tuple[list[tuple[int, str]], int]:
    findings: list[tuple[int, str]] = []
    allowlisted = 0
    for number, line in enumerate(text.splitlines(), start=1):
        for rule_id, pattern in RULES.items():
            if not pattern.search(line):
                continue
            if (relative, rule_id) in allowlist:
                allowlisted += 1
                continue
            findings.append((number, rule_id))
    return findings, allowlisted


def history_blobs(root: Path) -> Iterator[tuple[str, str, str]]:
    """Yield (path, blob id, text) for every non-binary blob reachable from HEAD."""
    result = git(["rev-list", "--objects", "HEAD"], root)
    if result.returncode != 0:
        raise SystemExit("[secret-scan] FAIL: git rev-list HEAD failed")
    objects: list[tuple[str, str]] = []
    for line in result.stdout.decode("utf-8", errors="replace").splitlines():
        oid, separator, path = line.partition(" ")
        if separator and path:
            objects.append((oid, path.replace("\\", "/")))

    process = subprocess.Popen(
        ["git", "-C", str(root), "cat-file", "--batch"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    assert process.stdin is not None
    assert process.stdout is not None
    for oid, path in objects:
        process.stdin.write(f"{oid}\n".encode("ascii"))
        process.stdin.flush()
        header = process.stdout.readline().decode("ascii", errors="replace").strip()
        fields = header.split()
        if len(fields) < 3:
            continue
        size = int(fields[2])
        data = process.stdout.read(size)
        process.stdout.read(1)
        if fields[1] != "blob" or size > MAX_HISTORY_BLOB_BYTES or b"\x00" in data:
            continue
        yield path, oid, data.decode("utf-8", errors="replace")
    process.stdin.close()
    process.wait()


def main() -> int:
    args = sys.argv[1:]
    if any(arg != "--history" for arg in args) or len(set(args)) != len(args):
        print("usage: python scripts/scan_secrets.py [--history]")
        return 2
    history = "--history" in args

    root_result = git(["rev-parse", "--show-toplevel"], Path.cwd())
    if root_result.returncode != 0:
        print("[secret-scan] FAIL: not inside a git work tree")
        return 1
    root = Path(root_result.stdout.decode("utf-8").strip())

    tracked_env = git(["ls-files", "--error-unmatch", ".env"], root)
    if tracked_env.returncode == 0:
        print("[secret-scan] FAIL: .env is tracked by git; remove it from the index")
        return 1
    print("[secret-scan] .env is not tracked: ok")

    allowlist = load_allowlist(root)
    findings: list[str] = []
    allowlisted = 0

    if history:
        scanned = 0
        for path, oid, text in history_blobs(root):
            scanned += 1
            if path == ".env":
                findings.append(
                    f"[secret-scan] finding .env blob={oid[:12]} (value withheld)"
                )
                continue
            matches, count = scan_text(text, path, allowlist)
            allowlisted += count
            for number, rule in matches:
                findings.append(
                    f"[secret-scan] finding {path}:{number} rule={rule} "
                    f"blob={oid[:12]} (value withheld)"
                )
        print(f"[secret-scan] mode=history blobs scanned: {scanned}")
    else:
        files_result = git(["ls-files", "-z"], root)
        if files_result.returncode != 0:
            print("[secret-scan] FAIL: git ls-files failed")
            return 1
        files = [
            name for name in files_result.stdout.decode("utf-8").split("\0") if name
        ]
        print(f"[secret-scan] mode=tracked files: {len(files)}")
        for name in files:
            relative = name.replace("\\", "/")
            raw = (root / name).read_bytes()
            if b"\x00" in raw:
                continue
            matches, count = scan_text(
                raw.decode("utf-8", errors="replace"), relative, allowlist
            )
            allowlisted += count
            for number, rule in matches:
                findings.append(
                    f"[secret-scan] finding {relative}:{number} rule={rule} "
                    "(value withheld)"
                )

    print(
        f"[secret-scan] rules: {len(RULES)}; allowlisted matches: {allowlisted}; "
        f"findings: {len(findings)}"
    )
    if findings:
        for finding in findings:
            print(finding)
        print("[secret-scan] FAIL")
        return 1
    print("[secret-scan] PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
