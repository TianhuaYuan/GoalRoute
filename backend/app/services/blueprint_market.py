"""China Top-10 Curated Goal Blueprint Market & Cognitive-Calibrated Installer.

Provides a curated catalog of 10 grounded Chinese goal blueprints spanning
academic defense, 408 postgraduate entrance exam, campus recruitment, IELTS,
full-stack AI engineering, Ruankao architect certification, 100-day fat loss,
30-day indie Micro-SaaS, CET-6, and open-source habit building.

Installing a blueprint executes inside a single atomic PostgreSQL transaction:
1. Optionally reads the user's real cognitive optimism ratio from
   ``build_cognitive_profile(session, user.id, user_timezone=user.timezone)``.
2. Scales every task's ``planned_minutes`` (rounded to nearest 5m, >= 15m) and
   recomputes monotonic task ``due_date`` values and ``Goal.due_date`` from
   ``startDate`` and ``weeklyAvailableMinutes``.
3. Atomically inserts ``Goal``, ``Stage`` rows, ``Task`` rows, ``GoalAudit``,
   and optional SM-2 ``ReviewCard`` rows with strict ``user_id`` ownership.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.channels_telemetry import ReviewCard
from app.models.entities import Goal, GoalAudit, Stage, Task, User
from app.services.cognitive_twin import build_cognitive_profile, resolve_user_zone

BlueprintDifficulty = Literal["medium", "high"]
TaskPriority = Literal["HIGH", "MEDIUM", "LOW"]

BLUEPRINT_NOT_FOUND_CODE = "BLUEPRINT_NOT_FOUND"
BLUEPRINT_NOT_FOUND_MESSAGE = "The requested blueprint does not exist."


@dataclass(frozen=True)
class BlueprintTaskSpec:
    title: str
    priority: TaskPriority
    planned_minutes: int
    day_offset: int
    completion_criteria: str


@dataclass(frozen=True)
class BlueprintStageSpec:
    order_index: int
    title: str
    tasks: tuple[BlueprintTaskSpec, ...]


@dataclass(frozen=True)
class BlueprintFlashcardSpec:
    front: str
    back: str


@dataclass(frozen=True)
class BlueprintSpec:
    slug: str
    title: str
    subtitle: str
    category: str
    category_label: str
    difficulty: BlueprintDifficulty
    recommended_weekly_minutes: int
    estimated_weeks: int
    tags: tuple[str, ...]
    summary: str
    completion_criteria: str
    stages: tuple[BlueprintStageSpec, ...]
    flashcards: tuple[BlueprintFlashcardSpec, ...]

    @property
    def stage_count(self) -> int:
        return len(self.stages)

    @property
    def task_count(self) -> int:
        return sum(len(stage.tasks) for stage in self.stages)

    @property
    def flashcard_count(self) -> int:
        return len(self.flashcards)

    @property
    def total_planned_minutes(self) -> int:
        return sum(
            task.planned_minutes
            for stage in self.stages
            for task in stage.tasks
        )


def _build_catalog() -> tuple[BlueprintSpec, ...]:
    """Return the immutable catalog of 10 China-context goal blueprints."""
    return (
        # 1. 2027 计算机本科毕业设计与答辩 6 周冲刺通关
        BlueprintSpec(
            slug="cs-thesis-2027-6w",
            title="2027 计算机本科毕业设计与答辩 6 周冲刺通关",
            subtitle="从选题开题、工程原型、对比消融实验到查重排版与答辩逐字稿的 6 周闭环路线",
            category="academic",
            category_label="学术科研",
            difficulty="high",
            recommended_weekly_minutes=420,
            estimated_weeks=6,
            tags=("毕业设计", "计算机本科", "论文写作", "对比实验", "答辩冲刺"),
            summary=(
                "针对高校计算机类本科毕业设计常见痛点（架构返工、实验数据单薄、查重不过、"
                "答辩被追问卡壳），用 6 周拆解为文献架构、核心研发、实验论文与降重答辩"
                "四个阶段，确保代码可稳定演示、实验指标可复现、论文一次通过盲审与答辩。"
            ),
            completion_criteria=(
                "完成可本地一键启动演示的系统代码仓库、包含至少 2 组基线对比与 1 组消融实验"
                "的完整数据表、1.5 万字以上且知网/维普查重率 <= 15% 的规范排版定稿论文、"
                "以及 15 页以内答辩 PPT 与 10 道高频评委追问应答稿。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：文献调研与系统架构定稿",
                    tasks=(
                        BlueprintTaskSpec(
                            title="精读 15 篇近三年核心文献并整理创新点矩阵",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=2,
                            completion_criteria=(
                                "产出含作者、年份、方法、数据集、局限性 5 列的文献对比表，"
                                "提炼出本课题 2-3 个可量化验证的改进点，完成导师确认。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成总体技术架构图、ER 数据模型与 API 契约评审",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=6,
                            completion_criteria=(
                                "输出系统分层架构图、核心数据库表结构（含索引与约束）及关键"
                                "接口文档，Git 仓库初始化并通过基础健康检查。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：核心系统研发与接口联调",
                    tasks=(
                        BlueprintTaskSpec(
                            title="实现后端核心业务引擎与持久化层",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=11,
                            completion_criteria=(
                                "核心服务模块及数据库 CRUD 全部落地，关键路径单元测试覆盖率"
                                " >= 75%，无阻断性静态类型或 Lint 报错。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成核心算法/智能体模块接入与边界异常处理",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=16,
                            completion_criteria=(
                                "算法推理或调度主链路可在真实样本上端到端跑通，对超时、"
                                "空输入、非法参数均有明确降级策略与错误码返回。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成前端演示界面联调与一键启动脚本封装",
                            priority="MEDIUM",
                            planned_minutes=240,
                            day_offset=20,
                            completion_criteria=(
                                "覆盖答辩演示所需的全部 4-6 个核心页面流转无 500 报错，"
                                "提供 README 一键启动命令与预置演示种子数据。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：基线对比实验与论文主干撰写",
                    tasks=(
                        BlueprintTaskSpec(
                            title="搭建可复现评测集并执行基线对比与消融实验",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=24,
                            completion_criteria=(
                                "完成至少 2 个基线方法与本方案的定量对比、至少 1 组消融实验，"
                                "保留实验脚本与原始日志，生成高分辨率折线/柱状对比图。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="撰写论文第 1-4 章（绪论、相关工作、系统设计与实现）",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=29,
                            completion_criteria=(
                                "完成前四章正文不少于 10000 字，所有架构图、时序图、类图"
                                "编号连续且在正文均有交叉引用。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="撰写论文第 5-6 章（实验分析与总结展望）及中英文摘要",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=33,
                            completion_criteria=(
                                "完成实验结果分析、系统局限性讨论与未来工作章节，中英文摘要"
                                "严格对应课题背景、方法、核心量化指标提升与结论四要素。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：降重排版与答辩全真演练",
                    tasks=(
                        BlueprintTaskSpec(
                            title="完成官方格式精排、参考文献 GB/T 7714 核对与降重达标",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=36,
                            completion_criteria=(
                                "对照学院模板逐项核对页眉页脚、目录自动更新与图表字体；"
                                "通过查重系统检测，总文字复制比 <= 15% 且无大段标红。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="制作答辩 PPT、录制备用演示视频并完成 3 次计时全真演练",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=39,
                            completion_criteria=(
                                "12-15 页答辩 PPT 定稿，录好 2 分钟无卡顿系统演示备选视频，"
                                "脱稿演讲稳定控制在规定时间（如 8-10 分钟）内并备齐 10 题 Q&A。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="毕业论文中对比实验（Baseline）与消融实验（Ablation）的核心区别是什么？",
                    back=(
                        "对比实验用于横向证明“我的整体方案优于现有主流方法/基线系统”；"
                        "消融实验用于纵向拆解自己方案中的关键模块（逐一移除或替换为简化版），"
                        "证明每个创新组件都对最终指标产生了真实正向贡献，而非堆砌复杂度。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="计算机毕设答辩评委最常追问的 4 类问题及标准应答思路是什么？",
                    back=(
                        "1) 创新点与工作量区分（明确哪些复用开源、哪些自研改进）；"
                        "2) 核心算法时间/空间复杂度与高并发瓶颈（给出实测 P95 延迟与优化方案）；"
                        "3) 实验数据真实性与偏差控制（说明样本量、随机种子与评测指标定义）；"
                        "4) 极端边界场景兜底（如外部 API 超时、脏数据、并发冲突如何回滚）。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="摘要写作的四段式黄金结构（300-500 字）包含哪些要素？",
                    back=(
                        "① 研究背景与现存痛点（1-2 句）；② 本文提出的架构/核心方法与关键技术"
                        "（2-3 句）；③ 系统实现与实验评测的具体量化结果（如准确率提升 X%、延迟降低 Y%）；"
                        "④ 应用价值与总结结论（1 句）。切忌在摘要中出现公式编号、引用标号或主观空话。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="GB/T 7714 参考文献规范中期刊[J]、会议[C]、学位论文[D]最易错的细节是什么？",
                    back=(
                        "① 英文作者须姓全拼大写/首字母大写在前、名缩写不加点在后，超过 3 人加“等”或“et al.”；"
                        "② 标点须全角/半角风格统一（国标推荐全英文半角标点+空格）；"
                        "③ 期刊必须标注年、卷(期)和起止页码，正文引用序号须按出现顺序递增且与文末一一对应。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="论文降重时如何在不破坏专业术语准确性的前提下有效降低重复率？",
                    back=(
                        "切忌用生硬同义词替换专有名词（如把“卷积神经网络”改成乱码表述）。正确做法："
                        "① 理解原理后按因果逻辑重构整句主被动语态；② 将冗长文字定义转化为结构化对比表"
                        "或自绘架构图；③ 补充本系统具体类/表/实验数值的结合阐述，提升原创信息密度。"
                    ),
                ),
            ),
        ),
        # 2. 408 考研（数据结构/计组/操作系统/计网）12 周精刷路线
        BlueprintSpec(
            slug="kaoyan-408-12w",
            title="408 考研（数据结构/计组/操作系统/计网）12 周精刷路线",
            subtitle="紧扣王道复习指南与近十年 408 真题命题规律，四科交叉刷题与大题模板攻坚",
            category="exam",
            category_label="升学备考",
            difficulty="high",
            recommended_weekly_minutes=480,
            estimated_weeks=12,
            tags=("考研408", "数据结构", "计算机组成原理", "操作系统", "计算机网络"),
            summary=(
                "面向计算机统考 408 考生，在 12 周内系统完成数据结构、计算机组成原理、"
                "操作系统与计算机网络四门核心课程的一轮精刷、错题闭环与近十年真题套卷限时"
                "模拟，重点攻克代码设计题、Cache/虚存综合题、PV 同步题与协议路由大题。"
            ),
            completion_criteria=(
                "完成四科核心考点错题本闭环（正确率 >= 85%）、掌握 15 类高频算法与 PV 模板、"
                "独立完成近 10 年 408 真题全真 180 分钟限时模考且最近 3 套均分 >= 115 分。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：数据结构高频算法与代码大题突破",
                    tasks=(
                        BlueprintTaskSpec(
                            title="攻克线性表、栈队列与串（含 KMP next 数组）单选与代码题",
                            priority="HIGH",
                            planned_minutes=480,
                            day_offset=6,
                            completion_criteria=(
                                "完成王道前 4 章全部选择题与 10 道双指针/链表原地逆置手写代码，"
                                "能 3 分钟内手算 KMP next 与 nextval 数组零失误。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="精刷树与二叉树、线索树、哈夫曼树与并查集综合应用",
                            priority="HIGH",
                            planned_minutes=480,
                            day_offset=13,
                            completion_criteria=(
                                "熟练手写先/中/后/层序非递归遍历及树形 DP/WPL 计算模板，"
                                "二刷错题率压至 10% 以下。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="突破图论算法、B/B+树、散列表与八大排序复杂度对比",
                            priority="HIGH",
                            planned_minutes=420,
                            day_offset=20,
                            completion_criteria=(
                                "独立模拟 Dijkstra/Prim/Kruskal/拓扑排序与关键路径全过程，"
                                "准确背诵并推导 8 种排序的时间/空间复杂度、稳定性与趟数特征。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：计算机组成原理数据通路与存储体系",
                    tasks=(
                        BlueprintTaskSpec(
                            title="吃透定点数补码运算、ALU 标志位与 IEEE 754 浮点数表示",
                            priority="HIGH",
                            planned_minutes=480,
                            day_offset=27,
                            completion_criteria=(
                                "完成 30 道进制转换、溢出判断（OF/CF/ZF/SF）及 IEEE 754 "
                                "规格化/非规格化机器数互转专项题，正确率 >= 90%。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="专项攻克主存扩展、Cache 映射/替换与虚拟存储综合大题",
                            priority="HIGH",
                            planned_minutes=480,
                            day_offset=34,
                            completion_criteria=(
                                "完整拆解近 10 年 408 存储系统真题大题，准确计算 Tag 位数、"
                                "Cache 总容量（含有效位/脏位/LRU位）与数组按行/列访问命中率。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="理顺指令格式、寻址方式、五级流水线冒险与 I/O 中断/DMA",
                            priority="HIGH",
                            planned_minutes=420,
                            day_offset=41,
                            completion_criteria=(
                                "能画出单总线/多总线数据通路指令执行周期微操作序列，熟练判定"
                                "结构/数据/控制冒险及转发旁路效果，区分程序中断与 DMA 周期挪用。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：操作系统并发同步与内存文件管理",
                    tasks=(
                        BlueprintTaskSpec(
                            title="打通进程/线程调度、CPU 周转时间计算与死锁银行家算法",
                            priority="HIGH",
                            planned_minutes=480,
                            day_offset=48,
                            completion_criteria=(
                                "手算 FCFS/SJF/SRTN/RR/多级反馈队列甘特图零失误，"
                                "5 分钟内完成银行家算法安全序列判定与资源分配图化简。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="专项训练 PV 信号量同步互斥大题与管程经典模型",
                            priority="HIGH",
                            planned_minutes=480,
                            day_offset=55,
                            completion_criteria=(
                                "独立写出生产者-消费者、读者-写者（读优先/写优先/公平）、"
                                "哲学家进餐及 8 道 408 历年 PV 真题无死锁解答。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="串联请求分页置换、多级页表、inode 文件索引与磁盘调度",
                            priority="MEDIUM",
                            planned_minutes=420,
                            day_offset=62,
                            completion_criteria=(
                                "精通 OPT/FIFO/LRU/CLOCK 缺页次数计算，能结合计组 TLB 与页表"
                                "完成跨学科地址翻译综合题，准确计算混合索引最大文件尺寸。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：计算机网络协议栈与近十年真题模考",
                    tasks=(
                        BlueprintTaskSpec(
                            title="夯实物理层奈氏/香农公式、数据链路层 CSMA/CD 与滑动窗口",
                            priority="MEDIUM",
                            planned_minutes=480,
                            day_offset=69,
                            completion_criteria=(
                                "熟练计算信道利用率、GBN/SR 发送与接收窗口最大尺寸约束、"
                                "以太网最小帧长及交换机自学习转发表演化过程。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="突破 IPv4 子网划分/CIDR、RIP/OSPF/BGP 路由与 TCP 拥塞控制",
                            priority="HIGH",
                            planned_minutes=480,
                            day_offset=76,
                            completion_criteria=(
                                "完成 10 套路由聚合、NAT 转换、IP 分片计算及 TCP 流量/拥塞"
                                "窗口随 RTT 变化大题，步骤严谨与标准答案完全一致。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="近 10 年 408 真题全真 180 分钟模考与四科交叉错题总复盘",
                            priority="HIGH",
                            planned_minutes=420,
                            day_offset=83,
                            completion_criteria=(
                                "严格按下午 14:00-17:00 完成至少 5 套完整真题限时模考并逐题"
                                "归因整理错题清单，最后 3 套总分稳定 >= 115 分。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="408 高频：m 阶 B 树与 m 阶 B+ 树在关键字个数范围及查找路径上的关键差异是什么？",
                    back=(
                        "m 阶 B 树非根内部节点关键字数范围 [ceil(m/2)-1, m-1]，每个节点存数据指针，"
                        "查找可能在内部节点提前命中；m 阶 B+ 树（国内王道教材定义）关键字数与子树数相等，"
                        "非根节点范围 [ceil(m/2), m]，所有记录指针仅存叶子层且叶子按链表顺序串联，"
                        "每次查找必走到叶节点，更利于范围查询和降低磁盘 I/O。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="IEEE 754 单精度（32位）浮点数的结构划分、偏置值及规格化真值公式是什么？",
                    back=(
                        "1 位符号位 S + 8 位移码阶码 E（偏置 127，规格化 E 范围 1~254，对应指数 -126~+127）"
                        "+ 23 位原码尾数 M（隐含最高位 1）。真值 = (-1)^S × (1.M)_2 × 2^(E-127)。"
                        "当 E=0 且 M!=0 为非规格化数，真值 (-1)^S × (0.M)_2 × 2^(-126)。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="Cache k-路组相联映射中，主存地址如何切分？Cache 总容量要算哪些附加位？",
                    back=(
                        "主存地址 = [标记 Tag | 组号 Set Index | 块内偏移 Block Offset]。"
                        "组数 = Cache总块数 / k。计算 Cache 总存储容量（SRAM 位数）时，每行必须计入："
                        "数据块位 + Tag位 + 1位有效位 + (写回法加1位脏位) + (LRU替换位，常见 log2(k) 或组内计数)。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="操作系统 PV 同步大题中，避免死锁的 P 操作顺序铁律是什么？",
                    back=(
                        "当同一进程需要同时申请“资源信号量（如 empty/full）”和“互斥信号量（mutex）”时，"
                        "必须先对资源信号量执行 P 操作，再对互斥信号量执行 P(mutex)！"
                        "若反过来先锁 mutex 再等资源，极易导致持有锁阻塞进而引发循环等待死锁。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="带有快表（TLB）的二级分页系统中，如何计算有效访存时间（EAT）？",
                    back=(
                        "设 TLB 命中率 h、查 TLB 耗时 t、访主存耗时 m。若先查 TLB 再访存："
                        "命中耗时 t + m（1 次主存读数据）；未命中耗时 t + 2m + m = t + 3m（查两级页表+读数据）。"
                        "因此 EAT = h(t+m) + (1-h)(t+3m) = t + (3-2h)m（若题目说明并行查 TLB 与页表则需按题意调整）。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="TCP 拥塞控制发生“超时重传”与“收到 3 个冗余 ACK”时，ssthresh 和 cwnd 如何变化？",
                    back=(
                        "① 超时重传：网络拥塞严重，ssthresh = max(2, floor(cwnd / 2))，cwnd 直接重置为 1 MSS，"
                        "重新进入慢开始阶段；② 收到 3 个重复 ACK（快重传+快恢复）：ssthresh = floor(cwnd / 2)，"
                        "cwnd 设为新 ssthresh（Reno 算法），跳过慢开始直接进入拥塞避免线性增长。"
                    ),
                ),
            ),
        ),
        # 3. 校招秋招 Hot100 算法 + 后端八股文 8 周突击
        BlueprintSpec(
            slug="autumn-campus-hot100-8w",
            title="校招秋招 Hot100 算法 + 后端八股文 8 周突击",
            subtitle="面向一线大厂与独角兽后端开发岗：手撕高频题型、存储中间件深挖与模拟面试闭环",
            category="career",
            category_label="求职冲刺",
            difficulty="high",
            recommended_weekly_minutes=420,
            estimated_weeks=8,
            tags=("秋招", "LeetCode Hot100", "后端八股", "MySQL", "Redis", "系统设计"),
            summary=(
                "针对校招秋招面试高淘汰率环节（白板手撕算法超时、八股只背结论不懂底层、"
                "项目亮点讲不清），用 8 周并行推进 Hot100 两轮精刷、MySQL/Redis/MQ/高并发"
                "底层原理解构及 STAR 简历与模拟面试打磨，大幅提升一面至 OC 转化率。"
            ),
            completion_criteria=(
                "独立无提示 AC 全部 LeetCode Hot100（中等题 20 分钟内一次写对）、完成 MySQL/"
                "Redis/OS/网络/并发 5 大模块深度问答笔记、定稿 1 页量化简历并完成至少 3 次录音"
                "模拟面试复盘。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：Hot100 哈希、双指针、链表与二叉树通关",
                    tasks=(
                        BlueprintTaskSpec(
                            title="精刷哈希表、双指针与滑动窗口 25 题并总结模板",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=4,
                            completion_criteria=(
                                "AC 接雨水、三数之和、最小覆盖子串、无重复字符最长子串等核心题，"
                                "总结单调窗口收缩不变量模板，复杂度均为最优。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="精刷链表操作（LRU/反转/环入口/合并K链表）与栈队列 20 题",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=9,
                            completion_criteria=(
                                "15 分钟内徒手写出 O(1) LRU Cache（双向链表+哈希表）及 K 个一组"
                                "翻转链表无空指针边界 Bug，单调栈柱状图最大矩形一次通过。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="精刷二叉树递归/层序/LCA/序列化与二分查找变体 20 题",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=14,
                            completion_criteria=(
                                "AC 二叉树最大路径和、最近公共祖先、搜索旋转排序数组及寻找两个"
                                "正序数组中位数，熟练口述左右开闭区间二分边界。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：回溯、动态规划、图论与限时手撕强化",
                    tasks=(
                        BlueprintTaskSpec(
                            title="攻克回溯剪枝（全排列/N皇后/组合总和）与图论拓扑/岛屿 15 题",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=19,
                            completion_criteria=(
                                "准确区分去重树层剪枝与树枝剪枝条件，AC 课程表（BFS/DFS 判环）、"
                                "Trie 前缀树与单词搜索，代码风格整洁。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="攻克背包、股票、打家劫舍、编辑距离等动态规划 20 题",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=25,
                            completion_criteria=(
                                "按“状态定义-转移方程-初始化-遍历顺序-空间压缩”五步法完成全部"
                                "Hot100 DP 题，二刷最长递增子序列 O(n log n) 与编辑距离零提示 AC。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="高频手撕真题限时模拟（无 IDE 自动补全、边写边讲复杂度）",
                            priority="MEDIUM",
                            planned_minutes=240,
                            day_offset=29,
                            completion_criteria=(
                                "连续完成 3 场 45 分钟双题白板手撕模拟（含快排/堆排/多线程交替打印），"
                                "每题能自构造 3 组边界测试用例人工走查通过。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：MySQL/Redis/MQ 与高并发系统设计深挖",
                    tasks=(
                        BlueprintTaskSpec(
                            title="深挖 MySQL InnoDB 索引、MVCC、锁机制与慢 SQL 调优实战",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=34,
                            completion_criteria=(
                                "手绘 B+Tree 聚簇/二级索引结构与 Undo/Redo/Binlog 两阶段提交图，"
                                "能结合 EXPLAIN type/key/Extra 字段定位回表、索引失效与死锁日志。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="深挖 Redis 底层数据结构、持久化、缓存一致性与分布式锁",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=39,
                            completion_criteria=(
                                "说清 SDS/ziplist/listpack/skiplist/渐进式 rehash，掌握延迟双删/"
                                "Binlog 异步同步、缓存击穿互斥锁与看门狗续期设计取舍。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="串联操作系统、TCP/HTTP、语言并发模型与高频系统设计题",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=45,
                            completion_criteria=(
                                "完成 Epoll LT/ET、协程/线程池调优、Kafka 消息可靠性及 3 道典型"
                                "系统设计（秒杀库存扣减、短链服务、分布式限流）架构方案文档。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：简历 STAR 精修与全真模拟面试复盘",
                    tasks=(
                        BlueprintTaskSpec(
                            title="用 STAR + 量化指标精修简历并预埋 20 个项目深挖 Q&A",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=49,
                            completion_criteria=(
                                "产出 1 页 PDF 简历，每段项目均包含架构背景、难点指标与可验证收益；"
                                "为每个技术选型写好“为什么不用替代方案”的权衡回答。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成 3 场 60 分钟全真模拟技术面 + 逐题录音复盘补漏",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=54,
                            completion_criteria=(
                                "覆盖 3 分钟自我介绍、项目深挖、八股连环追问、手撕代码与反问环节，"
                                "整理暴露出的知识盲区清单并在 48 小时内全部消项。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="MySQL InnoDB 在可重复读（RR）隔离级别下是如何通过 MVCC 和临键锁缓解幻读的？",
                    back=(
                        "① 快照读（普通 SELECT）：事务首次读时生成 ReadView，后续复用该视图通过"
                        "隐藏列 trx_id/roll_pointer 遍历 Undo Log 版本链，看不到其他事务新插入的行；"
                        "② 当前读（SELECT FOR UPDATE/UPDATE/DELETE）：通过 Next-Key Lock（记录锁+间隙锁）"
                        "锁住索引记录及其前方间隙，阻塞其他事务在范围内插入新记录。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="Redis 缓存穿透、缓存击穿、缓存雪崩的成因及对应生产级解决方案是什么？",
                    back=(
                        "① 穿透（查不存在 key 直击 DB）：布隆过滤器拦截 + 缓存空对象短 TTL + 参数校验；"
                        "② 击穿（单个热点 key 过期瞬间高并发打穿）：互斥锁（SET NX EX）单飞重建或热点 key "
                        "逻辑过期异步刷新；③ 雪崩（大量 key 同时过期或集群宕机）：过期时间加随机抖动 + "
                        "多级缓存 + 哨兵/Cluster 高可用 + 熔断降级限流。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="TCP 四次挥手中为什么主动关闭方必须等待 2MSL 的 TIME_WAIT 状态？",
                    back=(
                        "① 确保最后一个 ACK 能可靠到达被动关闭方（若丢失，对方重传 FIN 时我方仍在"
                        "TIME_WAIT 可重发 ACK 并重置 2MSL）；② 让本次连接在网络中残留的所有延迟报文"
                        "彻底消逝，防止相同四元组的新连接错误接收旧连接的历史数据包。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="Kafka 如何兼顾超高吞吐量与消息“不丢失、不重复消费”？",
                    back=(
                        "高吞吐依赖顺序追加写 PageCache、sendfile 零拷贝、批量压缩与分区并行。"
                        "不丢失需端到端配合：Producer acks=all + retries；Broker min.insync.replicas>=2 "
                        "且关闭 unclean 选举；Consumer 关闭自动提交改为业务落库后手动提交 offset。"
                        "防重复由生产端幂等/事务 + 消费端基于业务唯一键的幂等去重表兜底。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="0-1 背包与完全背包在一维滚动数组空间压缩时，内层容量遍历顺序为什么相反？",
                    back=(
                        "0-1 背包每件物品最多选 1 次，状态 dp[j] 必须依赖上一轮未更新的 dp[j-w]，"
                        "故内层容量 j 必须从大到小倒序遍历；完全背包物品可无限次选取，需要复用本轮"
                        "已选过当前物品的 dp[j-w]，故内层容量 j 必须从小到大正序遍历。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="TLS 1.3 相比 TLS 1.2 的核心性能与安全改进体现在哪里？",
                    back=(
                        "① 首次握手从 2-RTT 缩短为 1-RTT（ClientHello 直接携带支持的密钥共享参数 key_share），"
                        "会话恢复支持 0-RTT（需注意重放攻击防护）；② 彻底移除 SHA-1、RC4、RSA 静态密钥交换等"
                        "弱算法，强制全套 ECDHE 实现前向保密（PFS），且握手后半段证书消息即已加密。"
                    ),
                ),
            ),
        ),
        # 4. 雅思 7.0（听说读写）8 周高效备考
        BlueprintSpec(
            slug="ielts-7-8w",
            title="雅思 7.0（听说读写）8 周高效备考",
            subtitle="以剑雅 12-19 真题精析为核心，精准攻克听力同义替换、阅读定位、学术写作与口语串题",
            category="language",
            category_label="外语提升",
            difficulty="high",
            recommended_weekly_minutes=360,
            estimated_weeks=8,
            tags=("雅思7分", "剑雅真题", "同义替换", "口语题库", "学术写作"),
            summary=(
                "面向具备大学英语四六级基础、目标总分 7.0（听力/阅读冲 7.5-8.0、写作/口语稳 6.5）"
                "的中国考生，以 8 周分阶段打通输入端提速与输出端评分标准，避免盲目刷题不复盘。"
            ),
            completion_criteria=(
                "完成剑雅 15-19 至少 12 套精析与同义替换本沉淀、听力与阅读模考稳定 >= 7.5、"
                "完成 12 篇大小作文精改（无中式语法硬伤）、当季口语 Part 1-3 题库 100% 串题脱稿"
                "并完成 2 次全真机考限时模考总分 >= 7.0。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：全真模考诊断与高频同义替换语料筑基",
                    tasks=(
                        BlueprintTaskSpec(
                            title="完成 1 套剑雅全科诊断模考并制定四科目标分差拆解",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=4,
                            completion_criteria=(
                                "严格计时完成听力/阅读/写作/口语录音评估，输出四科现状分、"
                                "错题类型分布（拼写/定位/逻辑）及每日 60 分钟分配表。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="建立 800 组雅思听力场景词与阅读高频同义替换语料库",
                            priority="HIGH",
                            planned_minutes=270,
                            day_offset=9,
                            completion_criteria=(
                                "按学术/租房/环保/科技等 10 大场景完成听写校验，单复数与英美拼写"
                                "准确率 >= 95%，整理 200 组动词/形容词核心同义替换对。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：听力精听跟读与阅读四大题型提速",
                    tasks=(
                        BlueprintTaskSpec(
                            title="听力 Part 1-2 零失误训练与 Part 3-4 学术精听复盘",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=15,
                            completion_criteria=(
                                "完成 6 套剑雅听力 1.2x 速精听与影子跟读，Part 1/2 错题 <= 1 题，"
                                "Part 3 观点配对与 Part 4 填空正确率稳定 >= 80%。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="阅读判断（T/F/NG）、配对与 Heading 题型专项提速",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=21,
                            completion_criteria=(
                                "完成 12 篇真题精读长难句拆解与定位词映射，单篇严格控制在 18 分钟"
                                "以内，整体 40 题稳定对 33 题以上（7.5 分线）。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="听读合练 60 分钟高压套题与错因归类清零",
                            priority="MEDIUM",
                            planned_minutes=270,
                            day_offset=26,
                            completion_criteria=(
                                "连续完成 3 套听+读连考无中途暂停，记录所有干扰项陷阱类型，"
                                "听力与阅读模考均稳定在 7.5 及以上。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：大小作文逻辑精批与当季口语题库串题",
                    tasks=(
                        BlueprintTaskSpec(
                            title="攻克 Task 1 动态图/静态图/地图与流程图高分句式结构",
                            priority="MEDIUM",
                            planned_minutes=300,
                            day_offset=32,
                            completion_criteria=(
                                "完成 6 篇不同图表类型限时写作（每篇 <= 20 分钟、>= 170 词），"
                                "掌握 Overview 总览段写法与 25 组趋势/占比/对比地道表达。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="打磨 Task 2 教育/科技/政府/环保 4 大话题论证与段落衔接",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=38,
                            completion_criteria=(
                                "完成 6 篇 40 分钟限时大作文（>= 280 词）并逐句精改审校，"
                                "每段均具备清晰主题句、因果展开、具体例证与让步反驳。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="用 12 个母题串联当季口语 Part 2 并强化 Part 3 深度追问",
                            priority="HIGH",
                            planned_minutes=270,
                            day_offset=43,
                            completion_criteria=(
                                "把当季 50+ Part 2 题目归并为 12 个个人真实经历故事母版，录音回听"
                                "确保 2 分钟自然流利无明显背诵腔，Part 3 每题能给出 4-5 句分层回答。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：全真机考限时模考与考前弱项定点补强",
                    tasks=(
                        BlueprintTaskSpec(
                            title="进行 2 场全真机考环境模拟（含打字写作与真人/录音口语）",
                            priority="HIGH",
                            planned_minutes=270,
                            day_offset=48,
                            completion_criteria=(
                                "按真实考试时段连续完成 2 套全科模考，习惯机考高亮笔记与字数统计，"
                                "两套综合估分均达到 7.0+ 且写作在 55 分钟内留出 5 分钟检查语法。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="考前 72 小时错题本、口语母题与高频拼写清单终极复盘",
                            priority="MEDIUM",
                            planned_minutes=240,
                            day_offset=53,
                            completion_criteria=(
                                "复习全部高频错词、写作固定搭配与 12 个口语核心故事，调整生物钟"
                                "在上午 9 点进入最佳听力专注状态，备齐考场证件与心态预案。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="雅思阅读中 FALSE 与 NOT GIVEN 最核心的区分边界是什么？",
                    back=(
                        "FALSE 要求原文存在与题干明确矛盾、互斥或相反的事实依据（能直接用原文推翻题干）；"
                        "NOT GIVEN 是原文未提及该比较关系、因果关系或限定条件，既不能证实也不能证伪。"
                        "切忌用生活常识自行脑补推理，高频比较级（more than/only/all）无依据时常为 NG。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="雅思写作 Task 2 官方四大评分维度是什么？冲 7 分各自的关键门槛在哪？",
                    back=(
                        "① TR（任务回应）：全面回应题目所有子问且立场一贯明确，论点充分展开不跑题；"
                        "② CC（连贯与衔接）：每段单一中心思想，自然使用指代和逻辑衔接而非机械堆砌 Firstly；"
                        "③ LR（词汇资源）：精准使用地道搭配（collocations）与话题词，允许极少低级拼写误；"
                        "④ GRA（语法多样性与准确性）：多数句子无语法错误，自然混用定语/状语/非谓语复合句。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="雅思听力 Part 3 多人学术讨论题如何快速规避“先提后否”干扰陷阱？",
                    back=(
                        "审题时先圈出说话人身份和核心限定词；听音频时紧盯转折修正词（actually, "
                        "on second thought, I used to think..., wait a minute）及双方最终达成一致的信号"
                        "（sounds like a plan, fair enough, let's stick to...），被一方否定的选项立即划掉。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="雅思口语 Part 3 面对宏观抽象问题如何用“4 步公式”避免冷场或跑题？",
                    back=(
                        "① 直接亮明核心立场（Direct Answer，避免一味 I think yes）；"
                        "② 给出 1-2 个核心理由（Reasoning，善用因果/对比视角如年轻人 vs 老年人）；"
                        "③ 补充具体现实案例（Example，结合中国城市/校园真实场景更有说服力）；"
                        "④ 简要让步或总结边界条件（Concession/Wrap-up），自然展现思辨深度。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="雅思小作文 Task 1 没有 Overview（总览段）会对分数造成什么致命影响？",
                    back=(
                        "官方评分标准中，Task Achievement 6 分要求呈现 Overview，7 分要求呈现清晰明确的"
                        "Overview（概括核心上升/下降趋势、最大最小值或最显著变化）。缺失 Overview 或在总览段"
                        "堆砌过多零碎具体数字，TA 分数通常会被硬性压在 5 分左右。"
                    ),
                ),
            ),
        ),
        # 5. 全栈 FastAPI + React + AI Agent 工程实战
        BlueprintSpec(
            slug="fullstack-fastapi-react-agent",
            title="全栈 FastAPI + React + AI Agent 工程实战",
            subtitle="从数据建模、安全鉴权、Agent 工具编排到流式前端与 Docker 生产发布的全链路实践",
            category="engineering",
            category_label="工程实战",
            difficulty="high",
            recommended_weekly_minutes=420,
            estimated_weeks=6,
            tags=("FastAPI", "React", "TypeScript", "AI Agent", "PostgreSQL", "全栈实战"),
            summary=(
                "用 6 周打造一个可直接写进简历与开源展示的生产级 AI 全栈应用：后端采用 FastAPI +"
                "SQLAlchemy 2.0 + PostgreSQL，AI 层落地带结构化护栏与确认再写的 Agent 工具编排，"
                "前端采用 React + TypeScript 实现流式交互与完整自动化测试部署。"
            ),
            completion_criteria=(
                "交付一个支持用户认证、严格跨用户隔离、带流式 AI Agent 工具调用与人工确认机制的"
                "全栈 Web 项目，后端 pytest 集成测试 + ruff + mypy 全绿，前端 TypeScript 零报错，"
                "支持 docker compose 一键启动。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：领域建模、PostgreSQL 迁移与 OpenAPI 契约",
                    tasks=(
                        BlueprintTaskSpec(
                            title="梳理核心业务用例、定义 OpenAPI 契约与统一错误码规范",
                            priority="HIGH",
                            planned_minutes=210,
                            day_offset=3,
                            completion_criteria=(
                                "完成前后端共享 API 文档（统一 camelCase JSON 与错误包络格式），"
                                "明确每个写接口的幂等策略与权限边界。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="设计 SQLAlchemy 2.0 ORM 模型与 Alembic 可逆数据库迁移",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=7,
                            completion_criteria=(
                                "定义完整外键、CHECK 长度/范围约束与复合查询索引，在本地 PostgreSQL "
                                "上验证 alembic upgrade head 与 downgrade 回滚均零报错。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：FastAPI 业务服务、鉴权安全与幂等写链路",
                    tasks=(
                        BlueprintTaskSpec(
                            title="实现 Session Cookie 认证、CSRF 双重提交校验与限流中间件",
                            priority="HIGH",
                            planned_minutes=270,
                            day_offset=12,
                            completion_criteria=(
                                "完成注册/登录/登出/会话轮换接口，Argon2 密码哈希存储，未登录返回"
                                "401、缺 CSRF 返回 403、越权访问他人资源统一返回 404。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="实现核心领域 CRUD 接口与乐观锁版本冲突检测",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=16,
                            completion_criteria=(
                                "所有请求体启用 Pydantic ConfigDict(extra='forbid') 严格校验，"
                                "写操作在单事务内同时落盘业务实体与审计快照。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="实现关键写接口 Idempotency-Key 防重与结构化日志追踪",
                            priority="MEDIUM",
                            planned_minutes=240,
                            day_offset=20,
                            completion_criteria=(
                                "重复请求命中幂等键返回一致响应不产生脏写，所有请求日志携带 "
                                "X-Request-Id 且严禁泄露密钥或敏感凭据。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：AI Agent 工具编排与 React 流式交互前端",
                    tasks=(
                        BlueprintTaskSpec(
                            title="构建 Pydantic 结构化输出 Agent、只读检索工具与确认再写护栏",
                            priority="HIGH",
                            planned_minutes=270,
                            day_offset=25,
                            completion_criteria=(
                                "Agent 可调用受限只读工具获取用户真实上下文并输出可验证的变更提案，"
                                "严禁模型绕过用户确认直接修改正式业务表，并支持确定性离线降级模式。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="搭建 React + Vite + TypeScript 前端工程与统一 API 客户端",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=29,
                            completion_criteria=(
                                "完成路由守卫、CSRF 自动透传封装、乐观更新与统一错误 toast 提示，"
                                "tsc --noEmit 与 eslint 全部通过。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="开发 Agent 流式对话面板与结构化提案 Diff 审核交互界面",
                            priority="HIGH",
                            planned_minutes=210,
                            day_offset=33,
                            completion_criteria=(
                                "实现 SSE/WebSocket 增量渲染、工具调用状态徽章、一键确认/驳回提案"
                                "及断线重连恢复，桌面与移动端视口均无布局错位。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：全链路自动化测试、性能压测与容器化部署",
                    tasks=(
                        BlueprintTaskSpec(
                            title="编写覆盖真实 PostgreSQL 的集成测试、越权测试与边界回归",
                            priority="HIGH",
                            planned_minutes=210,
                            day_offset=36,
                            completion_criteria=(
                                "pytest 覆盖核心正常流、401/403/404/409/422 异常流与跨用户隔离，"
                                "ruff check 与 mypy 0 报错且测试数据自动清理无残留。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="编写多阶段 Dockerfile、Compose 编排与健康检查上线文档",
                            priority="MEDIUM",
                            planned_minutes=210,
                            day_offset=40,
                            completion_criteria=(
                                "前后端镜像构建成功，配置 /healthz 与 /readyz 探针及环境变量模板，"
                                "在新环境执行一条 docker compose up 即可端到端跑通。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="FastAPI 中把同步阻塞 DB/HTTP 调用写进 `async def` 路由会导致什么严重后果？",
                    back=(
                        "同步阻塞 I/O 会直接卡死整个 asyncio 事件循环线程，导致所有并发请求排队超时。"
                        "正确做法：同步 SQLAlchemy/requests 路由声明为普通 `def`（由 FastAPI 自动放入"
                        "AnyIO 线程池执行），或在 `async def` 中通过 `anyio.to_thread.run_sync` 隔离执行。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="为什么生产级 AI Agent 应用普遍采用“提案审核-人工确认再写（Review-before-Write）”模式？",
                    back=(
                        "大模型存在幻觉、指令注入和参数误填风险，直接赋予写库权限可能静默篡改或破坏核心"
                        "业务数据。先生成结构化 Diff 提案、由用户显式确认并通过幂等键+乐观锁落库，"
                        "既保留 AI 规划效率，又保证数据一致性、可审计性与可回滚性。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="SQLAlchemy 2.0 中为什么应避免把数据库 Session 作为长生命周期全局对象共享？",
                    back=(
                        "Session 并非线程安全对象，且内部维护 Identity Map 缓存；长生命周期会话容易导致"
                        "连接池耗尽、读到陈旧脏快照以及并发请求互相污染事务。应按单次业务操作使用短生命周期"
                        "上下文管理器（session_scope），及时提交/回滚并归还连接。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="Cookie 会话认证下，HttpOnly + SameSite + Double-Submit CSRF Token 各自防御什么攻击？",
                    back=(
                        "HttpOnly 阻止前端 JS 读取会话 Cookie，降低 XSS 窃取凭据风险；SameSite=Lax/Strict "
                        "限制跨站子请求自动携带 Cookie；Double-Submit（服务端校验请求头 X-XSRF-TOKEN 与"
                        "可读 CSRF Cookie 一致且绑定当前会话）进一步阻断跨站请求伪造写操作。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="React 处理 LLM 流式输出时如何避免高频 Token 推送引发的页面卡顿与状态错乱？",
                    back=(
                        "① 使用函数式状态更新或节流/requestAnimationFrame 批量合并增量 chunk，减少逐字重渲染；"
                        "② 为每条流式消息绑定服务端消息 ID 与 AbortController，切换会话或组件卸载时立即取消旧流，"
                        "防止竞态覆写；③ 将已完成的静态历史消息用 React.memo 隔离。"
                    ),
                ),
            ),
        ),
        # 6. 软考中级/高级系统架构设计师通关指南
        BlueprintSpec(
            slug="ruankao-architect-guide",
            title="软考中级/高级系统架构设计师通关指南",
            subtitle="紧扣综合知识、案例分析与 2500 字架构论文三科全过 45 分标准，沉淀高分论文母版",
            category="certification",
            category_label="专业考证",
            difficulty="high",
            recommended_weekly_minutes=360,
            estimated_weeks=10,
            tags=("软考高级", "系统架构设计师", "案例分析", "软考论文", "质量属性"),
            summary=(
                "针对在职开发者备考软考系统架构设计师痛点（知识点杂、案例答不到踩分点、"
                "机考 2 小时写不完 2500 字论文），以 10 周聚焦高频真题、五大案例母题与 4 篇"
                "可复用真实项目论文母版，一次攻克三科 45+。"
            ),
            completion_criteria=(
                "综合知识近 5 年真题刷完且均分 >= 55/75、熟练掌握质量属性/数据库/微服务/嵌入式/"
                "Web 架构 5 类案例答题框架、独立产出 4 篇 2500 字以上高质量真实项目论文并完成"
                "至少 2 次 4 小时全真机考演练。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：软件工程、架构风格与质量属性体系构建",
                    tasks=(
                        BlueprintTaskSpec(
                            title="系统梳理计算机基础、操作系统、软件工程与知识产权高频考点",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=7,
                            completion_criteria=(
                                "完成第 1-4 章核心导图整理与 150 道历年单选真题，重点掌握"
                                "关键路径/挣值计算、著作权归属与开发模型选型，正确率 >= 80%。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="吃透软件架构风格、ABSD、质量属性效用树与 ATAM 评估法",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=14,
                            completion_criteria=(
                                "能默写 6 大质量属性（可用性/性能/安全性/可修改性/易用性/可测试性）"
                                "对应架构战术表，准确辨别场景中的敏感点与权衡点。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：分布式架构、数据库与云原生综合知识精刷",
                    tasks=(
                        BlueprintTaskSpec(
                            title="强化数据库范式/反范式、Redis 缓存、分库分表与事务隔离考点",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=21,
                            completion_criteria=(
                                "完成 120 道数据架构真题，熟练完成 E-R 转关系模式、候选码推导、"
                                "读写分离延迟应对与分布式事务选型对比。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="梳理微服务、SOA、云原生容器、安全加密与架构演进知识域",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=28,
                            completion_criteria=(
                                "掌握服务注册发现、熔断降级、API 网关、数字签名/PKI 证书体系"
                                "及零信任架构要点，专项选择题正确率 >= 80%。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="近 5 年综合知识真题限时 90 分钟成套刷题与错题消项",
                            priority="MEDIUM",
                            planned_minutes=330,
                            day_offset=34,
                            completion_criteria=(
                                "连续完成 5 套综合真题，每套得分稳定 >= 55 分，形成 2 页考前必背"
                                "易混概念与计算公式速查表。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：五大高频案例分析真题与踩分话术训练",
                    tasks=(
                        BlueprintTaskSpec(
                            title="专项突破“质量属性与架构评估”必考案例题（含效用树填表）",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=41,
                            completion_criteria=(
                                "精练近 8 年全部架构评估案例真题，能在 25 分钟内准确完成质量属性"
                                "归类、战术映射及“为何产生权衡点”的分条作答。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="专项突破“高并发 Web/微服务架构”与“数据持久化/缓存”案例",
                            priority="HIGH",
                            planned_minutes=330,
                            day_offset=48,
                            completion_criteria=(
                                "总结 Redis 集群、消息队列削峰、CQRS/ES、分库分表与无状态扩容"
                                "标准踩分术语，完成 10 道大题手打练习并与标答逐点核对。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="补齐“系统建模 UML/DDD”与“嵌入式/鸿蒙/物联网”选做题策略",
                            priority="MEDIUM",
                            planned_minutes=330,
                            day_offset=54,
                            completion_criteria=(
                                "明确自身机考“必做 1 题 + 选做 2 题”选题优先级，熟练使用机考"
                                "画图工具绘制类图/时序图/架构分层框图无卡顿。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：4 篇高分论文母版打磨与全真机考演练",
                    tasks=(
                        BlueprintTaskSpec(
                            title="基于真实工程项目撰写 4 篇核心主题论文母版（每篇 >= 2600 字）",
                            priority="HIGH",
                            planned_minutes=330,
                            day_offset=61,
                            completion_criteria=(
                                "覆盖微服务/云原生、高可用与性能优化、分布式数据存储/缓存、架构评估/DDD"
                                "四大高频命题方向，每篇含 300 字摘要、真实项目背景、具体落地细节与量化效果。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成 2 场全真机考联考演练（重点打磨 120 分钟论文盲打速度）",
                            priority="HIGH",
                            planned_minutes=300,
                            day_offset=67,
                            completion_criteria=(
                                "在无外部资料辅助下 110 分钟内独立敲完 2500+ 字完整论文并附"
                                "架构示意图，紧扣子题目要求无跑题、无空泛教材摘抄。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="ATAM 架构权衡分析法中，敏感点（Sensitivity Point）与权衡点（Tradeoff Point）有何区别？",
                    back=(
                        "敏感点是指对“某一个”特定质量属性具有显著影响的一个或多个架构决策/组件特性"
                        "（如加密算法位数直接影响安全性）；权衡点是指同时影响“多个”质量属性且往往彼此冲突"
                        "的特性（如增加数据副本数提升可用性与读性能，却降低了写性能与一致性）。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="软考系统架构设计师高分论文的五段式结构与推荐字数分配是什么？",
                    back=(
                        "① 摘要（约 300 字，单独成段概括背景、角色、核心方法与成果）；"
                        "② 项目背景与本人角色（约 400 字，交代真实业务规模、痛点及担任系统架构师职责）；"
                        "③ 紧扣题干的理论过渡（约 250 字，简明回应子问题一）；"
                        "④ 结合项目落地的三大核心技术实践（约 1300 字，正文核心，需有具体组件/参数/图表）；"
                        "⑤ 运行量化效果与不足反思（约 300 字，客观复盘经验与后续演进方向）。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="列出软件架构中“可用性”与“性能”各自最常考的 3 类核心架构战术。",
                    back=(
                        "可用性战术：① 错误检测（心跳、Ping/Echo、异常监控）；② 错误恢复（主备冗余、"
                        "热备/温备切换、重试回滚、事务）；③ 错误预防（服务下线维护、熔断限流、进程监控）。"
                        "性能战术：① 资源需求控制（减少计算复杂度、限制事件响应频次）；② 资源管理"
                        "（并发多线程、引入缓存/副本、异步队列削峰）；③ 资源仲裁（优先级调度算法）。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="分布式事务场景下，2PC、TCC、本地消息表与 Saga 模式在软考案例中如何选型？",
                    back=(
                        "2PC 强一致但同步阻塞、吞吐低，适合短事务内部数据库集群；TCC（Try-Confirm-Cancel）"
                        "性能高但业务侵入大，适合资金扣减等高并发核心链路；本地消息表/事务消息基于最终一致、"
                        "实现简单解耦，适合电商下单通知积分/物流；Saga 将长事务拆为子事务+补偿事务，适合跨系统长流程。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="CQRS（命令查询职责分离）与事件溯源（Event Sourcing）各自解决什么架构痛点？",
                    back=(
                        "CQRS 将写模型（命令侧，强调业务校验与强一致）与读模型（查询侧，强调反范式宽表、"
                        "ES/Redis 加速）物理或逻辑分离，解决读写比例极度失衡及复杂报表拖慢写入的问题；"
                        "事件溯源不直接覆写当前状态，而是追加存储不可变领域事件流，支持完整审计追溯与任意时间点状态重放。"
                    ),
                ),
            ),
        ),
        # 7. 100 天科学减脂与体能精力重塑计划
        BlueprintSpec(
            slug="fat-loss-energy-100d",
            title="100 天科学减脂与体能精力重塑计划",
            subtitle="以可持续热量缺口、抗阻保肌 + Zone 2 有氧与高质量睡眠节律为核心的 14 周重塑方案",
            category="health",
            category_label="健康体能",
            difficulty="medium",
            recommended_weekly_minutes=240,
            estimated_weeks=14,
            tags=("科学减脂", "力量训练", "Zone2有氧", "高蛋白饮食", "精力管理"),
            summary=(
                "拒绝极端节食与过度有氧导致的暴食反弹。本计划以 100 天（14 周）为周期，"
                "循序渐进建立每日 300-500 kcal 安全热量缺口、每周 3 次全身/分化抗阻保肌与"
                "2 次 Zone 2 有氧，同时同步优化白天专注精力与夜间睡眠质量。"
            ),
            completion_criteria=(
                "100 天内实现体脂率下降 3%-6%（或腰围缩减 >= 5cm）、核心复合动作力量保持或提升、"
                "饮食与训练打卡完成率 >= 80%，并形成无需刻意忍耐的长期饮食与作息习惯。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：基线体测、TDEE 热量预算与作息校准",
                    tasks=(
                        BlueprintTaskSpec(
                            title="采集基线体重/腰围/体脂数据并测算个人 TDEE 与宏量营养预算",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=7,
                            completion_criteria=(
                                "完成清晨空腹体重、肚脐腰围、体态照片留档，计算出每日目标热量"
                                "（TDEE - 350 kcal）及蛋白质（>= 1.6g/kg）分配方案。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="建立 7 天饮食称重记录习惯与固定起床/咖啡因截止作息",
                            priority="HIGH",
                            planned_minutes=270,
                            day_offset=15,
                            completion_criteria=(
                                "连续 7 天如实记录三餐与饮品热量（允许误差 10%），14:00 后停止"
                                "咖啡因摄入，保证每晚睡眠时长 >= 7 小时。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：高蛋白饮食执行与基础抗阻动作定型",
                    tasks=(
                        BlueprintTaskSpec(
                            title="打造 6 套工作日高蛋白快手备餐/外卖点单白名单并连续执行 2 周",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=25,
                            completion_criteria=(
                                "形成可复制的早餐/午餐/晚餐蛋白与慢碳搭配清单，连续 14 天有至少"
                                "12 天达标蛋白质目标且含糖饮料零摄入。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成基础抗阻动作模式打磨（深蹲/硬拉/推举/划船）与核心稳定训练",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=36,
                            completion_criteria=(
                                "每周完成 3 次 45 分钟全身抗阻训练（共 6 次），录像自查深蹲与铰链"
                                "动作无代偿腰疼，记录全部动作基准重量与次数。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="建立每日 8000 步 NEAT 活动底线与每周 2 次 Zone 2 有氧节奏",
                            priority="MEDIUM",
                            planned_minutes=360,
                            day_offset=46,
                            completion_criteria=(
                                "连续 2 周日均步数 >= 8000 步，完成 4 次 35-45 分钟 Zone 2 慢跑/"
                                "爬坡（心率维持在最大心率 60%-70%，可顺畅说短句）。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：渐进超负荷增肌与 Zone 2 燃脂强化",
                    tasks=(
                        BlueprintTaskSpec(
                            title="切换上下肢/推拉腿分化训练并执行 3 周渐进超负荷周期",
                            priority="HIGH",
                            planned_minutes=360,
                            day_offset=57,
                            completion_criteria=(
                                "完成 9 次结构化力量训练，主要复合动作训练容量（重量×次数×组数）"
                                "较阶段二提升 >= 10%，无关节劳损。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="中期复测评估与餐食宏量营养动态微调",
                            priority="MEDIUM",
                            planned_minutes=360,
                            day_offset=67,
                            completion_criteria=(
                                "对比第 1 天与第 60 天周均体重及腰围趋势，根据减重速率（理想为每周"
                                "体重 0.5%-0.8%）微调碳水 +/- 150 kcal 并安排 1 次高碳补给日。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="强化有氧体能与工作间隙 10 分钟拉伸/精力恢复微习惯",
                            priority="MEDIUM",
                            planned_minutes=360,
                            day_offset=78,
                            completion_criteria=(
                                "Zone 2 同配速下平均心率下降 3-5 bpm 或持续时间延长至 50 分钟，"
                                "午后犯困频次明显下降，久坐肩颈僵硬得到缓解。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：平台期破局与长期体态精力维持体系",
                    tasks=(
                        BlueprintTaskSpec(
                            title="执行 2 周精雕期排查隐藏热量与睡眠压力管理",
                            priority="MEDIUM",
                            planned_minutes=300,
                            day_offset=87,
                            completion_criteria=(
                                "排查酱料/坚果/零食等隐藏热量与 NEAT 隐性下降，保持稳定热量缺口"
                                "与每周 3 练抗阻，突破或预防平台期。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成 100 天终期体测复盘并过渡至不反弹维持热量（Reverse Diet）",
                            priority="HIGH",
                            planned_minutes=270,
                            day_offset=95,
                            completion_criteria=(
                                "输出 100 天体重/腰围/力量变化曲线对比报告，分两周将热量逐步回调至"
                                "新 TDEE 维持线，定稿适合未来一年的每周 3 练常驻课表。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="TDEE（每日总能量消耗）由哪四部分构成？为什么减脂期安全缺口推荐 300-500 kcal？",
                    back=(
                        "TDEE = 基础代谢 BMR（约 60%-70%）+ 非运动性产热 NEAT（步行/日常活动，15%-30%）"
                        "+ 食物热效应 TEF（约 10%）+ 刻意运动消耗 EAT（5%-10%）。"
                        "缺口控制在 300-500 kcal 既能稳步减脂，又能避免基础代谢与 NEAT 断崖下跌、肌肉大量流失和暴食反弹。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="为什么减脂期必须保持高蛋白摄入（1.6-2.2g/kg 体重）并配合抗阻训练？",
                    back=(
                        "① 能量负平衡时身体易同时分解肌肉与脂肪，足够蛋白质 + 机械张力刺激是保住瘦体重的"
                        "必要条件；② 蛋白质的食物热效应（TEF 20%-30%）远高于碳水和脂肪；③ 蛋白质饱腹感最强，"
                        "能显著降低减脂期的饥饿感与情绪性进食风险。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="什么是 Zone 2 有氧训练？为什么它对减脂和全天精力恢复格外友好？",
                    back=(
                        "Zone 2 指最大心率的 60%-70%（约 180-年龄 左右，体感为能完整说短句但微喘）的"
                        "中低强度稳态有氧。该区间主要依赖慢肌纤维线粒体氧化脂肪酸供能，乳酸堆积极少，"
                        "既能高效提升有氧底座与恢复能力，又不会像过量 HIIT 那样严重消耗神经精力或诱发暴食。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="体重连续两周不降遇到“减脂平台期”时，科学的四步排查顺序是什么？",
                    back=(
                        "① 核对饮食误差（食用油、调味酱、坚果、外食估算是否多出 200-400 kcal）；"
                        "② 检查水分与生理周期波动（看 7 日移动平均体重与腰围，而非单日体重）；"
                        "③ 检查 NEAT 是否无意识减少（如每日步数从 9000 掉到 4000）；"
                        "④ 若前 3 项无误，可小幅增加日常步数或安排 3-7 天维持热量饮食缓冲，再重估新 TDEE。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="睡眠不足（< 6 小时）为何会同时破坏减脂效率与白天认知专注力？",
                    back=(
                        "睡眠剥夺会升高饥饿素（Ghrelin）并降低瘦素（Leptin），导致对高糖高脂食物的渴求激增；"
                        "同时升高皮质醇并降低胰岛素敏感性，使能量缺口下肌肉流失比例显著上升；"
                        "大脑前额叶执行功能下降，直接表现为注意力涣散和冲动决策增多。"
                    ),
                ),
            ),
        ),
        # 8. 独立开发者 30 天从 0 上线微 SaaS 产品
        BlueprintSpec(
            slug="indie-micro-saas-30d",
            title="独立开发者 30 天从 0 上线微 SaaS 产品",
            subtitle="聚焦单一高频痛点：需求预验证、极简 MVP 交付、订阅收款闭环与首批付费种子用户获取",
            category="indie",
            category_label="独立开发",
            difficulty="high",
            recommended_weekly_minutes=480,
            estimated_weeks=4,
            tags=("独立开发", "Micro-SaaS", "MVP", "支付闭环", "冷启动"),
            summary=(
                "打破独立开发者“闷头写代码 3 个月上线零用户”的魔咒。用 30 天严格践行先验证后开发、"
                "单核心价值交付、尽早接入支付与多渠道冷启动分发，跑通从 0 到第一笔真实 MRR 收入的闭环。"
            ),
            completion_criteria=(
                "完成 10 位目标用户痛点访谈与高转化落地页验证、上线具备核心价值流与付费墙的公网微 SaaS、"
                "接入真实支付/订阅回调与基础埋点分析、完成 3+ 渠道发布并获取首批活跃种子用户或首单付费。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：细分痛点验证与 Landing Page 预售测试",
                    tasks=(
                        BlueprintTaskSpec(
                            title="锁定细分垂直场景并完成 10 位目标用户的 Mom Test 痛点访谈",
                            priority="HIGH",
                            planned_minutes=150,
                            day_offset=2,
                            completion_criteria=(
                                "筛选出目标用户当前已在花钱或高频手动解决的明确痛点，整理 10 份"
                                "访谈纪要并确认核心付费意愿与可替代竞品短板。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="上线单页 Landing Page + Waitlist 收集并验证首批点击转化",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=5,
                            completion_criteria=(
                                "落地页明确阐述“为谁解决什么痛点 + 交互预览 + 定价锚点”，在 2 个"
                                "垂直社区投放获得 >= 100 真实 UV 并收集到首批候选试用邮箱。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：核心 MVP 闭环开发与数据埋点",
                    tasks=(
                        BlueprintTaskSpec(
                            title="用 MoSCoW 砍掉 80% 枝节功能，锁定 1 个核心 Aha Moment 流程",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=9,
                            completion_criteria=(
                                "输出严格控制在 3 个核心页面以内的 MVP PRD 与数据表设计，搭建起"
                                "含认证、用户隔离和基础框架的最小可运行工程。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成核心业务引擎开发并确保新用户 2 分钟内体验到核心价值",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=13,
                            completion_criteria=(
                                "主价值链路端到端可用，内置一键示例数据降低冷启动门槛，核心 API "
                                "异常均有友好提示与日志告警。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="接入关键漏斗埋点（访问->注册->核心动作->付费页）与反馈入口",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=16,
                            completion_criteria=(
                                "部署轻量分析工具与页面内一键反馈表单，能实时查看每日新增注册、"
                                "核心功能激活率与 7 日留存趋势。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：订阅支付集成、合规完备与生产上线",
                    tasks=(
                        BlueprintTaskSpec(
                            title="集成订阅/一次性收款渠道（Stripe/LemonSqueezy/微信支付宝）与 Webhook",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=19,
                            completion_criteria=(
                                "在沙箱与生产小额实测跑通下单、支付成功 Webhook 验签、权益自动开通"
                                "与续费/取消订阅状态同步，支持幂等防重。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="补齐隐私政策/服务条款/SEO Meta/OG 卡片与自定义域名 HTTPS 部署",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=22,
                            completion_criteria=(
                                "生产域名开启自动 SSL 与数据库定时备份，分享链接预览图完整美观，"
                                "Lighthouse 性能与 SEO 基础分 >= 85。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="邀请 5 名内测用户走查全流程并清零 P0/P1 阻断缺陷",
                            priority="HIGH",
                            planned_minutes=150,
                            day_offset=24,
                            completion_criteria=(
                                "记录并修复内测暴露的全部注册、支付、移动端适配与文案歧义问题，"
                                "录制 60 秒清晰的产品演示短视频。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=4,
                    title="阶段四：多渠道冷启动发布与首批种子用户迭代",
                    tasks=(
                        BlueprintTaskSpec(
                            title="执行首发日分发（V2EX/即刻/小红书/Product Hunt/Reddit/X）",
                            priority="HIGH",
                            planned_minutes=150,
                            day_offset=26,
                            completion_criteria=(
                                "针对不同社区定制原生故事化首发帖（非硬广），带 60 秒演示 GIF/"
                                "视频与早鸟优惠码，24 小时内高频互动回复全部评论。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="深度回访前 10 位活跃/流失用户并发布 V1.1 针对性迭代",
                            priority="HIGH",
                            planned_minutes=150,
                            day_offset=28,
                            completion_criteria=(
                                "完成至少 5 次深度用户复盘，定位转化卡点并上线 1 次针对性改进，"
                                "输出 30 天冷启动数据复盘报告与下月增长计划。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="《The Mom Test》需求访谈的核心避坑原则是什么？",
                    back=(
                        "永远不要问“你觉得我这个点子怎么样 / 将来会付费吗”（对方出于礼貌只会说好）。"
                        "只问对方过去的真实行为与成本：最近一次遇到该问题是什么时候？当时怎么解决的？"
                        "花了多少时间或金钱？有没有尝试寻找替代工具？"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="微 SaaS 早期定价设计中常见的三个关键策略是什么？",
                    back=(
                        "① 按价值指标分层而非堆功能清单（如 2-3 档，突出中间推荐档形成价格锚点）；"
                        "② 慎用无限制永久免费档（易吸引零付费意愿流量却增加客服与算力成本，改用限时试用或额度限制）；"
                        "③ 同时提供月付与年付折扣（如年付省 2 个月），加速早期现金流回笼。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="SaaS 核心经营指标 MRR、Churn Rate、LTV、CAC 之间的健康关系是什么？",
                    back=(
                        "MRR 为月度经常性收入；Churn Rate 为月流失率（月流失 10% 意味着平均生命周期仅 10 个月）；"
                        "LTV ≈ ARPU × 毛利率 / Churn Rate；健康模型通常要求 LTV / CAC >= 3 且 CAC 回收期 <= 6-12 个月。"
                        "独立微 SaaS 早期更应优先压低获客成本（靠内容/SEO/社区）并紧盯激活留存。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="支付 Webhook 回调处理中哪 3 个工程防线绝对不能省略？",
                    back=(
                        "① 必须校验支付平台签名（HMAC/官方 SDK）防伪造回调；"
                        "② 必须基于事件 ID（event_id）做数据库幂等去重，因为平台会因超时多次重试同一事件；"
                        "③ 权益开通逻辑须以服务端查单或验签后的 Webhook 为准，绝不信任前端跳转 success URL 参数。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="独立产品上线后如何用“Programmatic SEO + Build in Public”构建可持续自然流量？",
                    back=(
                        "Build in Public 在社区持续分享真实开发进展、踩坑复盘与营收里程碑，获取高信任度种子用户；"
                        "同时围绕用户搜索意图搭建高质量免费小工具页、竞品对比页或垂直模板落地页（长尾 SEO），"
                        "将一次性发布流量转化为长期稳定的自然搜索获客漏斗。"
                    ),
                ),
            ),
        ),
        # 9. 大学英语六级 550+ 6 周冲刺
        BlueprintSpec(
            slug="cet6-550-6w",
            title="大学英语六级 550+ 6 周冲刺",
            subtitle="围绕六级核心高频词、长对话与讲座听力、仔细阅读定位及汉译英高频主题集中提分",
            category="language",
            category_label="外语提升",
            difficulty="medium",
            recommended_weekly_minutes=300,
            estimated_weeks=6,
            tags=("英语六级", "CET-6", "真题冲刺", "听力精听", "汉译英"),
            summary=(
                "面向目标 550+ 高分（免修/保研/求职加分）的在校大学生，剔除低效死背厚词典，"
                "用 6 周紧扣近 5 年六级真题，重点抢分占总分 70% 的听力与阅读，同时用高分句式模板"
                "拉高翻译与写作稳定输出。"
            ),
            completion_criteria=(
                "背完六级高频核心词 1200+（熟悉真题熟词僻义）、完成近 10 套真题精刷与听力精听、"
                "整理 15 个高频汉译英中国话题主题词库与 5 套万能论证段落、考前 3 套全真限时模考"
                "换算分稳定 >= 550 分。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：真题高频词速记与摸底诊断",
                    tasks=(
                        BlueprintTaskSpec(
                            title="完成 1 套近年六级真题限时摸底并定位主要失分板块",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=4,
                            completion_criteria=(
                                "严格按 130 分钟考场时间完成套卷并对照评分换算表核算各板块得分，"
                                "明确听力、阅读、写译三块各自需提升的分值目标。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="结合真题语境完成 1200 个六级高频核心词与熟词僻义两轮滚动记忆",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=8,
                            completion_criteria=(
                                "利用间隔重复完成核心高频词过筛，重点掌握近义辨析与真题高频词组"
                                "（如 account for, attribute to, give rise to 等），自测识别率 >= 90%。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="攻克长篇信息匹配与选词填空词性预判技巧",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=12,
                            completion_criteria=(
                                "完成 6 套长篇匹配（单篇 <= 12 分钟，正确率 >= 9/10）与 6 套选词填空"
                                "（按词性分组缩小备选范围，正确率 >= 7/10）。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：听力讲座精听与仔细阅读高分突破",
                    tasks=(
                        BlueprintTaskSpec(
                            title="专项突破六级听力长对话与篇章理解（视听一致+同义替换）",
                            priority="HIGH",
                            planned_minutes=210,
                            day_offset=17,
                            completion_criteria=(
                                "完成 6 套真题 Section A/B 精听，练就放音前 20 秒速扫选项划出差异词"
                                "的习惯，前 15 题正确率稳定 >= 12/15。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="攻克六级听力 Section C 学术讲座（14 分/题高权重板块）",
                            priority="HIGH",
                            planned_minutes=210,
                            day_offset=22,
                            completion_criteria=(
                                "完成 18 篇真题讲座精听与跟读，熟练捕捉开头主旨、列举序数词及转折"
                                "强调信号词，Section C 10 题稳定对 >= 7 题。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="精刷 16 篇仔细阅读真题并拆解五大错误选项特征",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=26,
                            completion_criteria=(
                                "每篇严格控制在 9 分钟内完成，逐题标注题干在原文的精准定位句及"
                                "同义改写链路，仔细阅读 10 题稳定对 >= 8 题。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：汉译英、写作升级与考前全真套卷演练",
                    tasks=(
                        BlueprintTaskSpec(
                            title="精练 15 篇中国文化/科技/生态/经济高频汉译英并沉淀拆分句型",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=30,
                            completion_criteria=(
                                "熟练运用“确定主干 -> 无主句转被动/there be -> 定语从句/非谓语整合"
                                "修饰语”三步法，背熟 100 个高频中国特色主题表达。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="打磨六级哲理/议论文/图表 3 类写作框架与高级替换句式",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=35,
                            completion_criteria=(
                                "完成 6 篇 25 分钟限时作文（160-200 词），消灭主谓不一致和低级拼写"
                                "错误，熟练融入倒装、非谓语及让步状语从句提升表达档次。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="完成 3 套最新真题 130 分钟全真考场模拟（含涂卡与听力无缝衔接）",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=39,
                            completion_criteria=(
                                "严格按下午 15:00-17:25 考场节奏（写作 30m -> 听力 30m -> 阅读 40m -> "
                                "翻译 25m -> 检查 5m）完成 3 套模拟，估分均 >= 550 分。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="六级听力 Section C 讲座题（分值占比最高）的四大出题位置与信号词规律是什么？",
                    back=(
                        "① 开头首尾句常出主旨题；② 逻辑转折处（but, however, yet, actually, in fact）；"
                        "③ 因果与强调处（therefore, the key point is, what matters most is, 最高级/唯一词）；"
                        "④ 问答互动与列举处（自问自答句后的回答往往直接对应正确选项）。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="六级仔细阅读最常见的 5 类干扰项陷阱是什么？",
                    back=(
                        "① 偷换概念/张冠李戴（把 A 的观点安在 B 头上）；② 绝对化/扩大范围（原文 some/may "
                        "被改为 all/must/only）；③ 因果倒置或强加因果；④ 正反混淆（忽略原文否定词或虚拟语气）；"
                        "⑤ 原词拼凑但语义无中生有（正确选项往往是原文句意的高度同义改写）。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="六级汉译英遇到汉语“无主句”或“长定语流水句”时如何避免中式逐字硬译？",
                    back=(
                        "① 无主句优先转为英语被动语态、形式主语 it（It is widely acknowledged that...）"
                        "或补充泛指主语 people/one/there be；② 长定语后置转化为介词短语、过去/现在分词短语"
                        "或 which/that 定语从句；③ 流水句按主次逻辑保留 1 个核心谓语，其余动作降级为非谓语或从句。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="六级作文如何在 25 分钟内稳拿高分档（110+/150）？",
                    back=(
                        "① 审题立意 2 分钟列 3 段提纲（引出话题+亮明观点 / 两点分论点+具体例证 / 总结展望+建议）；"
                        "② 控制篇幅在 160-200 词，优先保证零低级语法拼写错误而非生造晦涩大词；"
                        "③ 每段首句清晰点题，段内恰当使用 2-3 个非谓语/定语从句/强调句展现句式多样性。"
                    ),
                ),
            ),
        ),
        # 10. 开源社区贡献与 GitHub 持续输出养成
        BlueprintSpec(
            slug="opensource-github-habit",
            title="开源社区贡献与 GitHub 持续输出养成",
            subtitle="从读懂中大型开源仓库源码、合入首个高质量 PR 到持续维护个人代表作的 8 周养成计划",
            category="opensource",
            category_label="开源贡献",
            difficulty="medium",
            recommended_weekly_minutes=240,
            estimated_weeks=8,
            tags=("开源贡献", "GitHub", "Pull Request", "源码阅读", "技术影响力"),
            summary=(
                "帮助开发者跨过“只会 Star 不敢提 PR”的心理门槛：8 周内完成目标开源生态筛选、"
                "本地测试调试、认领 Good First Issue 合入高质量 PR，并建立个人开源项目与月度"
                "技术写作输出习惯，沉淀可验证的工程师公开履历。"
            ),
            completion_criteria=(
                "在真实活跃开源仓库成功提交并跟进至少 2 个高质量 PR（含代码修复/单测/文档改进，至少 1 个"
                "已合并或进入 Review 尾声）、发布或精修 1 个带完整文档与 CI 的个人开源代表作、"
                "撰写 2 篇深度源码剖析或贡献复盘文章。"
            ),
            stages=(
                BlueprintStageSpec(
                    order_index=1,
                    title="阶段一：锁定目标开源生态与本地源码环境跑通",
                    tasks=(
                        BlueprintTaskSpec(
                            title="筛选 2-3 个活跃且社区友好的目标仓库并完成贡献规范研读",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=5,
                            completion_criteria=(
                                "按自身主力技术栈选出近 30 天持续有合并记录、含 CONTRIBUTING.md "
                                "与完善单测体系的目标项目，记录其代码风格与提交流程要求。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="Fork/Clone 仓库并在本地全量跑通 Lint、类型检查与单元测试",
                            priority="HIGH",
                            planned_minutes=180,
                            day_offset=10,
                            completion_criteria=(
                                "配置好 upstream 远端同步，本地完整运行至少 1 个核心模块的测试套件"
                                "与断点调试，输出 1 份核心目录结构与入口调用链笔记。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="排查 5 个开放 Issue 并通过编写最小复现用例验证根因",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=16,
                            completion_criteria=(
                                "筛选出 2 个可稳定本地复现的 Bug 或明确缺口（优先 good first issue / "
                                "help wanted），在对应 Issue 下给出清晰的复现环境与初步定位分析。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=2,
                    title="阶段二：首个高质量 Pull Request 交付与 Code Review 实战",
                    tasks=(
                        BlueprintTaskSpec(
                            title="提交第 1 个低摩擦高质量 PR（文档/类型补全/边缘单测修复）跑通全流程",
                            priority="HIGH",
                            planned_minutes=210,
                            day_offset=22,
                            completion_criteria=(
                                "在独立特性分支完成最小变更集，关联 Issue、补充测试、通过全部 GitHub "
                                "Actions CI 检查，按模板写明背景、改动点与验证步骤。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="认领实质性 Bug Fix 或小特性开发并完成第 2 个核心代码 PR",
                            priority="HIGH",
                            planned_minutes=240,
                            day_offset=30,
                            completion_criteria=(
                                "包含清晰的回归单元测试证明修前失败、修后通过，无无关格式化噪声，"
                                "使用 git rebase 保持提交记录干净可读。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="专业响应 Maintainer Code Review 意见并跟进至合入",
                            priority="HIGH",
                            planned_minutes=210,
                            day_offset=36,
                            completion_criteria=(
                                "48 小时内逐条回应所有 Review 建议并补充修改或技术权衡解释，"
                                "沉淀一份个人开源协作避坑与沟通清单。"
                            ),
                        ),
                    ),
                ),
                BlueprintStageSpec(
                    order_index=3,
                    title="阶段三：个人开源代表作精修与持续影响力输出",
                    tasks=(
                        BlueprintTaskSpec(
                            title="精修个人 GitHub 主页 README 与 1 个旗舰开源项目工程规范",
                            priority="MEDIUM",
                            planned_minutes=210,
                            day_offset=43,
                            completion_criteria=(
                                "旗舰仓库具备双语或精炼 README、架构图、LICENSE、GitHub Actions "
                                "自动测试徽章与清晰 Quickstart，GitHub Profile 展示重点作品。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="参与社区 Issue 复现协助或 Review 他人 PR（累计 >= 3 次建设性互动）",
                            priority="LOW",
                            planned_minutes=210,
                            day_offset=50,
                            completion_criteria=(
                                "在目标社区帮助其他用户排查配置问题或提供可复现验证，建立持续"
                                "可见的社区信任与协作连接。"
                            ),
                        ),
                        BlueprintTaskSpec(
                            title="发布 2 篇深度源码剖析或开源 PR 实战复盘文章并制定季度输出节奏",
                            priority="MEDIUM",
                            planned_minutes=180,
                            day_offset=55,
                            completion_criteria=(
                                "在博客/掘金/GitHub Discussions 公开发布 2 篇含架构图与真实代码解析"
                                "的高质量技术文章，固化每周 2-3 小时开源贡献节奏。"
                            ),
                        ),
                    ),
                ),
            ),
            flashcards=(
                BlueprintFlashcardSpec(
                    front="一个容易被 Maintainer 快速合入的高质量 Pull Request 必须具备哪 5 个要素？",
                    back=(
                        "① 原子化最小变更集（只解决一个问题，不夹带无关文件格式化）；"
                        "② 明确关联背景 Issue（Closes #xxx）；"
                        "③ 附带可证伪的单元测试（修前必挂、修后必过）；"
                        "④ 清晰的 PR 描述（动机、方案取舍、验证方式）；"
                        "⑤ 提交前本地跑通 Lint/Typecheck 且所有 CI 检查变绿。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="开源协作中 `git rebase` 与 `git merge` 的适用场景及 `git rebase -i` 的常见用途是什么？",
                    back=(
                        "在个人尚未合并的特性分支同步 upstream/main 最新提交时，优先用 `git rebase` "
                        "保持线性整洁历史；切忌对已经多人协作的公共主干分支做 rebase 强推。"
                        "`git rebase -i` 可用于将开发过程零碎的 'wip/fix typo' 提交 squash 压缩为"
                        "1-2 个语义清晰的规范 Commit。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="三大主流开源协议 MIT、Apache-2.0 与 GPL-3.0 在商用与传染性上有何关键区别？",
                    back=(
                        "MIT 最宽松：可闭源商用修改，只需保留版权与许可声明；"
                        "Apache-2.0 在宽松基础上增加了明确的专利授权条款及修改说明要求，适合企业级项目；"
                        "GPL-3.0 具强传染性（Copyleft）：衍生修改作品若对外分发也必须以 GPL-3.0 开源。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="面对数万行陌生开源仓库，最高效的自顶向下源码阅读路径是什么？",
                    back=(
                        "切忌从第一行文件顺序死啃。正确路径：① 读 README/架构文档/pyproject 或 package.json "
                        "厘清模块边界与依赖；② 挑一条最核心的单测或 CLI 入口下断点单步调试，画出真实调用栈；"
                        "③ 结合 git log 查看核心文件演进历史，理解作者当初的设计动机。"
                    ),
                ),
                BlueprintFlashcardSpec(
                    front="在开源社区向 Maintainer 提问或回应 Code Review 意见时应遵守哪些非同步沟通礼仪？",
                    back=(
                        "① 提问提供最小可复现代码、版本号、完整报错栈与已尝试排查步骤（避免“跑不起来怎么办”）；"
                        "② 尊重维护者时间，合理间隔礼貌 ping 而非连环催促；"
                        "③ 收到质疑时就事论事、用基准测试或规范文档支撑观点，采纳改动后主动标记 resolved。"
                    ),
                ),
            ),
        ),
    )


BLUEPRINT_CATALOG: tuple[BlueprintSpec, ...] = _build_catalog()
_BLUEPRINT_BY_SLUG: dict[str, BlueprintSpec] = {
    bp.slug: bp for bp in BLUEPRINT_CATALOG
}
ALL_BLUEPRINT_CATEGORIES: tuple[str, ...] = tuple(
    sorted({bp.category for bp in BLUEPRINT_CATALOG})
)


def _serialize_blueprint(spec: BlueprintSpec) -> dict[str, Any]:
    return {
        "slug": spec.slug,
        "title": spec.title,
        "subtitle": spec.subtitle,
        "category": spec.category,
        "categoryLabel": spec.category_label,
        "difficulty": spec.difficulty,
        "recommendedWeeklyMinutes": spec.recommended_weekly_minutes,
        "estimatedWeeks": spec.estimated_weeks,
        "tags": list(spec.tags),
        "summary": spec.summary,
        "completionCriteria": spec.completion_criteria,
        "stageCount": spec.stage_count,
        "taskCount": spec.task_count,
        "flashcardCount": spec.flashcard_count,
        "totalPlannedMinutes": spec.total_planned_minutes,
        "stages": [
            {
                "orderIndex": stage.order_index,
                "title": stage.title,
                "tasks": [
                    {
                        "title": task.title,
                        "priority": task.priority,
                        "plannedMinutes": task.planned_minutes,
                        "dayOffset": task.day_offset,
                        "completionCriteria": task.completion_criteria,
                    }
                    for task in stage.tasks
                ],
            }
            for stage in spec.stages
        ],
        "flashcards": [
            {
                "front": card.front,
                "back": card.back,
            }
            for card in spec.flashcards
        ],
    }


def list_blueprints(category: str | None = None) -> dict[str, Any]:
    """List curated goal blueprints, optionally filtered case-insensitively by category."""
    normalized = category.strip().lower() if category is not None else ""
    if normalized:
        matched = [bp for bp in BLUEPRINT_CATALOG if bp.category.lower() == normalized]
    else:
        matched = list(BLUEPRINT_CATALOG)
    return {
        "total": len(matched),
        "categories": list(ALL_BLUEPRINT_CATEGORIES),
        "items": [_serialize_blueprint(bp) for bp in matched],
    }


def get_blueprint(slug: str) -> dict[str, Any]:
    """Return a single curated blueprint by slug or raise 404 BLUEPRINT_NOT_FOUND."""
    spec = _BLUEPRINT_BY_SLUG.get(slug)
    if spec is None:
        raise ApiError(404, BLUEPRINT_NOT_FOUND_CODE, BLUEPRINT_NOT_FOUND_MESSAGE)
    return _serialize_blueprint(spec)


def _scale_planned_minutes(base_minutes: int, optimism_ratio: float) -> int:
    """Scale planned minutes by optimism ratio, rounded to nearest 5m, >= 15m."""
    scaled = base_minutes * optimism_ratio
    rounded_5 = int(math.floor((scaled + 2.5) / 5.0)) * 5
    return max(15, rounded_5)


def install_blueprint(
    session: Session,
    user: User,
    slug: str,
    *,
    weekly_available_minutes: int = 360,
    start_date: date | None = None,
    apply_cognitive_calibration: bool = True,
    include_flashcards: bool = True,
) -> dict[str, Any]:
    """Atomically install a curated blueprint into real PostgreSQL rows for `user`.

    Runs in one DB transaction: Goal + Stages + Tasks + GoalAudit + optional ReviewCards.
    """
    spec = _BLUEPRINT_BY_SLUG.get(slug)
    if spec is None:
        raise ApiError(404, BLUEPRINT_NOT_FOUND_CODE, BLUEPRINT_NOT_FOUND_MESSAGE)

    zone = resolve_user_zone(user.timezone)
    effective_start = (
        start_date
        if start_date is not None
        else datetime.now(UTC).astimezone(zone).date()
    )

    if apply_cognitive_calibration:
        profile = build_cognitive_profile(
            session,
            user.id,
            user_timezone=user.timezone,
        )
        applied_optimism_ratio = round(float(profile["optimismRatio"]), 2)
    else:
        applied_optimism_ratio = 1.0

    # Pre-compute calibrated task schedules sequentially from effective_start so
    # due dates are strictly monotonic (>= effective_start) and reflect weekly capacity.
    scheduled_stages: list[tuple[BlueprintStageSpec, list[tuple[BlueprintTaskSpec, int, date]]]] = []
    cumulative_minutes = 0
    prev_due_date = effective_start
    max_task_due_date = effective_start

    for stage_spec in spec.stages:
        scheduled_tasks: list[tuple[BlueprintTaskSpec, int, date]] = []
        for task_spec in stage_spec.tasks:
            calibrated_minutes = _scale_planned_minutes(
                task_spec.planned_minutes, applied_optimism_ratio
            )
            cumulative_minutes += calibrated_minutes
            day_offset = max(
                0,
                math.ceil((cumulative_minutes * 7) / weekly_available_minutes) - 1,
            )
            candidate_due = effective_start + timedelta(days=day_offset)
            task_due = candidate_due if candidate_due >= prev_due_date else prev_due_date
            prev_due_date = task_due
            if task_due > max_task_due_date:
                max_task_due_date = task_due
            scheduled_tasks.append((task_spec, calibrated_minutes, task_due))
        scheduled_stages.append((stage_spec, scheduled_tasks))

    total_calibrated_minutes = cumulative_minutes
    estimated_weeks = max(1, math.ceil(total_calibrated_minutes / weekly_available_minutes))
    goal_due_date = max(
        max_task_due_date,
        effective_start + timedelta(days=estimated_weeks * 7),
    )

    goal_priority = "HIGH" if spec.difficulty == "high" else "MEDIUM"
    flashcards_to_create = spec.flashcards if include_flashcards else ()

    try:
        goal = Goal(
            user_id=user.id,
            title=spec.title,
            description=spec.summary,
            category=spec.category,
            priority=goal_priority,
            due_date=goal_due_date,
            weekly_available_minutes=weekly_available_minutes,
            completion_criteria=spec.completion_criteria,
            revision=1,
        )
        session.add(goal)
        session.flush()

        stage_count = 0
        task_count = 0
        for stage_spec, scheduled_tasks in scheduled_stages:
            stage = Stage(
                goal_id=goal.id,
                title=stage_spec.title,
                order_index=stage_spec.order_index,
            )
            session.add(stage)
            session.flush()
            stage_count += 1

            for task_spec, calibrated_minutes, task_due in scheduled_tasks:
                session.add(
                    Task(
                        goal_id=goal.id,
                        stage_id=stage.id,
                        parent_task_id=None,
                        title=task_spec.title,
                        status="TODO",
                        due_date=task_due,
                        priority=task_spec.priority,
                        planned_minutes=calibrated_minutes,
                        completion_criteria=task_spec.completion_criteria,
                        completed_at=None,
                    )
                )
                task_count += 1

        flashcard_count = 0
        for idx, card_spec in enumerate(flashcards_to_create):
            session.add(
                ReviewCard(
                    user_id=user.id,
                    goal_id=goal.id,
                    task_id=None,
                    front=card_spec.front,
                    back=card_spec.back,
                    easiness_factor=2.5,
                    interval_days=1,
                    repetitions=0,
                    due_date=effective_start + timedelta(days=idx),
                )
            )
            flashcard_count += 1

        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="GOAL",
                entity_public_id=goal.public_id,
                operation="CREATE",
                before_snapshot=None,
                after_snapshot={
                    "title": goal.title,
                    "category": goal.category,
                    "priority": goal.priority,
                    "dueDate": goal_due_date.isoformat(),
                    "weeklyAvailableMinutes": weekly_available_minutes,
                    "completionCriteria": goal.completion_criteria,
                    "blueprintSlug": spec.slug,
                    "appliedOptimismRatio": applied_optimism_ratio,
                    "stageCount": stage_count,
                    "taskCount": task_count,
                    "flashcardCount": flashcard_count,
                },
                reason=f"Installed from blueprint market: {spec.slug}",
                source_version_before=0,
                source_version_after=1,
                proposal_id=None,
                confirmation_id=None,
                actor="USER",
            )
        )

        session.commit()
    except Exception:
        session.rollback()
        raise

    return {
        "goalId": goal.public_id,
        "slug": spec.slug,
        "title": goal.title,
        "stageCount": stage_count,
        "taskCount": task_count,
        "flashcardCount": flashcard_count,
        "estimatedWeeks": estimated_weeks,
        "appliedOptimismRatio": applied_optimism_ratio,
        "startDate": effective_start,
        "dueDate": goal_due_date,
        "totalPlannedMinutes": total_calibrated_minutes,
    }
