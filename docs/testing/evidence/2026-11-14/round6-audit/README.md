# 第六/七轮全站巡检（2026-11-14）

> 本文件同时说明 `round6-audit/`（改前基线）与同级 [`round7-audit/`](../round7-audit/)（改后复测）。
> 两批都是**只读**巡检：只做截图与量测，不调用写接口、不拖拽、不改任务状态；数据来自本机 PostgreSQL 的演示账号。

## 1. 时点与环境

| 批次 | `capturedAt`（UTC） | 北京时间 | 覆盖 | 产物 |
| --- | --- | --- | --- | --- |
| `round6-audit/`（改前） | dark `10:46:04Z` / light `10:47:38Z` | 18:46 / 18:47 | 9 个既有页面 × {1440×900, 1280×800} × {dark, light} | 36 张 PNG + `measure-dark.json`、`measure-light.json` + `capture.mjs` |
| `round7-audit/`（改后） | dark `11:00:29Z` / light `11:02:18Z` | 19:00 / 19:02 | 12 页（在 9 页基础上加 `proposals`、`sessions`、`settings-model`），同尺寸/同主题 | 46 张 PNG（12 页 × 2 宽 × 2 主题 = 48 张，其中 2 张与 `pr3/` 同哈希已去重）+ 两份量测 + `measure-targeted.mjs`、`targeted-light.json` |
| `round7-audit/pr1–pr3/` | 随 #203–#205 | — | 每个 PR 的定点复测（任务、看板、执行、日历） | 24 张 PNG + 6 份 JSON，**已随对应 PR 入库** |
| `round8-audit/` | 随 #206 | — | 方案历史 / 会话记录空态 | 已随 #206 入库，见 [`../round8-audit/`](../round8-audit/) |

运行环境：`http://127.0.0.1:5173`（Vite dev）、`demo@goalroute.dev`、headless Chrome + CDP；宽度 1440×900 与 1280×800，主题 dark / light 各一轮。

**为什么两轮要一起留**：第六轮是问题清单的原始凭据（改前状态），第七轮是同一脚本、同一视口与主题下的改后对照。只看改后图无法判断「修没修好」，两批必须成对引用。

## 2. 问题 → 修复 → PR

| 目录 | 问题 | 修复 | PR |
| --- | --- | --- | --- |
| `pr1/` | **硬伤**：阶段内任务列的宽度策略导致任务名被挤压换行；执行记录首屏被说明与表单占满、记录本体下沉 | 任务列宽策略调整；执行记录首屏结构改为记录优先 | #203 |
| `pr2/` | **一致性**：看板与任务表各自实现状态徽章；列内空态与列头副标题不一致 | 两处共用同一套状态胶囊；空态与列头副标题统一 | #204 |
| `pr3/` | **打磨**：日历跨月日期对比度偏低；表头排序提示与列按钮可用性 | 提高跨月日期对比度；排序提示与列按钮可用性修正 | #205 |
| `../round8-audit/` | **空态分隔线**：方案历史与会话记录的空态被横贯分隔线穿过 | 空态不再横贯分隔线 | #206 |

对应关系以各 PR 的提交标题为准；图中差异逐项对应上表，未列出的页面在第七轮中无可见变化。

## 3. 去重说明

- `round7-audit/calendar-1280-dark.png`、`round7-audit/calendar-1440-dark.png` 与已入库的 `round7-audit/pr3/` 同名文件 **SHA-256 完全相同**，只保留 `pr3/` 一份，未重复提交。
- `round7-audit/login-1440-{dark,light}.png` 与 `round5-dark/` 同名文件字节相同；为保持第七轮「12 页 × 2 宽 × 2 主题」网格完整，仍在 `round7-audit/` 保留一份（同内容两处）。
- `round6-audit/` 与 `round3/`、`round4/`、`round5-dark/` 有 20 张同哈希图（改前状态本就未变）；为保证基线的完整网格，未删除，引用时以本目录版本为准。

## 4. 复跑

```powershell
# 全站截图：默认写到脚本所在目录；改后复测时把 OUT_DIR 指到 round7-audit
cd docs/testing/evidence/2026-11-14/round6-audit
$env:BASE_URL="http://127.0.0.1:5173"; $env:CDP_PORT="9472"
$env:THEME="dark";  $env:OUT_DIR="$PWD"; node capture.mjs
$env:THEME="light"; $env:OUT_DIR="$PWD"; node capture.mjs

$env:THEME="dark";  $env:OUT_DIR="..\round7-audit"; node capture.mjs
$env:THEME="light"; $env:OUT_DIR="..\round7-audit"; node capture.mjs

# 定点量测（PR 清单用的浅色宽度对照）
cd ..\round7-audit
$env:THEME="light"; node measure-targeted.mjs
```

前置条件：前端 dev server 已在 `5173` 运行、Chrome 以 `--remote-debugging-port=9472` 启动、演示数据已填充。脚本只读取页面，不做任何写操作；量测输出为 JSON，不含用户隐私字段。
