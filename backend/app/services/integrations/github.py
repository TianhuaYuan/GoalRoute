# Copied from github/github-mcp-server (MIT)，pkg/github/minimal_types.go + pkg/sanitize/sanitize.go，然后按 GoalRoute 适配。
"""GitHub webhook payload parsing (push commits, pull_request and issue events).

Ported from the Go MCP server:
* `MinimalCommit`, `MinimalPullRequest` and `MinimalIssue` field selections
  and the `newMinimalCommitFromCore` mapping are `pkg/github/minimal_types.go`
  (the trimmed output types the server returns for `get_commit`,
  `list_commits`, `pull_request_*` and `issue_*` tools).
* `filter_invisible_characters` is the `shouldRemoveRune` half of
  `FilterInvisibleCharacters` in `pkg/sanitize/sanitize.go` (the code the
  server applies to commit messages via `sanitize.Content`). The HTML policy
  and the code-fence filter are not needed for plain-text summaries and are
  not copied.

GoalRoute original: `verify_github_signature`. The upstream server has no
webhook receiver (its only signing code is the App JWT RSA signature in
`internal/githubapp`), so the HMAC-SHA256 check follows GitHub's webhook
documentation (`X-Hub-Signature-256: sha256=<hex>`).
"""

from __future__ import annotations

import hashlib
import hmac
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel

from app.services.integrations.events import (
    ActivityEvent,
    ActivitySource,
    clamp_text,
    parse_timestamp,
)

DEFAULT_MINUTES_PER_COMMIT = 15
SIGNATURE_PREFIX = "sha256="

# --- pkg/sanitize/sanitize.go -------------------------------------------------

_INVISIBLE_SINGLETONS = frozenset(
    {0x200B, 0x200C, 0x200E, 0x200F, 0x061C, 0x00AD, 0xFEFF, 0x180E, 0xE0001}
)
_INVISIBLE_RANGES = (
    (0xE0020, 0xE007F),  # Unicode tags
    (0x202A, 0x202E),  # BiDi controls
    (0x2066, 0x2069),  # BiDi isolates
    (0x2060, 0x2064),  # Hidden modifiers
)


def should_remove_rune(char: str) -> bool:
    """Port of `shouldRemoveRune`: invisible/biDi characters that smuggle payloads."""

    code = ord(char)
    if code in _INVISIBLE_SINGLETONS:
        return True
    return any(low <= code <= high for low, high in _INVISIBLE_RANGES)


def filter_invisible_characters(text: str) -> str:
    """Port of `FilterInvisibleCharacters` (rune filter only; selectors kept)."""

    return "".join(char for char in text if not should_remove_rune(char))


# --- pkg/github/minimal_types.go ----------------------------------------------


class MinimalCommitAuthor(BaseModel):
    name: str = ""
    email: str = ""
    date: str = ""


class MinimalCommitInfo(BaseModel):
    message: str
    author: MinimalCommitAuthor | None = None
    committer: MinimalCommitAuthor | None = None


class MinimalCommit(BaseModel):
    sha: str
    html_url: str = ""
    commit: MinimalCommitInfo | None = None
    author: str = ""
    committer: str = ""


class MinimalPullRequest(BaseModel):
    number: int
    title: str
    state: str
    draft: bool = False
    merged: bool = False
    html_url: str = ""
    labels: list[str] = []
    additions: int = 0
    deletions: int = 0
    changed_files: int = 0
    commits: int = 0
    merged_at: str = ""


class MinimalIssue(BaseModel):
    number: int
    title: str
    state: str
    html_url: str = ""
    labels: list[str] = []
    closed_at: str = ""


def _iso_date(value: object) -> str:
    if not isinstance(value, str) or not value:
        return ""
    try:
        return parse_timestamp(value).astimezone(UTC).isoformat()
    except ValueError:
        return ""


def _login(value: object) -> str:
    return value.get("login", "") if isinstance(value, dict) else ""


def _names(values: object, key: str) -> list[str]:
    if not isinstance(values, list):
        return []
    return [str(item.get(key) or "") for item in values if isinstance(item, dict)]


