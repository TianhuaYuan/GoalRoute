"""Read-only, user-scoped observations for the assistant entry point."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import User
from app.services.goal_draft import GoalDraft, extract_goal_draft
from app.services.model_settings import runtime_settings
from app.services.observations import due_soon_window, goal_observations
from app.services.providers import ProviderError

router = APIRouter(prefix="/assistant", tags=["assistant"])


class GoalObservation(BaseModel):
    goalId: str
    goalTitle: str
    blockedCount: int
    overdueCount: int
    dueTodayCount: int
    dueSoonCount: int


class ObservationResponse(BaseModel):
    generatedAt: datetime
    today: date
    timezone: str
    dueSoonDays: int
    items: list[GoalObservation]


class AssistantPreferences(BaseModel):
    dueSoonDays: int | None
    effectiveDueSoonDays: int


class AssistantPreferencesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dueSoonDays: int | None = Field(ge=0, le=30, strict=True)
    expectedDueSoonDays: int | None = Field(default=None, ge=0, le=30, strict=True)


class GoalDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=4000)


@router.post("/goal-draft", response_model=GoalDraft)
def create_goal_draft(payload: GoalDraftRequest, request: Request,
                      user: User = Depends(require_user_with_csrf)) -> GoalDraft:
    try:
        zone = ZoneInfo(user.timezone) if user.timezone else USER_TIMEZONE
    except (ZoneInfoNotFoundError, ValueError):
        zone = USER_TIMEZONE
    with session_scope(request.app.state.session_factory) as session:
        settings = runtime_settings(request.app.state.settings, session)
    try:
        return extract_goal_draft(settings, payload.text, datetime.now(UTC).astimezone(zone).date(), str(zone))
    except ProviderError as exc:
        raise ApiError(502, "GOAL_DRAFT_FAILED", str(exc)) from None


@router.get("/preferences", response_model=AssistantPreferences)
def get_preferences(request: Request, user: User = Depends(require_user)) -> AssistantPreferences:
    return AssistantPreferences(dueSoonDays=user.assistant_due_soon_days,
                                effectiveDueSoonDays=due_soon_window(user, request.app.state.settings.due_soon_days))


@router.put("/preferences", response_model=AssistantPreferences)
def update_preferences(payload: AssistantPreferencesUpdate, request: Request,
                       user: User = Depends(require_user_with_csrf)) -> AssistantPreferences:
    with session_scope(request.app.state.session_factory) as session:
        current = session.execute(select(User).where(User.id == user.id).with_for_update()).scalar_one()
        if "expectedDueSoonDays" in payload.model_fields_set and current.assistant_due_soon_days != payload.expectedDueSoonDays:
            raise ApiError(409, "PREFERENCE_CONFLICT", "提醒设置已变化，请重新提出请求。")
        current.assistant_due_soon_days = payload.dueSoonDays
        session.commit()
        return AssistantPreferences(dueSoonDays=current.assistant_due_soon_days,
                                    effectiveDueSoonDays=due_soon_window(current, request.app.state.settings.due_soon_days))


@router.get("/observations", response_model=ObservationResponse)
def observations(request: Request, user: User = Depends(require_user)) -> ObservationResponse:
    try:
        zone = ZoneInfo(user.timezone) if user.timezone else USER_TIMEZONE
    except (ZoneInfoNotFoundError, ValueError):
        zone = USER_TIMEZONE
    now = datetime.now(UTC)
    today = now.astimezone(zone).date()
    due_soon_days = due_soon_window(user, request.app.state.settings.due_soon_days)
    with session_scope(request.app.state.session_factory) as session:
        items = goal_observations(session, user.id, today, due_soon_days)
    return ObservationResponse(generatedAt=now, today=today, timezone=str(zone), dueSoonDays=due_soon_days, items=[
        GoalObservation.model_validate(item) for item in items
    ])
