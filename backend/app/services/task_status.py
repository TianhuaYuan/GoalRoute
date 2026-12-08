"""Shared task status transition rules for direct and conversational updates."""

ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "TODO": frozenset({"IN_PROGRESS", "BLOCKED"}),
    "IN_PROGRESS": frozenset({"TODO", "BLOCKED", "COMPLETED"}),
    "BLOCKED": frozenset({"TODO", "IN_PROGRESS"}),
    "COMPLETED": frozenset({"TODO"}),
}
