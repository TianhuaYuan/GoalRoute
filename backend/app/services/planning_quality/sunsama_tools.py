# Copied from kaijiabo/open-sunsama (Open Sunsama Non-Commercial License)，mcp/src/lib/define-tool.ts:39-158 TOOL_METADATA + annotations，然后按 GoalRoute 适配。
"""工具分级：每个工具的 read-only / destructive / idempotent 标记与所需 scope。

TOOL_METADATA 表原样复制（47 个 MCP 工具），Zod 注册逻辑换成纯函数：
`tool_annotations()` 产出与 MCP `annotations` 字段完全一致的值。
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ToolScope = Literal[
    "tasks:read",
    "tasks:write",
    "time-blocks:read",
    "time-blocks:write",
    "calendar:read",
    "ideas:read",
    "ideas:write",
    "user:read",
    "user:write",
]


class ToolMetadata(BaseModel):
    """define-tool.ts 的 ToolMetadata：标题、scope 与三个行为标记。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    title: str = Field(min_length=1)
    scopes: tuple[ToolScope, ...] = Field(min_length=1)
    read_only: bool = False
    destructive: bool = False
    idempotent: bool = False


# --- Tasks ---
TOOL_METADATA: dict[str, ToolMetadata] = {
    "list_tasks": ToolMetadata(title="List tasks", scopes=("tasks:read",), read_only=True),
    "get_task": ToolMetadata(title="Get task", scopes=("tasks:read",), read_only=True),
    "create_task": ToolMetadata(title="Create task", scopes=("tasks:write",)),
    "update_task": ToolMetadata(title="Update task", scopes=("tasks:write",), idempotent=True),
    "complete_task": ToolMetadata(title="Complete task", scopes=("tasks:write",), idempotent=True),
    "uncomplete_task": ToolMetadata(title="Reopen task", scopes=("tasks:write",), idempotent=True),
    "delete_task": ToolMetadata(title="Delete task", scopes=("tasks:write",), destructive=True, idempotent=True),
    "schedule_task": ToolMetadata(title="Schedule task", scopes=("tasks:write",), idempotent=True),
    "reorder_tasks": ToolMetadata(title="Reorder tasks", scopes=("tasks:write",), idempotent=True),
    # --- Projects ---
    "list_projects": ToolMetadata(title="List projects", scopes=("tasks:read",), read_only=True),
    "create_project": ToolMetadata(title="Create project", scopes=("tasks:write",)),
    "update_project": ToolMetadata(title="Update project", scopes=("tasks:write",), idempotent=True),
    "delete_project": ToolMetadata(title="Delete project", scopes=("tasks:write",), destructive=True, idempotent=True),
    # --- Subtasks ---
    "list_subtasks": ToolMetadata(title="List subtasks", scopes=("tasks:read",), read_only=True),
    "create_subtask": ToolMetadata(title="Create subtask", scopes=("tasks:write",)),
    "toggle_subtask": ToolMetadata(title="Toggle subtask", scopes=("tasks:write",)),
    "update_subtask": ToolMetadata(title="Update subtask", scopes=("tasks:write",), idempotent=True),
    "delete_subtask": ToolMetadata(title="Delete subtask", scopes=("tasks:write",), destructive=True, idempotent=True),
    # --- Time blocks ---
    "list_time_blocks": ToolMetadata(title="List time blocks", scopes=("time-blocks:read",), read_only=True),
    "get_time_block": ToolMetadata(title="Get time block", scopes=("time-blocks:read",), read_only=True),
    "create_time_block": ToolMetadata(title="Create time block", scopes=("time-blocks:write",)),
    "update_time_block": ToolMetadata(title="Update time block", scopes=("time-blocks:write",), idempotent=True),
    "delete_time_block": ToolMetadata(
        title="Delete time block", scopes=("time-blocks:write",), destructive=True, idempotent=True
    ),
    "link_task_to_time_block": ToolMetadata(
        title="Link task to time block", scopes=("time-blocks:write",), idempotent=True
    ),
    "get_schedule_for_day": ToolMetadata(
        title="Get schedule for a day", scopes=("time-blocks:read", "calendar:read"), read_only=True
    ),
    # --- Calendar events (synced from Google, Outlook, iCloud) ---
    "list_calendar_events": ToolMetadata(title="List calendar events", scopes=("calendar:read",), read_only=True),
    # --- Ideas ---
    "bulk_ideas": ToolMetadata(title="Bulk manage Ideas", scopes=("ideas:write",), destructive=True),
    "get_idea": ToolMetadata(title="Get idea", scopes=("ideas:read",), read_only=True),
    "list_idea_boards": ToolMetadata(title="List idea boards", scopes=("ideas:read",), read_only=True),
    "create_idea_board": ToolMetadata(title="Create idea board", scopes=("ideas:write",)),
    "update_idea_board": ToolMetadata(title="Update idea board", scopes=("ideas:write",), idempotent=True),
    "delete_idea_board": ToolMetadata(title="Delete idea board", scopes=("ideas:write",), destructive=True, idempotent=True),
    "reorder_idea_boards": ToolMetadata(title="Reorder idea boards", scopes=("ideas:write",), idempotent=True),
    "list_idea_columns": ToolMetadata(title="List idea columns", scopes=("ideas:read",), read_only=True),
    "create_idea_column": ToolMetadata(title="Create idea column", scopes=("ideas:write",)),
    "update_idea_column": ToolMetadata(title="Update idea column", scopes=("ideas:write",), idempotent=True),
    "delete_idea_column": ToolMetadata(title="Delete idea column", scopes=("ideas:write",), destructive=True, idempotent=True),
    "reorder_idea_columns": ToolMetadata(title="Reorder idea columns", scopes=("ideas:write",), idempotent=True),
    "list_ideas": ToolMetadata(title="List ideas", scopes=("ideas:read",), read_only=True),
    "create_idea": ToolMetadata(title="Create idea", scopes=("ideas:write",)),
    "update_idea": ToolMetadata(title="Update idea", scopes=("ideas:write",), idempotent=True),
    "delete_idea": ToolMetadata(title="Delete idea", scopes=("ideas:write",), destructive=True, idempotent=True),
    "reorder_ideas": ToolMetadata(title="Reorder ideas", scopes=("ideas:write",), idempotent=True),
    "promote_idea": ToolMetadata(title="Promote idea to task", scopes=("ideas:write", "tasks:write")),
    "list_idea_subtasks": ToolMetadata(title="List idea subtasks", scopes=("ideas:read",), read_only=True),
    "create_idea_subtask": ToolMetadata(title="Create idea subtask", scopes=("ideas:write",)),
    "update_idea_subtask": ToolMetadata(title="Update idea subtask", scopes=("ideas:write",), idempotent=True),
    "delete_idea_subtask": ToolMetadata(title="Delete idea subtask", scopes=("ideas:write",), destructive=True, idempotent=True),
    "reorder_idea_subtasks": ToolMetadata(title="Reorder idea subtasks", scopes=("ideas:write",), idempotent=True),
    # --- User ---
    "get_user_profile": ToolMetadata(title="Get profile", scopes=("user:read",), read_only=True),
    "update_user_profile": ToolMetadata(title="Update profile", scopes=("user:write",), idempotent=True),
}

