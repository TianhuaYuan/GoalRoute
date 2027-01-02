# GoalRoute 2.0 开发路线图

> 最后更新：2027-01-02｜关键节点：**2027-01-17 完整系统交付** · **2027-02-26 论文初稿**（依据 [`../docs/thesis/proposal/README.md`](../docs/thesis/proposal/README.md)）
> 协作方式：主协调定契约并拆分提示词 → **前端 / 后端并行高效开发** → 跑通测试与浏览器实测即可合入。

## 当前重心（GoalRoute 2.0 重构冲刺）

- [x] **Step 1 · 调研汇总与 2.0 共享契约锁定（2027-01-02）**
  - 已完成并归档两份深度调研：[`15-PersonalAgent与前沿前端重构调研.md`](../docs/research/15-PersonalAgent与前沿前端重构调研.md) · [`16-白盒可视化与前沿交互调研.md`](../docs/research/16-白盒可视化与前沿交互调研.md)
  - 已锁定 2.0 共享契约：[`../docs/design/20-GoalRoute2.0共享契约.md`](../docs/design/20-GoalRoute2.0共享契约.md)（确定 Obsidian Precision 深色默认 + 亮色切换、Wave 1 + Wave 2 分波并行）
- [ ] **Step 2 · Wave 1 并行重构（核心智能体大脑 × 炫酷白盒工作台）**
  - **后端线**：单迁移 `0012`（记忆/巡检）、OR-Tools CP-SAT 帕累托 3 方案 + MUS 冲突 X-Ray、红蓝 Critic 对抗与 AG-UI 白盒事件流、跨目标全局日历、防拖延微步粉碎、认知孪生画像与计划时间旅行/安全回滚提案。
  - **前端线**：Obsidian Precision OKLCH 4 层材质、3 大空间工作台（Bento 今日指挥舱 / 活体星图 + 全局 FullCalendar 7 + 双轨时间轴 / 目标星群）+ 常驻 380px AI 副驾 + 三层 `⌘K` + URL 非模态抽屉 + 全套 6 大白盒可视化组件。
- [ ] **Step 3 · Wave 2 并行扩展（Personal Agent 外部生态闭环）**
  - 个人微信 iLink 双向接入 + 网页微信模拟器、现实感应雷达（GitHub/LeetCode/Anki/WakaTime/MCP 暂存收件箱）、路线图记忆保鲜光环 & SM-2 复习持久化。
- [ ] **Step 4 · 联调打磨与 3 分钟演示闭环**
  - 前后端对接联调、离线兜底彩排与论文材料按需收口。

## 已完成里程碑

- [x] **仓库大扫除与轻量化减负（2027-01-02，`chore/pre-refactor-cleanup`）**：清除 84 个旧版 v1 前端文件、后端空壳 `app/modules/`、60+ 陈旧文档与官僚门禁脚本；扶正唯一根工作台 `/` 并统一命名；迁移登录页与模型热更新面板；精简 CI / Hook / 规则 / 记忆。
- [x] **真实模型联调与 WS 安全加固（2027-01-02，PR #275 `d8f1179`）**：DeepSeek `deepseek-flash` 端到端全链路、`confirm.py` 归属守卫、WS Origin/幂等加固（`CH-001`）。
- [x] **核心业务主干与容器化基线（2026-11 ~ 2026-12）**：账号隔离、目标/阶段/任务/执行记录、Proposal 幂等乐观锁确认引擎、AG-UI WS 流式、运行期模型配置与 183 项冻结论文证据。
