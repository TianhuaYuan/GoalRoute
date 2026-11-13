"""Trace persistence invariants (no database required).

`planning_traces.provider` is capped at 32 characters by a CheckConstraint, and
`_persist_trace` commits the whole batch at once. A composite provider label
therefore used to drop every step of a trace without failing the request, which
is exactly the state the fallback path produces. These tests pin the boundary
normalisation so the trace can never be silently emptied again.
"""

from __future__ import annotations

from app.api.routes.planning import TRACE_PROVIDER_MAX, _trace_provider


def test_long_fallback_label_is_split_into_name_and_reason() -> None:
    provider, detail = _trace_provider(
        {
            "provider": "deterministic(fallback=INVALID_PROPOSAL)",
            "detail": {"proposalId": "prop-1"},
        }
    )
    assert provider == "deterministic"
    assert detail["fallbackReason"] == "INVALID_PROPOSAL"
    assert detail["proposalId"] == "prop-1"


def test_plain_provider_label_passes_through_untouched() -> None:
    provider, detail = _trace_provider({"provider": "openai", "detail": {"commandCount": 14}})
    assert provider == "openai"
    assert "fallbackReason" not in detail
    assert detail["commandCount"] == 14


def test_missing_provider_stays_null() -> None:
    provider, detail = _trace_provider({"provider": None, "detail": None})
    assert provider is None
    assert detail == {}


def test_provider_never_exceeds_the_column_limit() -> None:
    provider, _ = _trace_provider({"provider": "x" * 80, "detail": {}})
    assert provider is not None
    assert len(provider) == TRACE_PROVIDER_MAX


def test_explicit_detail_reason_wins_over_the_label_suffix() -> None:
    provider, detail = _trace_provider(
        {
            "provider": "deterministic(fallback=INVALID_PROPOSAL)",
            "detail": {"reason": "PROVIDER_PLAN_FAILED"},
        }
    )
    assert provider == "deterministic"
    # `detail` already carried a reason for the step; `setdefault` keeps it and
    # only records the label suffix when the step had none.
    assert detail["reason"] == "PROVIDER_PLAN_FAILED"
    assert detail["fallbackReason"] == "INVALID_PROPOSAL"