def minimal_commit(commit: dict[str, Any]) -> MinimalCommit:
    """Port of `newMinimalCommitFromCore` for a webhook commit object.

    Webhook commits carry `id`, `url`, `message`, `author`/`committer`
    (`{name, email, username, date}`) — the same fields the REST `commit`
    block exposes, so the mapping is identical modulo key names.
    """

    info = MinimalCommitInfo(message=filter_invisible_characters(str(commit.get("message", ""))))
    for role in ("author", "committer"):
        block = commit.get(role)
        if isinstance(block, dict):
            author = MinimalCommitAuthor(
                name=str(block.get("name") or ""),
                email=str(block.get("email") or ""),
                date=_iso_date(block.get("date")),
            )
            setattr(info, role, author)
    return MinimalCommit(
        sha=str(commit.get("id") or commit.get("sha") or ""),
        html_url=str(commit.get("url") or commit.get("html_url") or ""),
        commit=info,
        author=_login(commit.get("author")),
        committer=_login(commit.get("committer")),
    )


def minimal_pull_request(pr: dict[str, Any]) -> MinimalPullRequest:
    """Port of the `MinimalPullRequest` field selection (labels → names)."""

    return MinimalPullRequest(
        number=int(pr.get("number") or 0),
        title=filter_invisible_characters(str(pr.get("title") or "")),
        state=str(pr.get("state") or ""),
        draft=bool(pr.get("draft")),
        merged=bool(pr.get("merged")),
        html_url=str(pr.get("html_url") or ""),
        labels=_names(pr.get("labels"), "name"),
        additions=int(pr.get("additions") or 0),
        deletions=int(pr.get("deletions") or 0),
        changed_files=int(pr.get("changed_files") or 0),
        commits=int(pr.get("commits") or 0),
        merged_at=_iso_date(pr.get("merged_at")),
    )


def minimal_issue(issue: dict[str, Any]) -> MinimalIssue:
    """Port of the `MinimalIssue` field selection."""

    return MinimalIssue(
        number=int(issue.get("number") or 0),
        title=filter_invisible_characters(str(issue.get("title") or "")),
        state=str(issue.get("state") or ""),
        html_url=str(issue.get("html_url") or ""),
        labels=_names(issue.get("labels"), "name"),
        closed_at=_iso_date(issue.get("closed_at")),
    )


# --- GoalRoute original ---------------------------------------------------------


def verify_github_signature(raw_body: bytes, signature: str | None, secret: str | bytes) -> bool:
    """Check an `X-Hub-Signature-256` header against the raw request body.

    Constant-time on both the digest comparison and the configured secret so a
    mismatch never leaks timing; a missing header or empty secret is False.
    """

    if not signature or not secret:
        return False
    key = secret.encode() if isinstance(secret, str) else secret
    expected = SIGNATURE_PREFIX + hmac.new(key, raw_body, hashlib.sha256).hexdigest()
    if not signature.startswith(SIGNATURE_PREFIX):
        return False
    return hmac.compare_digest(expected.encode(), signature.strip().encode())


def _subject(message: str) -> str:
    return clamp_text(message.strip().splitlines()[0] if message.strip() else "(no message)", 200)


def _repository(payload: dict[str, Any]) -> str:
    repo = payload.get("repository")
    if isinstance(repo, dict):
        return str(repo.get("full_name") or repo.get("name") or "unknown")
    return str(payload.get("repository_id") or "unknown")


def _pushed_at(payload: dict[str, Any]) -> datetime:
    repo = payload.get("repository")
    if isinstance(repo, dict) and repo.get("pushed_at"):
        return parse_timestamp(repo["pushed_at"])
    raise ValueError("push payload has no repository.pushed_at")


