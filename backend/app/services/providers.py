"""Pluggable plan providers (ADR-0001 D3).

`MODEL_PROVIDER` selects the implementation:

- `mock` / empty (default): the deterministic local planner. Works with no key.
- `openai`: any OpenAI-compatible `/chat/completions` endpoint (cloud or local
  vLLM/Ollama). Requires `MODEL_API_KEY`, `MODEL_BASE_URL`, `MODEL_NAME`.

Every provider output goes through structural validation. Provider failures
(bad JSON, schema violations, semantic violations, missing config) fall back to
the deterministic planner; the fallback is logged and recorded in the proposal
summary. Keys stay in `.env` and are never written to the database or logs.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any, Protocol

import httpx
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from app.core.config import Settings
from app.core.errors import ApiError
from app.models.entities import Goal
from app.services.planning import design_plan, evaluate_commands

logger = logging.getLogger(__name__)

OPERATIONS = frozenset({"CREATE", "UPDATE", "KEEP", "DELETE"})
ENTITY_TYPES = frozenset({"STAGE", "TASK"})
PROVIDER_NAMES = frozenset({"mock", "deterministic", "openai"})

SYSTEM_PROMPT = """你是 GoalRoute 的计划生成器。根据用户目标与现有计划，输出一个 JSON 对象。
要求：
1. 只输出 JSON，不要 Markdown 代码块，不要解释。
2. 顶层键为 commands，值为数组。
3. commands 中每个元素包含 operation、entityType、targetId、localRef、after、reason。
4. operation 只能是 CREATE / UPDATE / KEEP；不接受 DELETE。
5. 现有每个 stage 与 task 必须出现且仅出现一次（不修改用 KEEP，修改用 UPDATE 并给 after）。
6. CREATE 必须给 localRef（本次内唯一）且 targetId 为 null；UPDATE/KEEP 必须给 targetId 且 localRef 为 null。
7. TASK 的 after 必须包含 title、status、dueDate（YYYY-MM-DD）、priority、plannedMinutes、completionCriteria。
8. 任务日期不得晚于目标截止日期；不要新增超过 12 个任务。
"""


class ProviderError(RuntimeError):
    """Provider could not produce a usable plan; callers may fall back."""


class TransientProviderError(ProviderError):
    """Retryable provider failure (HTTP 429/5xx or transport error)."""


RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})
PROVIDER_MAX_ATTEMPTS = 3


@retry(
    retry=retry_if_exception_type((TransientProviderError, httpx.TransportError)),
    stop=stop_after_attempt(PROVIDER_MAX_ATTEMPTS),
    wait=wait_exponential(multiplier=0.2, max=1.5),
    reraise=True,
)
def _post_chat(
    client: httpx.Client,
    endpoint: str,
    headers: dict[str, str],
    body: dict[str, Any],
) -> httpx.Response:
    """POST once per attempt; 429/5xx and transport errors are retried upstream."""

    response = client.post(endpoint, headers=headers, json=body)
    if response.status_code in RETRYABLE_STATUS:
        raise TransientProviderError(f"provider returned HTTP {response.status_code}")
    return response


class PlanProvider(Protocol):
    name: str

    def plan(self, goal: Goal, snapshot: dict[str, Any]) -> list[dict[str, Any]]: ...


def _command(
    operation: str,
    entity_type: str,
    *,
    target_id: str | None = None,
    local_ref: str | None = None,
    after: dict[str, Any] | None = None,
    reason: str = "",
) -> dict[str, Any]:
    return {
        "operation": operation,
        "entityType": entity_type,
        "targetId": target_id,
        "localRef": local_ref,
        "after": after,
        "reason": reason,
    }


def validate_command_shape(payload: Any) -> list[dict[str, Any]]:
    """Normalize provider output to the command shape `evaluate_commands` expects.

    This is structural validation only; semantic checks (ownership, uniqueness,
    completed-task rules) stay in `evaluate_commands`.
    """

    if isinstance(payload, dict) and "commands" in payload:
        payload = payload["commands"]
    if not isinstance(payload, list) or not payload:
        raise ProviderError("commands must be a non-empty JSON array")

    normalized: list[dict[str, Any]] = []
    seen_refs: set[str] = set()
    for index, item in enumerate(payload):
        if not isinstance(item, dict):
            raise ProviderError(f"commands[{index}] must be an object")
        operation = item.get("operation")
        entity_type = item.get("entityType")
        if operation not in OPERATIONS:
            raise ProviderError(f"commands[{index}].operation is not allowed: {operation!r}")
        if operation == "DELETE":
            raise ProviderError(f"commands[{index}] uses DELETE, which is not supported")
        if entity_type not in ENTITY_TYPES:
            raise ProviderError(f"commands[{index}].entityType is not allowed: {entity_type!r}")

        target_id = item.get("targetId")
        local_ref = item.get("localRef")
        after = item.get("after")
        reason = item.get("reason") or ""

        if operation == "CREATE":
            if not isinstance(local_ref, str) or not local_ref:
                raise ProviderError(f"commands[{index}].localRef is required for CREATE")
            if target_id not in (None, ""):
                raise ProviderError(f"commands[{index}].targetId must be null for CREATE")
            if local_ref in seen_refs:
                raise ProviderError(f"commands[{index}].localRef is duplicated: {local_ref}")
            if not isinstance(after, dict) or not after:
                raise ProviderError(f"commands[{index}].after is required for CREATE")
            seen_refs.add(local_ref)
            target_id = None
        else:
            if not isinstance(target_id, str) or not target_id:
                raise ProviderError(f"commands[{index}].targetId is required for {operation}")
            if local_ref not in (None, ""):
                raise ProviderError(f"commands[{index}].localRef must be null for {operation}")
            if operation == "UPDATE" and (not isinstance(after, dict) or not after):
                raise ProviderError(f"commands[{index}].after is required for UPDATE")
            local_ref = None

        normalized.append(
            _command(
                operation,
                entity_type,
                target_id=target_id,
                local_ref=local_ref,
                after=dict(after) if isinstance(after, dict) else None,
                reason=str(reason),
            )
        )
    return normalized


class DeterministicProvider:
    """Wraps the local deterministic planner. Default; no network, no key."""

    name = "deterministic"

    def plan(self, goal: Goal, snapshot: dict[str, Any]) -> list[dict[str, Any]]:
        return design_plan(goal, snapshot)


class MockProvider:
    """Deterministic planner with an explicit mock label (for demos/tests)."""

    name = "mock"

    def plan(self, goal: Goal, snapshot: dict[str, Any]) -> list[dict[str, Any]]:
        return design_plan(goal, snapshot)


def build_user_prompt(goal: Goal, snapshot: dict[str, Any]) -> str:
    goal_fields = {
        "title": goal.title,
        "description": goal.description,
        "category": goal.category,
        "priority": goal.priority,
        "dueDate": goal.due_date.isoformat() if goal.due_date else None,
        "weeklyAvailableMinutes": goal.weekly_available_minutes,
        "completionCriteria": goal.completion_criteria,
    }
    existing = {
        "stages": snapshot.get("stages", []),
        "tasks": snapshot.get("tasks", []),
    }
    return (
        "目标字段：\n"
        f"{json.dumps(goal_fields, ensure_ascii=False, indent=2)}\n\n"
        "现有计划（必须全部出现一次，KEEP 或 UPDATE）：\n"
        f"{json.dumps(existing, ensure_ascii=False, indent=2)}\n"
    )


class OpenAICompatibleProvider:
    """OpenAI-compatible chat completions with JSON-object output."""

    name = "openai"

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        timeout_seconds: int = 30,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._endpoint = base_url.rstrip("/") + "/chat/completions"
        self._api_key = api_key
        self._model = model
        self._timeout = timeout_seconds
        self._transport = transport

    def plan(self, goal: Goal, snapshot: dict[str, Any]) -> list[dict[str, Any]]:
        body = {
            "model": self._model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": build_user_prompt(goal, snapshot)},
            ],
        }
        try:
            with httpx.Client(timeout=self._timeout, transport=self._transport) as client:
                response = _post_chat(
                    client,
                    self._endpoint,
                    {
                        "Authorization": f"Bearer {self._api_key}",
                        "Content-Type": "application/json",
                    },
                    body,
                )
        except TransientProviderError as exc:
            raise ProviderError(str(exc)) from exc
        except httpx.HTTPError as exc:
            raise ProviderError(f"provider request failed: {type(exc).__name__}") from exc

        if response.status_code >= 400:
            raise ProviderError(f"provider returned HTTP {response.status_code}")
        try:
            message = response.json()["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise ProviderError("provider response is not a chat completion") from exc
        text = message.strip()
        if text.startswith("```"):
            text = text.strip("`")
            if text.startswith("json"):
                text = text[4:]
        try:
            payload = json.loads(text)
        except json.JSONDecodeError as exc:
            raise ProviderError("provider output is not valid JSON") from exc
        return validate_command_shape(payload)


def build_provider(settings: Settings) -> PlanProvider:
    name = (settings.model_provider or "mock").strip().lower()
    if name not in PROVIDER_NAMES:
        raise ProviderError(f"unknown MODEL_PROVIDER: {settings.model_provider!r}")
    if name in {"mock", "deterministic"}:
        return MockProvider() if name == "mock" else DeterministicProvider()
    if not settings.model_api_key or not settings.model_base_url or not settings.model_name:
        raise ProviderError("openai provider requires MODEL_API_KEY, MODEL_BASE_URL, MODEL_NAME")
    return OpenAICompatibleProvider(
        base_url=settings.model_base_url,
        api_key=settings.model_api_key,
        model=settings.model_name,
        timeout_seconds=settings.model_timeout_seconds,
    )


def describe_provider(settings: Settings) -> dict[str, Any]:
    """Read-only description of the planner provider for this process.

    Never sends a request: it only resolves the configured name the same way
    `build_provider` does, so a status check costs no quota. `networkEgress`
    is true only when a planning request would actually call an external
    endpoint; booleans say whether each input is present, never their value.
    """

    configured = (settings.model_provider or "mock").strip().lower()
    status: dict[str, Any] = {
        "configured": configured,
        "effective": "deterministic",
        "fallback": False,
        "fallbackReason": None,
        "apiKeyConfigured": bool(settings.model_api_key),
        "baseUrlConfigured": bool(settings.model_base_url),
        "modelNameConfigured": bool(settings.model_name),
        "networkEgress": False,
    }
    try:
        provider = build_provider(settings)
    except ProviderError as exc:
        status["fallback"] = True
        status["fallbackReason"] = str(exc)
        return status
    status["effective"] = provider.name
    status["networkEgress"] = provider.name == "openai"
    return status


TraceStep = dict[str, Any]


def _elapsed_ms(started: float) -> int:
    return max(0, int((time.perf_counter() - started) * 1000))


def _record_trace(
    trace: list[TraceStep] | None,
    step: str,
    status: str,
    started: float,
    provider: str | None,
    detail: dict[str, Any] | None = None,
) -> None:
    """Append one pipeline observation; never stores prompts or raw output."""

    if trace is None:
        return
    trace.append(
        {
            "step": step,
            "status": status,
            "provider": provider,
            "durationMs": _elapsed_ms(started),
            "detail": detail or {},
        }
    )


def _fallback_plan(
    goal: Goal,
    snapshot: dict[str, Any],
    trace: list[TraceStep] | None,
    reason: str,
    *,
    emit_plan_step: bool,
    plan_reason_provider: str | None = "deterministic",
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str]:
    started = time.perf_counter()
    commands = design_plan(goal, snapshot)
    if emit_plan_step:
        _record_trace(
            trace,
            "PROVIDER_PLAN",
            "FALLBACK",
            started,
            plan_reason_provider,
            {"reason": reason, "commandCount": len(commands)},
        )
    started = time.perf_counter()
    normalized = validate_command_shape(commands)
    _record_trace(
        trace,
        "VALIDATE_COMMANDS",
        "OK",
        started,
        "deterministic",
        {"commandCount": len(normalized)},
    )
    started = time.perf_counter()
    diffs = evaluate_commands(normalized, snapshot)
    _record_trace(
        trace,
        "EVALUATE_DIFFS",
        "OK",
        started,
        "deterministic",
        {"diffCount": len(diffs)},
    )
    return normalized, diffs, f"deterministic(fallback={reason})"


def generate_plan(
    settings: Settings,
    goal: Goal,
    snapshot: dict[str, Any],
    *,
    trace: list[TraceStep] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str]:
    """Return `(commands, diffs, provider_label)`.

    Tries the configured provider; on any provider or validation failure falls
    back to the deterministic planner. The label is stored with the proposal so
    the fallback is visible without schema changes.

    When `trace` is provided, pipeline metadata (step name, status, provider,
    duration, counts and failure reason) is appended for R5. No prompt text or
    raw model output is ever recorded.
    """

    started = time.perf_counter()
    try:
        provider = build_provider(settings)
    except ProviderError as exc:
        reason = str(exc)
        _record_trace(trace, "PROVIDER_SELECT", "FAILED", started, None, {"reason": reason})
        logger.warning("plan provider fell back to deterministic planner: %s", reason)
        return _fallback_plan(goal, snapshot, trace, reason, emit_plan_step=True)

    _record_trace(
        trace,
        "PROVIDER_SELECT",
        "OK",
        started,
        provider.name,
        {"configured": (settings.model_provider or "mock")},
    )

    started = time.perf_counter()
    try:
        commands = provider.plan(goal, snapshot)
    except (ProviderError, ApiError) as exc:
        reason = getattr(exc, "code", None) or str(exc)
        _record_trace(
            trace, "PROVIDER_PLAN", "FALLBACK", started, provider.name, {"reason": reason}
        )
        logger.warning("plan provider fell back to deterministic planner: %s", reason)
        return _fallback_plan(goal, snapshot, trace, reason, emit_plan_step=False)
    _record_trace(
        trace,
        "PROVIDER_PLAN",
        "OK",
        started,
        provider.name,
        {"commandCount": len(commands) if isinstance(commands, list) else None},
    )

    started = time.perf_counter()
    try:
        normalized = validate_command_shape(commands)
    except ProviderError as exc:
        reason = str(exc)
        _record_trace(
            trace, "VALIDATE_COMMANDS", "FAILED", started, provider.name, {"reason": reason}
        )
        logger.warning("plan provider fell back to deterministic planner: %s", reason)
        return _fallback_plan(goal, snapshot, trace, reason, emit_plan_step=False)
    _record_trace(
        trace,
        "VALIDATE_COMMANDS",
        "OK",
        started,
        provider.name,
        {"commandCount": len(normalized)},
    )

    started = time.perf_counter()
    try:
        diffs = evaluate_commands(normalized, snapshot)
    except ApiError as exc:
        reason = getattr(exc, "code", None) or "INVALID_COMMANDS"
        _record_trace(
            trace, "EVALUATE_DIFFS", "FAILED", started, provider.name, {"reason": reason}
        )
        logger.warning("plan provider fell back to deterministic planner: %s", reason)
        return _fallback_plan(goal, snapshot, trace, reason, emit_plan_step=False)

    _record_trace(
        trace, "EVALUATE_DIFFS", "OK", started, provider.name, {"diffCount": len(diffs)}
    )
    return normalized, diffs, provider.name
