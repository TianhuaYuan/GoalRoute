# Copied from AstrBotDevs/AstrBot (AGPL-3.0)，astrbot/core/skills/skill_manager.py（``_normalize_skill_name`` / ``_is_valid_skill_name``：
#   技能名必须是安全的单段目录名；``SkillInfo``；``_parse_frontmatter_description``：解析 SKILL.md YAML frontmatter 的 description；
#   ``build_skills_prompt``：技能清单系统提示词的七条规则）。
# 然后按 GoalRoute 适配：不引入 PyYAML，frontmatter 只解析 ``key: value`` 行；提示词改为中文，并把“读取 SKILL.md”改为读取
#   ``app/services/channels/prompts/*.md``；不保留沙箱 / 插件技能目录扫描。
"""技能清单：``prompts/*.md`` 的 frontmatter 解析与系统提示词拼装。"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from pydantic import BaseModel

PROMPTS_DIR = Path(__file__).with_name("prompts")


def normalize_skill_name(name: str | None) -> str:
    """Copied from AstrBot ``_normalize_skill_name``。"""
    return re.sub(r"\s+", "_", str(name or "").strip())


def is_valid_skill_name(name: object) -> bool:
    """Copied from AstrBot ``_is_valid_skill_name``：不能跳出 skills 根目录。"""
    return (
        isinstance(name, str)
        and bool(name.strip())
        and name.rstrip(" .") not in {"", ".", ".."}
        and not any(ch in name for ch in ("/", "\\", "\x00"))
        and Path(name).parts == (name,)
    )


def parse_frontmatter(text: str) -> dict[str, str]:
    """Copied from AstrBot ``_parse_frontmatter_description``，扩展为返回全部 ``key: value``。"""
    lines = text.splitlines()
    # 文件头可以是 ``<!-- Copied from ... -->`` 说明注释（可跨行），frontmatter 紧随其后。
    if lines and lines[0].lstrip().startswith("<!--"):
        while lines:
            line = lines.pop(0)
            if "-->" in line:
                break
    if not lines or lines[0].strip() != "---":
        return {}
    if not lines or lines[0].strip() != "---":
        return {}
    end_idx = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end_idx = i
            break
    if end_idx is None:
        return {}
    out: dict[str, str] = {}
    for line in lines[1:end_idx]:
        match = re.match(r"^([A-Za-z_][\w-]*)\s*:\s*(.*)$", line)
        if match:
            out[match.group(1)] = match.group(2).strip().strip('"').strip("'")
    return out


class SkillInfo(BaseModel):
    """Copied from AstrBot ``SkillInfo``（去掉来源 / 沙箱字段）。"""

    name: str
    description: str = ""
    path: str = ""
    active: bool = True

    @property
    def resource_ref(self) -> str:
        return f"prompt:{self.name}"


def load_prompt(name: str) -> str:
    """读取 ``prompts/<name>.md`` 全文（含 frontmatter）。"""
    if not is_valid_skill_name(name):
        raise ValueError(f"invalid prompt name: {name!r}")
    return (PROMPTS_DIR / f"{name}.md").read_text(encoding="utf-8")


def load_prompt_body(name: str) -> str:
    """去掉 frontmatter 后的正文。"""
    text = load_prompt(name)
    lines = text.splitlines()
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                return "\n".join(lines[i + 1 :]).strip()
    return text.strip()


def list_prompts() -> list[SkillInfo]:
    out: list[SkillInfo] = []
    for path in sorted(PROMPTS_DIR.glob("*.md")):
        meta = parse_frontmatter(path.read_text(encoding="utf-8"))
        out.append(SkillInfo(
            name=meta.get("name") or path.stem,
            description=meta.get("description", ""),
            path=path.name,
            active=meta.get("active", "true").lower() != "false",
        ))
    return out


def build_skills_prompt(skills: list[SkillInfo]) -> str:
    """Copied from AstrBot ``build_skills_prompt``：技能清单 + 规则（中文）。"""
    lines: list[str] = []
    for skill in skills:
        if not skill.active:
            continue
        description = skill.description or "（无描述）"
        lines.append(f"- **{skill.name}**：{description}\n  文件：`app/services/channels/prompts/{skill.path}`")
    block = "\n".join(lines) if lines else "（暂无可用提示词）"
    return (
        "## 提示词（Skills）\n\n"
        "以下是可复用的指令包，每个提示词有 **名称** 与 **描述**，说明它做什么、何时使用。\n\n"
        "### 可用提示词\n\n"
        f"{block}\n\n"
        "### 使用规则\n\n"
        "1. **发现**：上面的列表即本次会话的完整提示词清单，完整内容在对应 `.md` 文件中。\n"
        "2. **何时触发**：用户明确点名，或任务明显匹配描述时使用；*不得悄悄跳过匹配的提示词*——要么使用，要么简短说明为何不用。\n"
        "3. **必须先读全文**：执行任何提示词前，必须先按上面的路径完整读取该文件，不得凭记忆假设其内容。\n"
        "4. **渐进加载**：只加载文件直接引用的内容，不要批量读取整个目录。\n"
        "5. **组合**：多个提示词适用时选最小集合，并用一句话说明正在使用哪个。\n"
        "6. **上下文卫生**：避免深链追逐，只打开文件直接链接的内容。\n"
        "7. **失败处理**：提示词无法应用时明确说明问题，并继续用最佳替代方案。\n"
    )


def prompt_metadata(name: str) -> dict[str, Any]:
    meta = parse_frontmatter(load_prompt(name))
    return {"name": meta.get("name", name), "description": meta.get("description", ""), "path": f"prompts/{name}.md",
            "active": meta.get("active", "true").lower() != "false"}


__all__ = [
    "PROMPTS_DIR",
    "SkillInfo",
    "build_skills_prompt",
    "is_valid_skill_name",
    "list_prompts",
    "load_prompt",
    "load_prompt_body",
    "normalize_skill_name",
    "parse_frontmatter",
    "prompt_metadata",
]
