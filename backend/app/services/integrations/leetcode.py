# Copied from jinzcdev/leetcode-mcp-server (MIT)，src/leetcode/question-lookup-api.ts + src/leetcode/leetcode-global-service.ts + src/leetcode/leetcode-cn-service.ts，然后按 GoalRoute 适配。
"""LeetCode accepted-submission parsing (global leetcode.com and leetcode.cn).

Ported from the TypeScript MCP server:
* `normalizeQuestionIds`, `comparisonKey` and the exact frontend-id match in
  `resolveQuestionsByFrontendId` come from `question-lookup-api.ts`. The
  GoalRoute version takes the already-fetched GraphQL `data` (aliases
  `q0`..`qN`, built there by `buildQuestionLookupQuery`) instead of running
  the request.
* The accepted-submission field list (`id`, `title`, `titleSlug`, `time`,
  `timestamp`, `statusDisplay`, `lang`) is the `recentAcSubmissionList`
  selection in `leetcode-global-service.ts`; leetcode.cn's public
  `recentSubmissionList` adds `frontendId`.
"""

from __future__ import annotations

from typing import Any

from app.services.integrations.events import (
    ActivityEvent,
    ActivitySource,
    clamp_text,
    parse_timestamp,
)

QUESTION_LOOKUP_ALIAS_PREFIX = "q"
ACCEPTED_STATUSES = frozenset({"Accepted", "AC"})
DEFAULT_MINUTES_PER_PROBLEM = 30


def normalize_question_ids(question_ids: list[object]) -> list[str]:
    """Port of `normalizeQuestionIds`: trim, drop blanks, dedupe case/space-insensitively."""

    seen: set[str] = set()
    normalized: list[str] = []
    for raw in question_ids:
        if not isinstance(raw, str | int):
            continue
        question_id = str(raw).strip()
        if not question_id:
            continue
        key = comparison_key(question_id)
        if key in seen:
            continue
        seen.add(key)
        normalized.append(question_id)
    return normalized


def comparison_key(question_id: str) -> str:
    """Port of `comparisonKey`: "LCP 82", "lcp82" and "LCP  82" are the same id."""

    return "".join(question_id.split()).lower()


def find_question_match(questions: object, frontend_id: str) -> dict[str, Any] | None:
    """Port of the `questions.find(...)` inside `resolveQuestionsByFrontendId`.

    A question counts only when its `questionFrontendId` matches exactly
    (ignoring whitespace and case); fuzzy title matches are discarded.
    """

    if not isinstance(questions, list):
        return None
    for question in questions:
        if not isinstance(question, dict):
            continue
        if comparison_key(str(question.get("questionFrontendId"))) == comparison_key(
            frontend_id
        ):
            return question
    return None


def iter_lookup_questions(lookup: object) -> list[dict[str, Any]]:
    """Flatten a `problemsetQuestionListV2` response into its question rows.

    Accepts the GraphQL envelope `{"data": {"q0": {"questions": [...]}}}`, the
    bare alias map, or already-flattened `{"questions": [...]}` / list rows.
    """

    if lookup is None:
        return []
    node: object = lookup
    if isinstance(node, dict) and isinstance(node.get("data"), dict):
        node = node["data"]
    if isinstance(node, dict) and isinstance(node.get("questions"), list):
        node = node["questions"]
    if isinstance(node, list):
        return [item for item in node if isinstance(item, dict)]
    if isinstance(node, dict):
        rows: list[dict[str, Any]] = []
        for alias, block in node.items():
            if not alias.startswith(QUESTION_LOOKUP_ALIAS_PREFIX) or not isinstance(
                block, dict
            ):
                continue
            questions = block.get("questions")
            if isinstance(questions, list):
                rows.extend(item for item in questions if isinstance(item, dict))
        return rows
    return []


