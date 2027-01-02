"""Register the local development route table.

Health/readiness, auth, goals, planning attempts, proposals, confirm, tasks and
execution logs are mounted (D-2026-11-03-10, D-2026-11-03-13).
"""

from fastapi import FastAPI
from starlette.routing import WebSocketRoute

from app.api.routes.advisory_council import router as advisory_council_router
from app.api.routes.agent_sessions import router as agent_sessions_router
from app.api.routes.assistant import router as assistant_router
from app.api.routes.audio_studio import audio_studio_router
from app.api.routes.auth import router as auth_router
from app.api.routes.benchmark import benchmark_router
from app.api.routes.blueprints import router as blueprints_router
from app.api.routes.calendar_global import router as calendar_global_router
from app.api.routes.china_connectors import china_connectors_router
from app.api.routes.cognitive import router as cognitive_router
from app.api.routes.confirm import router as confirm_router
from app.api.routes.connectors_export import connectors_export_router
from app.api.routes.demo import router as demo_router
from app.api.routes.diagnostics import router as diagnostics_router
from app.api.routes.execution_logs import router as execution_logs_router
from app.api.routes.goals import router as goals_router
from app.api.routes.health import root_router, v1_router
from app.api.routes.journal import router as journal_router
from app.api.routes.knowledge_dojo import router as knowledge_dojo_router
from app.api.routes.learning_review import router as learning_review_router
from app.api.routes.life_rpg import life_rpg_router
from app.api.routes.mcp_a2a import root_router as mcp_a2a_root_router
from app.api.routes.mcp_a2a import v1_router as mcp_a2a_v1_router
from app.api.routes.memory import router as memory_router
from app.api.routes.missions import router as missions_router
from app.api.routes.model_settings import router as model_settings_router
from app.api.routes.open_mcp import router as open_mcp_router
from app.api.routes.planning import router as planning_router
from app.api.routes.planning_quality import router as planning_quality_router
from app.api.routes.portability import portability_router
from app.api.routes.proposals import router as proposals_router
from app.api.routes.routines import router as routines_router
from app.api.routes.simulation import router as simulation_router
from app.api.routes.skills_dream import router as skills_dream_router
from app.api.routes.tasks import router as tasks_router
from app.api.routes.telemetry import router as telemetry_router
from app.api.routes.timeline import router as timeline_router
from app.api.routes.vault_holidays import vault_holidays_router
from app.api.routes.webhooks import router as webhooks_router
from app.api.routes.wechat import router as wechat_router
from app.services.ag_ui import build_consumer, setup_layers


def register_routes(app: FastAPI) -> None:
    setup_layers()
    app.include_router(root_router)
    app.include_router(v1_router, prefix="/api/v1")
    app.include_router(auth_router, prefix="/api/v1")
    app.include_router(agent_sessions_router, prefix="/api/v1")
    app.include_router(assistant_router, prefix="/api/v1")
    app.include_router(goals_router, prefix="/api/v1")
    app.include_router(planning_router, prefix="/api/v1")
    app.include_router(proposals_router, prefix="/api/v1")
    app.include_router(confirm_router, prefix="/api/v1")
    app.include_router(tasks_router, prefix="/api/v1")
    app.include_router(execution_logs_router, prefix="/api/v1")
    app.include_router(diagnostics_router, prefix="/api/v1")
    app.include_router(model_settings_router, prefix="/api/v1")
    app.include_router(demo_router, prefix="/api/v1")
    app.include_router(webhooks_router, prefix="/api/v1")
    app.include_router(planning_quality_router, prefix="/api/v1")
    app.include_router(simulation_router, prefix="/api/v1")
    # AG-UI over WebSocket: one agent session per connection (ADR-0014 follow-up).
    app.router.routes.append(WebSocketRoute("/api/v1/agent-sessions/{thread_id}/ws", build_consumer().as_asgi(), name="agent-session-ws"))
    # GoalRoute 2.0 B2: personal memory, cognitive twin/patrol, plan timeline/rebase, global calendar.
    app.include_router(memory_router, prefix="/api/v1")
    app.include_router(cognitive_router, prefix="/api/v1")
    app.include_router(timeline_router, prefix="/api/v1")
    app.include_router(calendar_global_router, prefix="/api/v1")
    # GoalRoute 2.0 B3: WeChat channel, GRTP telemetry inbox, SM-2 review cards.
    app.include_router(wechat_router, prefix="/api/v1")
    app.include_router(telemetry_router, prefix="/api/v1")
    app.include_router(learning_review_router, prefix="/api/v1")
    # GoalRoute 3.0 B2: Sleep-time dream consolidation and personal SKILL.md cards.
    app.include_router(skills_dream_router, prefix="/api/v1")
    # GoalRoute 3.0 B3: native MCP JSON-RPC 2.0, A2A agent card, heartbeat -> WeChat.
    app.include_router(mcp_a2a_root_router)
    app.include_router(mcp_a2a_v1_router, prefix="/api/v1")
    # GoalRoute 3.0 B4: A/B benchmark lab and multi-goal voice capture.
    app.include_router(benchmark_router, prefix="/api/v1")
    # GoalRoute 3.0 B5: real GitHub connector pull, RFC 5545 .ics export, weekly brief.
    app.include_router(connectors_export_router, prefix="/api/v1")
    # GoalRoute 4.0 B2: scheduled personal agent routines (§7.5).
    app.include_router(routines_router, prefix="/api/v1")
    # GoalRoute 4.0 B3: open external MCP servers, Personal Access Tokens, mobile quick-capture.
    app.include_router(open_mcp_router, prefix="/api/v1")
    # GoalRoute 4.0 B1: Personal Agent multi-step mission runner (§7.4).
    app.include_router(missions_router, prefix="/api/v1")
    # GoalRoute 4.0 B8+B9: China super-connectors, MarkItDown vault, Obsidian/Mermaid & CN holidays (§8.3, §8.5).
    app.include_router(china_connectors_router, prefix="/api/v1")
    app.include_router(vault_holidays_router, prefix="/api/v1")
    # GoalRoute 4.0 Window 13: Life RPG growth profile, Weekly Chronicle & Audio Studio.
    app.include_router(life_rpg_router, prefix="/api/v1")
    app.include_router(audio_studio_router, prefix="/api/v1")
    # GoalRoute 4.0 Window 17: China curated blueprint market & mood-energy daily journal.
    app.include_router(blueprints_router, prefix="/api/v1")
    app.include_router(journal_router, prefix="/api/v1")
    # GoalRoute 4.0 Window 19: multi-platform CSV migrator, SHA-256 backup & system audit.
    app.include_router(portability_router, prefix="/api/v1")
    # GoalRoute 4.0 B6+B7: NotebookLM Knowledge Dojo & 4-Expert Advisory Council (§8.1, §8.2).
    app.include_router(knowledge_dojo_router, prefix="/api/v1")
    app.include_router(advisory_council_router, prefix="/api/v1")
