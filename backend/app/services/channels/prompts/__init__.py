# Copied from jeffweisbein/openclaw-starter-kit (MIT)，managed/HEARTBEAT.md、user/SOUL.md、user/USER.md 的文件组织方式（人格 / 用户档案 /
#   心跳三类提示词分文件存放），以及 Paitesanshi/ClawBoss (MIT) skill/SKILL.md 的 GROW 教练提示词；
# 然后按 GoalRoute 适配：全部译为中文并加上 frontmatter（name / description / active），加载逻辑见 ``../skills.py``。
"""中文提示词文件（SOUL / USER / HEARTBEAT / GROW 教练），通过 ``app.services.channels.skills.load_prompt`` 读取。"""

from app.services.channels.skills import SkillInfo, list_prompts, load_prompt, load_prompt_body

__all__ = ["SkillInfo", "list_prompts", "load_prompt", "load_prompt_body"]
