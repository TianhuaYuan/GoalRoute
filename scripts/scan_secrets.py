"""Minimal no-dependency secret scan for tracked files.

Design constraints:
  * Never scans untracked files, so a real local .env is never read.
  * Fails if .env itself is tracked.
  * Prints only file/line/rule ids for findings; values are withheld.
  * Allowlist entries are exact "path|RULE_ID|reason" triples.
"""

from __future__ import annotations

import re
import subprocess
import sys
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


def git(args: list[str], root: Path) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", "-C", str(root), *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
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


def main() -> int:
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

    files_result = git(["ls-files", "-z"], root)
    if files_result.returncode != 0:
        print("[secret-scan] FAIL: git ls-files failed")
        return 1
    files = [name for name in files_result.stdout.decode("utf-8").split("\0") if name]
    print(f"[secret-scan] tracked files: {len(files)}")

    allowlist = load_allowlist(root)
    findings: list[tuple[str, int, str]] = []
    allowlisted = 0

    for name in files:
        relative = name.replace("\\", "/")
        raw = (root / name).read_bytes()
        if b"\x00" in raw:
            continue
        text = raw.decode("utf-8", errors="replace")
        for number, line in enumerate(text.splitlines(), start=1):
            for rule_id, pattern in RULES.items():
                if not pattern.search(line):
                    continue
                if (relative, rule_id) in allowlist:
                    allowlisted += 1
                    continue
                findings.append((relative, number, rule_id))

    print(
        f"[secret-scan] rules: {len(RULES)}; allowlisted matches: {allowlisted}; "
        f"findings: {len(findings)}"
    )
    if findings:
        for path, line, rule in findings:
            print(f"[secret-scan] finding {path}:{line} rule={rule} (value withheld)")
        print("[secret-scan] FAIL")
        return 1
    print("[secret-scan] PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
