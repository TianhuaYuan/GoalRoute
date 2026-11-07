"""演示数据接口的响应结构（仅本机/演示环境可用）。"""

from __future__ import annotations

from pydantic import BaseModel


class DemoSeedOut(BaseModel):
    seeded: bool
    goalIds: list[str]
    goalCount: int
    taskCount: int
    logCount: int


class DemoResetOut(BaseModel):
    removedGoals: int