def parse_github_push(
    payload: dict[str, Any],
    *,
    minutes_per_commit: int = DEFAULT_MINUTES_PER_COMMIT,
) -> list[ActivityEvent]:
    """One event per commit in a `push` webhook payload.

    Occurrence time is the commit author date (committer date as fallback);
    commits without either fall back to `repository.pushed_at`.
    """

    repo = _repository(payload)
    fallback = _pushed_at(payload)
    events: list[ActivityEvent] = []
    for raw in payload.get("commits") or []:
        if not isinstance(raw, dict):
            continue
        commit = minimal_commit(raw)
        info = commit.commit
        occurred_raw = ""
        if info is not None:
            occurred_raw = (
                (info.author.date if info.author else "")
                or (info.committer.date if info.committer else "")
            )
        occurred_at = parse_timestamp(occurred_raw) if occurred_raw else fallback
        distinct = raw.get("distinct")
        prefix = "GitHub 提交" if distinct is not False else "GitHub 提交（重复）"
        events.append(
            ActivityEvent(
                source=ActivitySource.GITHUB,
                occurred_at=occurred_at,
                minutes=max(0, int(minutes_per_commit)),
                title=_subject(info.message if info else ""),
                external_id=f"github:{repo}:{commit.sha}",
                summary=(
                    f"{prefix} {commit.sha[:12]} by {commit.author or _author_name(info)}："
                    f"{_subject(info.message if info else '')} "
                    f"({_count(raw.get('added'))} added / {_count(raw.get('removed'))} removed "
                    f"files, ref={payload.get('ref') or 'n/a'})"
                ),
            )
        )
    events.sort(key=lambda event: (event.occurred_at, event.external_id))
    return events


def _author_name(info: MinimalCommitInfo | None) -> str:
    if info is not None and info.author is not None:
        return info.author.name or info.author.email or "unknown"
    return "unknown"


def _count(value: object) -> int:
    if isinstance(value, list):
        return len(value)
    return int(value) if isinstance(value, int) else 0


def parse_github_pull_request(
    payload: dict[str, Any],
    *,
    minutes: int = DEFAULT_MINUTES_PER_COMMIT,
) -> list[ActivityEvent]:
    """A `pull_request` event → one event keyed by `repo:action:number`."""

    raw = payload.get("pull_request")
    if not isinstance(raw, dict):
        return []
    pr = minimal_pull_request(raw)
    action = str(payload.get("action") or "updated")
    occurred_at = parse_timestamp(raw.get("updated_at") or pr.merged_at or datetime.now(UTC))
    return [
        ActivityEvent(
            source=ActivitySource.GITHUB,
            occurred_at=occurred_at,
            minutes=max(0, int(minutes)),
            title=clamp_text(f"PR #{pr.number} {pr.title}", 200),
            external_id=f"github:{_repository(payload)}:{action}:pr-{pr.number}",
            summary=(
                f"GitHub PR #{pr.number} {action}：{pr.title} "
                f"[{pr.state}{' merged' if pr.merged else ''}{' draft' if pr.draft else ''}] "
                f"+{pr.additions}/-{pr.deletions} in {pr.changed_files} files, "
                f"labels={','.join(pr.labels) or 'none'}"
            ),
        )
    ]


def parse_github_issue(
    payload: dict[str, Any],
    *,
    minutes: int = DEFAULT_MINUTES_PER_COMMIT,
) -> list[ActivityEvent]:
    """An `issue` event → one event keyed by `repo:action:issue-number`."""

    raw = payload.get("issue")
    if not isinstance(raw, dict):
        return []
    issue = minimal_issue(raw)
    action = str(payload.get("action") or "updated")
    occurred_at = parse_timestamp(raw.get("updated_at") or datetime.now(UTC))
    return [
        ActivityEvent(
            source=ActivitySource.GITHUB,
            occurred_at=occurred_at,
            minutes=max(0, int(minutes)),
            title=clamp_text(f"Issue #{issue.number} {issue.title}", 200),
            external_id=f"github:{_repository(payload)}:{action}:issue-{issue.number}",
            summary=(
                f"GitHub Issue #{issue.number} {action}：{issue.title} "
                f"[{issue.state}] labels={','.join(issue.labels) or 'none'}"
            ),
        )
    ]


def parse_github(
    payload: dict[str, Any], *, minutes: int = DEFAULT_MINUTES_PER_COMMIT
) -> list[ActivityEvent]:
    """Dispatch on the webhook shape: `pull_request`, `issue` or push (`commits`)."""

    if "pull_request" in payload:
        return parse_github_pull_request(payload, minutes=minutes)
    if "issue" in payload and "commits" not in payload:
        return parse_github_issue(payload, minutes=minutes)
    return parse_github_push(payload, minutes_per_commit=minutes)
