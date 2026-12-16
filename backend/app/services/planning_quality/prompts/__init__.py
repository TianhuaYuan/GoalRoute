"""加载 planning_quality 自带的中文提示词模板（`prompts/*.md`）。

每个模板首行是来源注释（`<!-- Copied from ... -->`），加载时会被剥离；变量使用
`string.Template` 的 `$name` 形式，以便模板里可以安全地放 JSON 示例。
"""

from importlib import resources
from string import Template

PROMPT_PACKAGE = "app.services.planning_quality.prompts"

_SOURCE_COMMENT = """
<!-- Copied from {source}，{path}，然后按 GoalRoute 适配。 -->
"""


def source_comment(source: str, path: str) -> str:
    """生成提示词文件首行使用的来源注释。"""
    return _SOURCE_COMMENT.format(source=source, path=path).strip()


def list_prompts() -> list[str]:
    """列出可用的提示词名称（不含 `.md` 后缀）。"""
    names: list[str] = []
    for entry in resources.files(PROMPT_PACKAGE).iterdir():
        if entry.name.endswith(".md"):
            names.append(entry.name[: -len(".md")])
    return sorted(names)


def load_prompt(name: str) -> str:
    """按名称读取提示词原文，去掉首部的来源注释并裁掉首尾空白。"""
    resource = resources.files(PROMPT_PACKAGE).joinpath(f"{name}.md")
    if not resource.is_file():
        raise KeyError(f"未知的提示词模板: {name}")
    text = resource.read_text(encoding="utf-8")
    # 剥离文件头的 HTML 注释（来源说明），不进入模型上下文。
    while text.lstrip().startswith("<!--"):
        stripped = text.lstrip()
        end = stripped.find("-->")
        if end == -1:
            break
        text = stripped[end + len("-->") :]
    return text.strip()


def render_prompt(name: str, **variables: object) -> str:
    """读取模板并用 `$name` 变量渲染；缺失变量原样保留，便于调用方排查。"""
    template = Template(load_prompt(name))
    return template.safe_substitute(**variables)
