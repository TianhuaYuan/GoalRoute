"""SM-2 spaced-repetition review card routes (Wave 2 B3, Contract §5.4).

Every read and write is strictly scoped to the authenticated session user;
cross-user references to goals, tasks, or review cards always return
``404 RESOURCE_NOT_FOUND``. Scheduling delegates directly to the pure SM-2
module ``app.services.memory.sm2``.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.channels_telemetry import ReviewCard
from app.models.entities import Goal, Task, User
from app.services.memory import sm2

router = APIRouter(prefix="/learning", tags=["learning"])

GOAL_NOT_FOUND = "The goal does not exist."
TASK_NOT_FOUND = "The task does not exist."
CARD_NOT_FOUND = "The review card does not exist."


class ReviewCardCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    goalId: str | None = Field(default=None, min_length=1, max_length=64)
    taskId: str | None = Field(default=None, min_length=1, max_length=64)
    front: str = Field(min_length=1, max_length=2000)
    back: str = Field(min_length=1, max_length=4000)


class ReviewCardGradeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    quality: int = Field(ge=sm2.MIN_GRADE, le=sm2.MAX_GRADE, strict=True)


class ReviewCardOut(BaseModel):
    cardId: str
    goalId: str | None
    taskId: str | None
    front: str
    back: str
    easinessFactor: float
    intervalDays: int
    repetitions: int
    dueDate: date


class DueReviewCardsResponse(BaseModel):
    dueCount: int
    items: list[ReviewCardOut]


class ReviewCardGradeResponse(BaseModel):
    cardId: str
    easinessFactor: float
    intervalDays: int
    repetitions: int
    nextDueDate: date


def _user_zone(user: User) -> ZoneInfo:
    try:
        return ZoneInfo(user.timezone) if user.timezone else USER_TIMEZONE
    except (ZoneInfoNotFoundError, ValueError):
        return USER_TIMEZONE


def _user_today(user: User) -> tuple[date, ZoneInfo]:
    zone = _user_zone(user)
    return datetime.now(UTC).astimezone(zone).date(), zone


def _owned_goal(session: Session, goal_public_id: str, user_id: int) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND)
    return goal


def _owned_task(session: Session, task_public_id: str, user_id: int) -> tuple[Task, Goal]:
    row = session.execute(
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Task.public_id == task_public_id, Goal.user_id == user_id)
    ).one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", TASK_NOT_FOUND)
    return row[0], row[1]


def _card_out(
    card: ReviewCard,
    goal_public_id: str | None,
    task_public_id: str | None,
) -> ReviewCardOut:
    return ReviewCardOut(
        cardId=card.public_id,
        goalId=goal_public_id,
        taskId=task_public_id,
        front=card.front,
        back=card.back,
        easinessFactor=round(card.easiness_factor, 4),
        intervalDays=card.interval_days,
        repetitions=card.repetitions,
        dueDate=card.due_date,
    )


@router.get("/review-cards/due", response_model=DueReviewCardsResponse)
def list_due_review_cards(
    request: Request,
    goalId: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> DueReviewCardsResponse:
    """Return due review cards (dueDate <= today) for the current user."""

    today, _ = _user_today(user)
    normalized_goal_id = goalId.strip() if goalId else None

    with session_scope(request.app.state.session_factory) as session:
        query = select(ReviewCard).where(
            ReviewCard.user_id == user.id,
            ReviewCard.due_date <= today,
        )
        if normalized_goal_id is not None:
            goal = _owned_goal(session, normalized_goal_id, user.id)
            query = query.where(ReviewCard.goal_id == goal.id)

        cards = (
            session.execute(
                query.order_by(ReviewCard.due_date.asc(), ReviewCard.id.asc())
            )
            .scalars()
            .all()
        )

        goal_ids = {card.goal_id for card in cards if card.goal_id is not None}
        task_ids = {card.task_id for card in cards if card.task_id is not None}

        goal_public_ids: dict[int, str] = {}
        if goal_ids:
            goal_public_ids = {
                row.id: row.public_id
                for row in session.execute(
                    select(Goal.id, Goal.public_id).where(Goal.id.in_(goal_ids))
                )
            }

        task_public_ids: dict[int, str] = {}
        if task_ids:
            task_public_ids = {
                row.id: row.public_id
                for row in session.execute(
                    select(Task.id, Task.public_id).where(Task.id.in_(task_ids))
                )
            }

        items = [
            _card_out(
                card,
                goal_public_ids.get(card.goal_id) if card.goal_id is not None else None,
                task_public_ids.get(card.task_id) if card.task_id is not None else None,
            )
            for card in cards
        ]

    return DueReviewCardsResponse(dueCount=len(items), items=items)


@router.post("/review-cards", status_code=201, response_model=ReviewCardOut)
def create_review_card(
    payload: ReviewCardCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ReviewCardOut:
    """Create a new SM-2 review card immediately due for initial review."""

    today, _ = _user_today(user)

    with session_scope(request.app.state.session_factory) as session:
        resolved_goal: Goal | None = None
        resolved_task: Task | None = None

        if payload.goalId is not None:
            resolved_goal = _owned_goal(session, payload.goalId, user.id)

        if payload.taskId is not None:
            task, task_goal = _owned_task(session, payload.taskId, user.id)
            if resolved_goal is not None and task.goal_id != resolved_goal.id:
                raise ApiError(
                    422,
                    "INVALID_REQUEST",
                    "The task does not belong to the specified goal.",
                    details={
                        "violations": [
                            {
                                "path": "taskId",
                                "code": "TASK_GOAL_MISMATCH",
                                "message": "taskId does not belong to the specified goalId.",
                            }
                        ]
                    },
                )
            resolved_task = task
            if resolved_goal is None:
                resolved_goal = task_goal

        card = ReviewCard(
            user_id=user.id,
            goal_id=resolved_goal.id if resolved_goal is not None else None,
            task_id=resolved_task.id if resolved_task is not None else None,
            front=payload.front,
            back=payload.back,
            easiness_factor=sm2.INITIAL_EASINESS,
            interval_days=1,
            repetitions=0,
            due_date=today,
        )
        session.add(card)
        session.commit()
        session.refresh(card)

        return _card_out(
            card,
            resolved_goal.public_id if resolved_goal is not None else None,
            resolved_task.public_id if resolved_task is not None else None,
        )


@router.post("/review-cards/{cardId}/grade", response_model=ReviewCardGradeResponse)
def grade_review_card(
    cardId: str,
    payload: ReviewCardGradeRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ReviewCardGradeResponse:
    """Grade a review card (0..5) using SM-2 and persist the updated schedule."""

    today, zone = _user_today(user)
    now = datetime.now(UTC)

    with session_scope(request.app.state.session_factory) as session:
        card = session.execute(
            select(ReviewCard)
            .where(ReviewCard.public_id == cardId, ReviewCard.user_id == user.id)
            .with_for_update()
        ).scalar_one_or_none()
        if card is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", CARD_NOT_FOUND)

        last_reviewed_date: date | None = None
        if card.last_reviewed_at is not None:
            ts = (
                card.last_reviewed_at
                if card.last_reviewed_at.tzinfo is not None
                else card.last_reviewed_at.replace(tzinfo=UTC)
            )
            last_reviewed_date = ts.astimezone(zone).date()

        sm2_card = sm2.ReviewCard(
            id=card.public_id,
            front=card.front,
            back=card.back,
            repetitions=card.repetitions,
            easiness=card.easiness_factor,
            interval_days=card.interval_days,
            due_date=card.due_date,
            last_reviewed=last_reviewed_date,
        )
        updated = sm2.schedule(sm2_card, grade=payload.quality, reviewed_on=today)
        next_due = updated.due_date if updated.due_date is not None else today

        card.easiness_factor = round(updated.easiness, 4)
        card.interval_days = updated.interval_days
        card.repetitions = updated.repetitions
        card.due_date = next_due
        card.last_reviewed_at = now
        session.commit()
        session.refresh(card)

        return ReviewCardGradeResponse(
            cardId=card.public_id,
            easinessFactor=card.easiness_factor,
            intervalDays=card.interval_days,
            repetitions=card.repetitions,
            nextDueDate=card.due_date,
        )