MCP_TOOL_SCOPES: tuple[ToolScope, ...] = tuple(dict.fromkeys(s for m in TOOL_METADATA.values() for s in m.scopes))


class ToolAnnotations(BaseModel):
    """与 MCP registerTool 的 annotations 字段一致。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    title: str
    readOnlyHint: bool
    destructiveHint: bool
    idempotentHint: bool
    openWorldHint: bool = False  # 工具只触达用户自己的数据


class UnknownToolError(KeyError):
    """TOOL_METADATA 没有登记的工具；与 defineTool 抛出的 Missing TOOL_METADATA entry 等价。"""


def tool_annotations(name: str) -> ToolAnnotations:
    """按工具名取行为标记；未登记时抛 UnknownToolError。"""
    meta = TOOL_METADATA.get(name)
    if meta is None:
        raise UnknownToolError(f'Missing TOOL_METADATA entry for MCP tool "{name}"')
    return ToolAnnotations(
        title=meta.title,
        readOnlyHint=meta.read_only,
        destructiveHint=meta.destructive,
        idempotentHint=meta.idempotent or meta.read_only,
    )


ExecutionPolicy = Literal["auto", "confirm", "read_only"]
"""read_only：只读，可直接执行；auto：写但非破坏性；confirm：破坏性，执行前必须确认。"""


def execution_policy(name: str) -> ExecutionPolicy:
    """按标记映射到 GoalRoute 的执行策略（只读 / 自动 / 需确认）。"""
    annotations = tool_annotations(name)
    if annotations.readOnlyHint:
        return "read_only"
    if annotations.destructiveHint:
        return "confirm"
    return "auto"


def infer_metadata(name: str, *, scopes: tuple[ToolScope, ...]) -> ToolMetadata:
    """GoalRoute 自有工具未登记时的推断规则：list_/get_ 视为只读，delete_/bulk_ 视为破坏性。"""
    lowered = name.lower()
    read_only = lowered.startswith(("list_", "get_", "compute_", "search_"))
    destructive = lowered.startswith(("delete_", "bulk_", "remove_", "purge_"))
    return ToolMetadata(
        title=name.replace("_", " ").capitalize(),
        scopes=scopes,
        read_only=read_only,
        destructive=destructive,
        idempotent=read_only or lowered.startswith(("update_", "complete_", "uncomplete_", "set_", "mark_")),
    )