def resolve_questions_by_frontend_id(
    lookup: object, question_ids: list[object]
) -> tuple[list[dict[str, Any]], list[str]]:
    """Port of `resolveQuestionsByFrontendId` without the network round-trip.

    Returns `(resolved, unresolved)`; `resolved` keeps the input order and each
    entry is the raw question row (`questionFrontendId`, `titleSlug`, `title`,
    `difficulty`, `paidOnly`).
    """

    ids = normalize_question_ids(question_ids)
    by_key = {
        comparison_key(str(question.get("questionFrontendId"))): question
        for question in iter_lookup_questions(lookup)
    }
    resolved: list[dict[str, Any]] = []
    unresolved: list[str] = []
    for question_id in ids:
        match = by_key.get(comparison_key(question_id))
        if match is None:
            unresolved.append(question_id)
        else:
            resolved.append(match)
    return resolved, unresolved


def _difficulty_index(lookup: object) -> dict[str, str]:
    """Map `titleSlug` and `comparison_key(frontendId)` to difficulty."""

    index: dict[str, str] = {}
    for question in iter_lookup_questions(lookup):
        difficulty = question.get("difficulty")
        slug = question.get("titleSlug")
        frontend_id = question.get("questionFrontendId")
        if not isinstance(difficulty, str) or not difficulty:
            continue
        if isinstance(slug, str) and slug:
            index[slug] = difficulty
        if frontend_id is not None:
            index[comparison_key(str(frontend_id))] = difficulty
    return index


def _submissions(payload: object) -> list[object]:
    node: object = payload
    if isinstance(node, dict) and isinstance(node.get("data"), dict):
        node = node["data"]
    if isinstance(node, dict):
        for key in ("recentAcSubmissionList", "recentSubmissionList"):
            if isinstance(node.get(key), list):
                return node[key]
        return []
    return node if isinstance(node, list) else []


def parse_leetcode(
    payload: object,
    *,
    lookup: object | None = None,
    minutes_per_problem: int = DEFAULT_MINUTES_PER_PROBLEM,
) -> list[ActivityEvent]:
    """Turn accepted submissions into one event per problem (deduped by id).

    `payload` is the GraphQL response for `recentAcSubmissionList` (global)
    or `recentSubmissionList` (leetcode.cn), or the bare list. `lookup` is an
    optional `problemsetQuestionListV2` response used to attach difficulty;
    without it the difficulty is reported as `unknown`.
    """

    difficulties = _difficulty_index(lookup)
    events: list[ActivityEvent] = []
    seen: set[str] = set()
    for item in _submissions(payload):
        if not isinstance(item, dict):
            continue
        if str(item.get("statusDisplay") or "Accepted") not in ACCEPTED_STATUSES:
            continue
        raw_id = item.get("id")
        external = f"leetcode:{raw_id}" if raw_id is not None else f"leetcode:{item.get('timestamp')}"
        if external in seen:
            continue
        seen.add(external)
        title = str(item.get("title") or "").strip() or "Untitled problem"
        slug = item.get("titleSlug")
        difficulty_key = (
            comparison_key(str(item["frontendId"]))
            if item.get("frontendId") is not None
            else comparison_key(str(slug)) if isinstance(slug, str) else ""
        )
        difficulty = difficulties.get(difficulty_key, "unknown")
        occurred_at = parse_timestamp(
            item["timestamp"] if item.get("timestamp") is not None else item.get("time", 0)
        )
        frontend_id = item.get("frontendId")
        label = f"{frontend_id}. {title}" if frontend_id is not None else title
        events.append(
            ActivityEvent(
                source=ActivitySource.LEETCODE,
                occurred_at=occurred_at,
                minutes=max(0, int(minutes_per_problem)),
                title=clamp_text(title, 200),
                external_id=external,
                summary=(
                    f"力扣 AC {label} [{difficulty}] lang={item.get('lang') or 'unknown'} "
                    f"at={occurred_at.isoformat()}"
                ),
            )
        )
    events.sort(key=lambda event: (event.occurred_at, event.external_id))
    return events
