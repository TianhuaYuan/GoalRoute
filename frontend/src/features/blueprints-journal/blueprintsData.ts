import type {
  BlueprintCategory,
  BlueprintCategoryMeta,
  BlueprintCategoryValue,
  BlueprintTemplate,
} from './types';

export const BLUEPRINT_CATEGORIES: readonly BlueprintCategoryMeta[] = [
  {
    key: 'all',
    label: '全部',
    description: '覆盖学术深造、技术求职、高含金量考证与精力节律的实战计划',
  },
  {
    key: 'academic',
    label: '毕业与学术',
    description: '毕业论文、考研冲刺与顶会论文复现的阶段化攻坚路线',
  },
  {
    key: 'career',
    label: '求职与技术',
    description: '大厂研发校招、全栈作品集与后端工程化交付路径',
  },
  {
    key: 'certification',
    label: '考证与语言',
    description: '雅思高分突破与软考高级架构师三科备考方案',
  },
  {
    key: 'vitality',
    label: '精力与生活',
    description: '深度工作节律校准与科学无伤耐力跑进阶计划',
  },
] as const;

export const BLUEPRINT_CATEGORY_LABELS: Record<BlueprintCategoryValue, string> = {
  academic: '毕业与学术',
  career: '求职与技术',
  certification: '考证与语言',
  vitality: '精力与生活',
};

export const BLUEPRINT_CATALOG: readonly BlueprintTemplate[] = [
  {
    slug: 'grad-thesis-90d',
    title: '毕业论文 90 天冲刺路线',
    subtitle: '从开题定界到查重答辩，按交付物稳步推进',
    summary:
      '把容易拖延的学位论文拆成文献矩阵、实证分析、正文成稿与答辩演练四段，每周都有可交给导师审阅的明确阶段稿。',
    category: 'academic',
    categoryLabel: '毕业与学术',
    audience: '本硕应届毕业生',
    outcome: '完成规范初稿、降重定稿与 12 页答辩讲稿',
    iconKey: 'graduation-cap',
    tone: 'amber',
    totalEstimatedMinutes: 3600,
    defaultWeeklyMinutes: 300,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 36,
    tags: ['毕业论文', '开题综述', '查重降重', '答辩'],
    flashcardSamples: [
      {
        id: 'gt-fc-1',
        tag: '综述结构',
        prompt: '文献综述怎样避免沦为「张三说了什么、李四说了什么」的流水账？',
        answer: '按「研究流派—核心分歧—尚未解决的空白点」三层组织，每段结尾自然引出本文的研究切入点。',
      },
      {
        id: 'gt-fc-2',
        tag: '答辩应对',
        prompt: '答辩老师追问「样本量偏小或研究存在局限」时，如何得体回应？',
        answer: '先坦诚承认边界条件，再说明在当前条件下已做的稳健性检验，最后给出未来可拓展的数据来源。',
      },
      {
        id: 'gt-fc-3',
        tag: '降重规范',
        prompt: '降低查重率时怎样避免把学术表达改得口语化？',
        answer: '优先重组主被动语态与因果句式，把长段引述转为概念提炼加规范标注，专有名词保持原译不乱换。',
      },
    ],
    stages: [
      {
        id: 'gt-s1',
        order: 1,
        title: '选题定界与文献综述',
        summary: '收敛研究问题边界，建立可追溯的文献归类矩阵。',
        tasks: [
          {
            id: 'gt-t1',
            title: '精读 20 篇高相关核心文献并整理观点矩阵',
            estimatedMinutes: 360,
            deliverable: '包含方法、数据与结论的 20 篇文献对比表',
          },
          {
            id: 'gt-t2',
            title: '收敛核心研究问题并完成三级章节提纲',
            estimatedMinutes: 240,
            deliverable: '经导师确认的论文三级目录与创新点清单',
          },
          {
            id: 'gt-t3',
            title: '完成文献综述章节初稿与文献库导入',
            estimatedMinutes: 300,
            deliverable: '3000 字文献综述初稿及规范引用库',
          },
        ],
      },
      {
        id: 'gt-s2',
        order: 2,
        title: '研究设计与数据验证',
        summary: '尽早跑通数据或实验主链路，避免临近截止才发现数据缺口。',
        tasks: [
          {
            id: 'gt-t4',
            title: '搭建实验方案、模型代码或问卷抽样设计',
            estimatedMinutes: 360,
            deliverable: '可复用实验脚手架或预调研问卷定稿',
          },
          {
            id: 'gt-t5',
            title: '清洗原始数据并产出核心对比图表',
            estimatedMinutes: 420,
            deliverable: '主实验结果数据表与高清三线图组',
          },
          {
            id: 'gt-t6',
            title: '补齐稳健性检验、误差分析与边界讨论',
            estimatedMinutes: 240,
            deliverable: '补充检验记录与异常现象解释说明',
          },
        ],
      },
      {
        id: 'gt-s3',
        order: 3,
        title: '正文成稿与学术打磨',
        summary: '集中完成核心章节写作，先完整成型再逐段润色。',
        tasks: [
          {
            id: 'gt-t7',
            title: '撰写研究方法、实验分析与结果讨论正文',
            estimatedMinutes: 480,
            deliverable: '核心主体章节万字级完整初稿',
          },
          {
            id: 'gt-t8',
            title: '补全引言、研究展望、致谢与中英文摘要',
            estimatedMinutes: 300,
            deliverable: '首尾连贯的全本初稿与对照英文摘要',
          },
          {
            id: 'gt-t9',
            title: '通读校对术语口径、图表编号与参考文献格式',
            estimatedMinutes: 240,
            deliverable: '交叉引用无错漏的送审版文档',
          },
        ],
      },
      {
        id: 'gt-s4',
        order: 4,
        title: '降重排版与答辩演练',
        summary: '预留充裕缓冲完成查重、学校模板核验与限时试讲。',
        tasks: [
          {
            id: 'gt-t10',
            title: '完成初次查重并逐段重构高重复表述',
            estimatedMinutes: 240,
            deliverable: '符合学院重复率要求的复查报告与终稿',
          },
          {
            id: 'gt-t11',
            title: '按学位论文格式规范精校页眉、目录与公式编号',
            estimatedMinutes: 180,
            deliverable: '可直接盲审与归档的排版定稿',
          },
          {
            id: 'gt-t12',
            title: '制作 12 页答辩幻灯片并完成 2 次限时预演',
            estimatedMinutes: 240,
            deliverable: '答辩演示文稿与 10 道高频追问应答提纲',
          },
        ],
      },
    ],
  },
  {
    slug: 'kaoyan-math-120d',
    title: '考研数学与专业课百日精进计划',
    subtitle: '高频考点模块化攻坚，真题错题双循环提分',
    summary:
      '针对数学计算量大、专业课知识点散的痛点，通过模块固化、15 年真题限时演练与高频错题二刷，把得分稳在目标线以上。',
    category: 'academic',
    categoryLabel: '毕业与学术',
    audience: '考研强化与冲刺期备考者',
    outcome: '吃透近 15 年真题高频题型并沉淀个人错题回炉库',
    iconKey: 'sigma',
    tone: 'ai',
    totalEstimatedMinutes: 5640,
    defaultWeeklyMinutes: 360,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 68,
    tags: ['考研数学', '专业课', '历年真题', '错题复盘'],
    flashcardSamples: [
      {
        id: 'ky-fc-1',
        tag: '高数核心',
        prompt: '使用泰勒展开求未定式极限时，如何准确判断需要展开到第几阶？',
        answer: '遵循「上下同阶、相减不消」原则：先看分母或分子最低非零次幂，加减项展开到首次出现非零系数为止。',
      },
      {
        id: 'ky-fc-2',
        tag: '线性代数',
        prompt: '实对称矩阵正交对角化的标准三步流程是什么？',
        answer: '求特征值与对应特征向量 -> 不同特征值天然正交，重根内部施密特正交化 -> 全部单位化拼成正交矩阵。',
      },
      {
        id: 'ky-fc-3',
        tag: '概率统计',
        prompt: '泊松分布与指数分布分别刻画随机过程中的哪一类量？',
        answer: '泊松分布刻画单位时间内事件发生的次数（离散）；指数分布刻画相邻两次事件间隔的时间（连续且无记忆）。',
      },
    ],
    stages: [
      {
        id: 'ky-s1',
        order: 1,
        title: '核心概念与计算底盘加固',
        summary: '扫除基础公式盲区，提升一次算对率与专业课知识骨架清晰度。',
        tasks: [
          {
            id: 'ky-t1',
            title: '高数极限、微分与中值定理高频题组精练',
            estimatedMinutes: 540,
            deliverable: '高数上册核心题型解题清单与错因标注',
          },
          {
            id: 'ky-t2',
            title: '线代矩阵秩、线性方程组与二次型专题串讲',
            estimatedMinutes: 420,
            deliverable: '线代六章关联思维导图与典型证明笔记',
          },
          {
            id: 'ky-t3',
            title: '专业课考纲主干章节框架与高频名词梳理',
            estimatedMinutes: 480,
            deliverable: '专业课全书章节速览卡片与重难点分级表',
          },
        ],
      },
      {
        id: 'ky-s2',
        order: 2,
        title: '题型归类与解题模板固化',
        summary: '把跨章节综合题拆成固定识别信号与起手动作。',
        tasks: [
          {
            id: 'ky-t4',
            title: '多元积分、级数与微分方程综合题专项突破',
            estimatedMinutes: 480,
            deliverable: '40 道压轴综合题拆解记录',
          },
          {
            id: 'ky-t5',
            title: '概率统计常见分布、数字特征与参数估计精刷',
            estimatedMinutes: 360,
            deliverable: '概率大题标准得分步骤清单',
          },
          {
            id: 'ky-t6',
            title: '专业课高频计算大题与论述题专题演练',
            estimatedMinutes: 540,
            deliverable: '专业课 30 道核心大题标准作答范例',
          },
        ],
      },
      {
        id: 'ky-s3',
        order: 3,
        title: '近 15 年真题套卷限时演练',
        summary: '严格模拟上午三小时考场节奏，暴露时间分配与审题失误。',
        tasks: [
          {
            id: 'ky-t7',
            title: '完成近 10 年数学真题上午限时模考与逐题复核',
            estimatedMinutes: 720,
            deliverable: '10 套真题得分曲线与分题型耗时记录',
          },
          {
            id: 'ky-t8',
            title: '按知识盲区与计算失误两类重建个人错题本',
            estimatedMinutes: 420,
            deliverable: '按考频排序的个人高危错题回炉库',
          },
          {
            id: 'ky-t9',
            title: '专业课历年真题命题规律复盘与空白补强',
            estimatedMinutes: 420,
            deliverable: '目标院校高频命题点分布清单',
          },
        ],
      },
      {
        id: 'ky-s4',
        order: 4,
        title: '全真模拟与考前保温定型',
        summary: '保持手感与做题节奏，只抓最稳提分的反复易错点。',
        tasks: [
          {
            id: 'ky-t10',
            title: '4 套高质量模拟卷全真定时演练',
            estimatedMinutes: 540,
            deliverable: '4 份考场复盘单与卡壳跳题策略定稿',
          },
          {
            id: 'ky-t11',
            title: '二刷错题库中反复卡壳的高价值母题',
            estimatedMinutes: 480,
            deliverable: '高危错题清零打卡清单',
          },
          {
            id: 'ky-t12',
            title: '整理考前 3 页速览公式单与答题时间分配表',
            estimatedMinutes: 240,
            deliverable: '考前轻量化速记手册与作息校准表',
          },
        ],
      },
    ],
  },
  {
    slug: 'cs-paper-reading-6w',
    title: '顶会论文精读与复现 6 周营',
    subtitle: '三遍阅读法吃透前沿方法，亲手跑通核心基线',
    summary:
      '拒绝只收藏不消化：6 周内用结构化笔记精读代表性论文，读懂官方源码关键实现，并在真实环境里跑通基线与消融对比。',
    category: 'academic',
    categoryLabel: '毕业与学术',
    audience: '计算机与人工智能方向本科高年级及研究生',
    outcome: '产出 6 篇深度精读笔记与 1 份可复现实验仓库',
    iconKey: 'book-open',
    tone: 'cyan',
    totalEstimatedMinutes: 2160,
    defaultWeeklyMinutes: 360,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 32,
    tags: ['顶会论文', '代码复现', '消融实验', '科研入门'],
    flashcardSamples: [
      {
        id: 'cp-fc-1',
        tag: '阅读方法',
        prompt: '论文三遍阅读法中，第一遍（10 分钟）必须回答哪三个核心问题？',
        answer: '它解决什么具体问题、核心思路和以往工作有何不同、实验结果是否足够支撑作者宣称的收益。',
      },
      {
        id: 'cp-fc-2',
        tag: '实验复现',
        prompt: '复现指标略低于原论文报告值时，建议按什么顺序排查？',
        answer: '先核对数据预处理与随机种子，再检查学习率调度、批大小和权重衰减，最后核实评测脚本口径是否一致。',
      },
      {
        id: 'cp-fc-3',
        tag: '消融设计',
        prompt: '设计消融实验证明模块有效时，最容易犯的控制变量错误是什么？',
        answer: '移除某模块的同时意外改变了总参数量或训练轮次，导致无法区分增益来自结构设计还是额外计算预算。',
      },
    ],
    stages: [
      {
        id: 'cp-s1',
        order: 1,
        title: '领域脉络梳理与论文筛选',
        summary: '先建立全景坐标再深挖单篇，避免陷进细节迷宫。',
        tasks: [
          {
            id: 'cp-t1',
            title: '整理细分方向近 3 年顶会代表作清单并分层',
            estimatedMinutes: 180,
            deliverable: '12 篇候选论文的来源、开源状态与优先级列表',
          },
          {
            id: 'cp-t2',
            title: '用三遍法快读 6 篇奠基与最新关键论文',
            estimatedMinutes: 300,
            deliverable: '6 份结构化一页速读卡',
          },
          {
            id: 'cp-t3',
            title: '绘制方法演进对比表并锁定 2 篇复现主目标',
            estimatedMinutes: 180,
            deliverable: '主流方法优缺点与核心假设对比矩阵',
          },
        ],
      },
      {
        id: 'cp-s2',
        order: 2,
        title: '公式推演与源码精读',
        summary: '打通论文符号与工程实现之间的对应关系。',
        tasks: [
          {
            id: 'cp-t4',
            title: '精读目标论文并手推核心模块公式与梯度流向',
            estimatedMinutes: 300,
            deliverable: '带张量维度标注的公式推演笔记',
          },
          {
            id: 'cp-t5',
            title: '逐层拆解官方源码的数据加载、前向传播与评测脚本',
            estimatedMinutes: 270,
            deliverable: '源码调用链路图与关键超参清单',
          },
          {
            id: 'cp-t6',
            title: '搭建可复现依赖环境并跑通单批数据冒烟测试',
            estimatedMinutes: 180,
            deliverable: '锁定版本号的环境配置与冒烟运行日志',
          },
        ],
      },
      {
        id: 'cp-s3',
        order: 3,
        title: '基线复现与消融改进实验',
        summary: '用亲手跑出的指标验证理解深度，形成可展示的科研产出。',
        tasks: [
          {
            id: 'cp-t7',
            title: '复现主实验基线并核对原论文核心评测指标',
            estimatedMinutes: 300,
            deliverable: '基线复现结果对比表与训练曲线记录',
          },
          {
            id: 'cp-t8',
            title: '设计并运行 2 组消融或轻量改进对比实验',
            estimatedMinutes: 270,
            deliverable: '控制变量消融数据与差异原因分析',
          },
          {
            id: 'cp-t9',
            title: '沉淀复现仓库文档与一篇完整技术复盘文章',
            estimatedMinutes: 180,
            deliverable: '含一键复现说明的代码仓库与精读长文',
          },
        ],
      },
    ],
  },
  {
    slug: 'autumn-recruitment-8w',
    title: '秋招大厂研发 8 周突击路线',
    subtitle: '算法高频题、系统设计与项目深挖同步拉齐',
    summary:
      '贴合一线大厂三轮技术面考核结构，把简历打磨、120 道高频手撕算法、计算机底层原理与全真模拟面串成 8 周闭环。',
    category: 'career',
    categoryLabel: '求职与技术',
    audience: '瞄准一线互联网与科技大厂校招研发岗的同学',
    outcome: '掌握高频手撕题型、2 份硬核项目讲稿与 4 场全真模面复盘',
    iconKey: 'briefcase',
    tone: 'amber',
    totalEstimatedMinutes: 3840,
    defaultWeeklyMinutes: 480,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 54,
    tags: ['秋招研发', '算法手撕', '系统设计', '简历深挖'],
    flashcardSamples: [
      {
        id: 'ar-fc-1',
        tag: '数据库内核',
        prompt: '什么情况下联合索引 (a, b, c) 会发生索引失效或回表代价飙升？',
        answer: '跳过最左前缀列、在索引列上做函数或隐式类型转换、范围查询右侧列无法继续走索引，以及未命中覆盖索引触发大量随机回表。',
      },
      {
        id: 'ar-fc-2',
        tag: '计算机网络',
        prompt: '高并发短连接服务出现大量 TIME_WAIT 状态时，根因和常见治理思路是什么？',
        answer: '主动关闭方需等待 2MSL 确保对端收到最终 ACK；优先改用长连接池复用，其次合理扩充本地端口范围并谨慎开启连接复用。',
      },
      {
        id: 'ar-fc-3',
        tag: '项目讲述',
        prompt: '3 分钟讲清一个复杂后端项目，怎样避免只背技术名词？',
        answer: '按「业务瓶颈量化 -> 备选方案权衡 -> 你主导落地的关键设计 -> 上线前后延迟与成本对比」四步讲透取舍。',
      },
    ],
    stages: [
      {
        id: 'ar-s1',
        order: 1,
        title: '简历重构与项目深挖准备',
        summary: '先把面试官一定会追问的 40% 篇幅打磨到经得起连续五问。',
        tasks: [
          {
            id: 'ar-t1',
            title: '按量化结果法重写简历，删去泛化描述并精炼至一页',
            estimatedMinutes: 240,
            deliverable: '投递版一页 PDF 简历与岗位关键词对齐表',
          },
          {
            id: 'ar-t2',
            title: '绘制 2 个主力项目的架构演进图与核心取舍文档',
            estimatedMinutes: 300,
            deliverable: '2 份项目架构讲稿与性能瓶颈复盘卡',
          },
          {
            id: 'ar-t3',
            title: '梳理 15 个简历高频深挖追问并准备逐字应答提纲',
            estimatedMinutes: 240,
            deliverable: '个人项目高压追问答辩清单',
          },
        ],
      },
      {
        id: 'ar-s2',
        order: 2,
        title: '算法高频题型结构化通关',
        summary: '按题型模板成组训练，形成 20 分钟稳定写出无错代码的肌肉记忆。',
        tasks: [
          {
            id: 'ar-t4',
            title: '精刷链表、双指针、二叉树与回溯高频 40 题',
            estimatedMinutes: 480,
            deliverable: '40 题复杂度对比表与边界用例清单',
          },
          {
            id: 'ar-t5',
            title: '攻克动态规划、单调栈、滑动窗口与图论核心 40 题',
            estimatedMinutes: 510,
            deliverable: '状态转移模板卡与高频变体题集',
          },
          {
            id: 'ar-t6',
            title: '限时 30 分钟白板手撕代码与口述思路专项训练',
            estimatedMinutes: 270,
            deliverable: '10 次计时手撕记录与自测用例习惯清单',
          },
        ],
      },
      {
        id: 'ar-s3',
        order: 3,
        title: '计算机基础与系统设计进阶',
        summary: '把零散八股文串成真实生产故障排查与架构权衡能力。',
        tasks: [
          {
            id: 'ar-t7',
            title: '串讲操作系统并发、网络协议与数据库事务索引底层',
            estimatedMinutes: 420,
            deliverable: '三大基础核心原理自检问答库',
          },
          {
            id: 'ar-t8',
            title: '演练缓存一致性、消息队列削峰与限流降级典型场景',
            estimatedMinutes: 360,
            deliverable: '高并发稳定性设计方案卡片组',
          },
          {
            id: 'ar-t9',
            title: '完成 3 道大厂高频系统设计白板拆解（秒杀/短链/信息流）',
            estimatedMinutes: 300,
            deliverable: '3 份含容量估算与分库分表设计的方案图',
          },
        ],
      },
      {
        id: 'ar-s4',
        order: 4,
        title: '全真模拟面试与投递复盘',
        summary: '用实战反馈修正表达节奏，建立从一面到谈薪的稳定掌控感。',
        tasks: [
          {
            id: 'ar-t10',
            title: '完成 4 场双人全真技术模拟面试并逐条录音复盘',
            estimatedMinutes: 360,
            deliverable: '4 份模拟面打分表与表达改进清单',
          },
          {
            id: 'ar-t11',
            title: '复盘真实面试真题并针对性补齐薄弱知识点',
            estimatedMinutes: 240,
            deliverable: '个人真实面经错题与补丁笔记',
          },
          {
            id: 'ar-t12',
            title: '制定梯度投递排期表与 HR 面常见问题清单',
            estimatedMinutes: 120,
            deliverable: '目标公司投递进度看板与反问清单',
          },
        ],
      },
    ],
  },
  {
    slug: 'fullstack-ai-agent-6w',
    title: '全栈 AI Agent 作品集 6 周交付',
    subtitle: '从工具编排、流式交互到评测上线，做出能演示的代表作',
    summary:
      '告别玩具级套壳对话页：6 周亲手交付一个包含工具调用编排、透明执行轨迹、评测集与公网演示地址的完整 AI 应用。',
    category: 'career',
    categoryLabel: '求职与技术',
    audience: '希望补强 AI 应用工程代表作的全栈或后端开发者',
    outcome: '上线可在线体验的全栈 Agent 产品、评测报告与架构文档',
    iconKey: 'bot',
    tone: 'ai',
    totalEstimatedMinutes: 2700,
    defaultWeeklyMinutes: 450,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 28,
    tags: ['AI Agent', '全栈作品集', '流式交互', '评测闭环'],
    flashcardSamples: [
      {
        id: 'fa-fc-1',
        tag: '编排选型',
        prompt: '什么时候该用固定工作流编排，什么时候适合开放式自主循环？',
        answer: '步骤确定、合规和耗时要求严的链路用显式状态机工作流；探索性强、路径依赖中间结果的任务再交给受步数上限约束的自主循环。',
      },
      {
        id: 'fa-fc-2',
        tag: '前端体验',
        prompt: '流式响应过程中怎样让用户清晰感知 Agent 正在调用哪些工具？',
        answer: '把思考摘要、工具入参、耗时与阶段状态拆成独立事件流渲染，避免长时间空白等待，并在高风险写操作前插入人工确认闸门。',
      },
      {
        id: 'fa-fc-3',
        tag: '质量评测',
        prompt: '上线前至少应该用哪三个维度衡量一个 Agent 的真实可用度？',
        answer: '任务端到端完成率、工具参数调用准确率，以及单次请求的平均耗时与令牌成本。',
      },
    ],
    stages: [
      {
        id: 'fa-s1',
        order: 1,
        title: '场景收敛与编排底座实现',
        summary: '聚焦一个高频刚需任务，把模型调用、工具协议与状态回退做扎实。',
        tasks: [
          {
            id: 'fa-t1',
            title: '选定细分垂类场景并设计清晰的步骤状态机',
            estimatedMinutes: 240,
            deliverable: '场景边界说明、工具契约定义与状态流转图',
          },
          {
            id: 'fa-t2',
            title: '实现结构化输出解析、工具路由与参数校验层',
            estimatedMinutes: 360,
            deliverable: '带超时与降级策略的服务端编排引擎',
          },
          {
            id: 'fa-t3',
            title: '补齐多轮会话记忆裁剪与幂等重试保护',
            estimatedMinutes: 300,
            deliverable: '上下文窗口压缩模块与失败恢复单测',
          },
        ],
      },
      {
        id: 'fa-s2',
        order: 2,
        title: '流式工作台与透明轨迹体验',
        summary: '打造高质感前后端联动界面，让每一步推理与产出都可见可控。',
        tasks: [
          {
            id: 'fa-t4',
            title: '实现 SSE 流式响应与工具执行过程实时时间线',
            estimatedMinutes: 360,
            deliverable: '支持中止与断线恢复的流式交互工作台',
          },
          {
            id: 'fa-t5',
            title: '加入高风险写操作二次确认与历史会话持久化',
            estimatedMinutes: 300,
            deliverable: '审批确认交互组件与会话检索列表',
          },
          {
            id: 'fa-t6',
            title: '打磨首屏典型示例引导与双主题视觉一致性',
            estimatedMinutes: 240,
            deliverable: '3 组一键体验示例与响应式界面定稿',
          },
        ],
      },
      {
        id: 'fa-s3',
        order: 3,
        title: '评测基准、可观测与公网交付',
        summary: '用量化评测数据和可访问线上地址证明真实工程水平。',
        tasks: [
          {
            id: 'fa-t7',
            title: '构建 30 条真实任务评测集并跑通自动化回归打分',
            estimatedMinutes: 300,
            deliverable: '评测脚本与准确率、耗时基线对比报告',
          },
          {
            id: 'fa-t8',
            title: '接入令牌成本统计、调用耗时追踪与速率限流',
            estimatedMinutes: 240,
            deliverable: '基础监控指标面板与防刷限流中间件',
          },
          {
            id: 'fa-t9',
            title: '完成公网部署、2 分钟演示视频与技术架构说明',
            estimatedMinutes: 360,
            deliverable: '在线演示地址、清晰说明文档与面试展示素材',
          },
        ],
      },
    ],
  },
  {
    slug: 'python-async-backend-6w',
    title: 'Python 异步后端工程化实战',
    subtitle: '打通异步并发、数据访问层与可观测生产部署',
    summary:
      '系统补齐 Python 服务从「能跑通接口」到「扛得住线上并发」的工程鸿沟，覆盖事件循环、异步 ORM、缓存队列与压测排障。',
    category: 'career',
    categoryLabel: '求职与技术',
    audience: '具备 Python 基础、想夯实后端工程化能力的开发者',
    outcome: '交付生产级异步服务模板、并发压测报告与自动化测试套件',
    iconKey: 'server',
    tone: 'emerald',
    totalEstimatedMinutes: 2700,
    defaultWeeklyMinutes: 450,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 34,
    tags: ['Python 后端', '异步并发', '工程化', '压测调优'],
    flashcardSamples: [
      {
        id: 'py-fc-1',
        tag: '并发陷阱',
        prompt: '为什么在异步协程里调用同步网络请求或重型计算会拖垮整个服务？',
        answer: '同步阻塞操作会卡住单线程事件循环，导致同进程内所有其他协程无法切换执行；应换用异步客户端或卸载到独立线程池与任务队列。',
      },
      {
        id: 'py-fc-2',
        tag: '连接池管理',
        prompt: '异步数据库连接池配置过大反而导致吞吐下降的原因是什么？',
        answer: '过多并发连接会加剧数据库上下文切换与锁竞争，连接数应结合数据库核心数和实际活跃查询耗时做压测收敛。',
      },
      {
        id: 'py-fc-3',
        tag: '异步队列',
        prompt: '后台任务发生超时重试时，怎样防止重复扣减或重复发送？',
        answer: '为每笔业务分配唯一幂等键，在数据库唯一约束或原子状态流转校验下执行，保证重复投递只产生一次副作用。',
      },
    ],
    stages: [
      {
        id: 'py-s1',
        order: 1,
        title: '事件循环与分层接口架构',
        summary: '建立清晰的分层边界、请求校验与统一错误契约。',
        tasks: [
          {
            id: 'py-t1',
            title: '掌握协程调度、并发信号量限流与任务取消传播',
            estimatedMinutes: 270,
            deliverable: '并发控制与超时取消实验代码集',
          },
          {
            id: 'py-t2',
            title: '搭建路由、领域服务与仓储分层的异步接口骨架',
            estimatedMinutes: 330,
            deliverable: '清晰分层的异步 Web 项目模板与契约模型',
          },
          {
            id: 'py-t3',
            title: '实现统一异常映射、请求追踪编号与结构化日志',
            estimatedMinutes: 240,
            deliverable: '全链路追踪日志中间件与错误码规范',
          },
        ],
      },
      {
        id: 'py-s2',
        order: 2,
        title: '异步数据层、缓存与任务队列',
        summary: '处理好高并发读写下的数据一致性与异步削峰。',
        tasks: [
          {
            id: 'py-t4',
            title: '配置异步数据库会话池、迁移脚本与事务边界控制',
            estimatedMinutes: 360,
            deliverable: '版本化数据库迁移与异步仓储层实现',
          },
          {
            id: 'py-t5',
            title: '落地多级缓存策略、击穿防线与短效分布式锁',
            estimatedMinutes: 300,
            deliverable: '热点数据缓存封装与一致性验证用例',
          },
          {
            id: 'py-t6',
            title: '接入后台异步任务队列、指数退避重试与死信告警',
            estimatedMinutes: 300,
            deliverable: '幂等异步消费者与失败任务巡检脚本',
          },
        ],
      },
      {
        id: 'py-s3',
        order: 3,
        title: '自动化测试、压测与容器交付',
        summary: '用测试覆盖率和真实压测曲线守住上线底线。',
        tasks: [
          {
            id: 'py-t7',
            title: '编写核心业务集成测试与数据库事务隔离夹具',
            estimatedMinutes: 300,
            deliverable: '可一键运行的异步自动化测试套件',
          },
          {
            id: 'py-t8',
            title: '执行阶梯并发压测并定位慢查询与事件循环阻塞点',
            estimatedMinutes: 300,
            deliverable: '优化前后 P95 延迟与吞吐对比压测报告',
          },
          {
            id: 'py-t9',
            title: '完成多阶段镜像构建、健康检查探针与优雅停机',
            estimatedMinutes: 300,
            deliverable: '精简生产镜像与完整部署运行清单',
          },
        ],
      },
    ],
  },
  {
    slug: 'ielts-7-8w',
    title: '雅思 7.0 听说读写 8 周通关',
    subtitle: '按输入输出双线拆解，专治写作口语 5.5 瓶颈',
    summary:
      '避免只刷阅读听力不练输出的失衡备考：8 周用剑雅精析稳住输入高分，同步通过素材卡片与逐句升格拉高口语和写作均分。',
    category: 'certification',
    categoryLabel: '考证与语言',
    audience: '备考留学申请或求职语言成绩、目标总分 7.0 的学习者',
    outcome: '完成 16 套剑雅精听精读、30 组口语素材与 12 篇精批作文',
    iconKey: 'languages',
    tone: 'cyan',
    totalEstimatedMinutes: 3840,
    defaultWeeklyMinutes: 480,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 60,
    tags: ['雅思 7.0', '剑雅精刷', '写作升格', '口语素材'],
    flashcardSamples: [
      {
        id: 'ie-fc-1',
        tag: '阅读判断',
        prompt: '阅读判断题里，False 与 Not Given 最稳妥的判定界线是什么？',
        answer: '原文信息与题干存在明确逻辑矛盾（反义、范围冲突或唯一性冲突）判 False；原文压根未比较或未提及题干核心关系判 Not Given。',
      },
      {
        id: 'ie-fc-2',
        tag: '写作论证',
        prompt: '大作文主体段怎样避免空泛口号，快速拉开到 6.5–7.0 分段？',
        answer: '每段坚守「清晰分论点 -> 具体因果机制 -> 贴近现实的细化例证」三步，宁可把一个理由讲透也不要堆砌三个浅尝辄止的点。',
      },
      {
        id: 'ie-fc-3',
        tag: '口语延展',
        prompt: '口语第三部分被问到宏观社会话题时，怎样避免一句话冷场？',
        answer: '采用「直接表态 + 分人群或分阶段对比 + 简短现实例子」结构，自然撑起 40 秒左右连贯回答。',
      },
    ],
    stages: [
      {
        id: 'ie-s1',
        order: 1,
        title: '摸底诊断与核心语料建库',
        summary: '先测清四科真实起跑线，建立属于自己的高频替换与口语素材库。',
        tasks: [
          {
            id: 'ie-t1',
            title: '完成 1 套全真摸底测试并记录四科失分分布',
            estimatedMinutes: 180,
            deliverable: '四科基线分与未来 8 周主攻优先级清单',
          },
          {
            id: 'ie-t2',
            title: '整理阅读听力高频同义替换与 8 大常考场景词群',
            estimatedMinutes: 300,
            deliverable: '按主题分类的高频同义替换手册',
          },
          {
            id: 'ie-t3',
            title: '梳理口语前两部分 30 组可复用的个人真实故事素材',
            estimatedMinutes: 240,
            deliverable: '30 张串题口语素材卡片',
          },
        ],
      },
      {
        id: 'ie-s2',
        order: 2,
        title: '听力阅读精刷与定位提速',
        summary: '用精听复述与长难句拆解把听力阅读稳定拉向 7.5+。',
        tasks: [
          {
            id: 'ie-t4',
            title: '剑雅听力第三、四部分精听跟读与错题干扰项归类',
            estimatedMinutes: 420,
            deliverable: '16 套精听错因表与易漏信号词清单',
          },
          {
            id: 'ie-t5',
            title: '阅读判断题、配对题与摘要填空限时提速专项',
            estimatedMinutes: 420,
            deliverable: '单篇 18 分钟达标打卡记录',
          },
          {
            id: 'ie-t6',
            title: '总结高频长难句结构切分与主干抓取方法',
            estimatedMinutes: 240,
            deliverable: '50 句真题长难句精析笔记',
          },
        ],
      },
      {
        id: 'ie-s3',
        order: 3,
        title: '写作论证逻辑与口语流利度突破',
        summary: '集中攻克中国考生最容易卡分的两项输出科目。',
        tasks: [
          {
            id: 'ie-t7',
            title: '精练小作文动态图、静态图与流程图核心句式',
            estimatedMinutes: 300,
            deliverable: '4 篇不同题型小作文范本与数据对比词汇表',
          },
          {
            id: 'ie-t8',
            title: '完成 8 篇大作文双边论证写作并做逐句升格改写',
            estimatedMinutes: 480,
            deliverable: '8 篇改写前后对照稿与个人高频语法避坑清单',
          },
          {
            id: 'ie-t9',
            title: '坚持口语录音自查与第三部分观点延展对话训练',
            estimatedMinutes: 360,
            deliverable: '15 组口语录音复盘记录与流利度修正清单',
          },
        ],
      },
      {
        id: 'ie-s4',
        order: 4,
        title: '全真定时模考与考前状态调优',
        summary: '完全按机考或纸笔节奏演练，确保考场发挥不打折。',
        tasks: [
          {
            id: 'ie-t10',
            title: '完成 4 场严格按考试时段的四科全真模考',
            estimatedMinutes: 480,
            deliverable: '4 份模考成绩单与写作时间分配微调记录',
          },
          {
            id: 'ie-t11',
            title: '集中复盘大作文逻辑薄弱话题与口语易卡顿问题',
            estimatedMinutes: 240,
            deliverable: '高频易错话题速查卡',
          },
          {
            id: 'ie-t12',
            title: '整理考前 24 小时核心语料复温与考场物品核对单',
            estimatedMinutes: 180,
            deliverable: '考前轻量化速览包与入场清单',
          },
        ],
      },
    ],
  },
  {
    slug: 'cpa-soft-exam-10w',
    title: '软考高级系统架构师 10 周备考',
    subtitle: '综合知识、案例分析与架构论文三科同步过线',
    summary:
      '针对软考高级「单科不过全盘重来」的特点，10 周同步推进客观题高频考点、案例踩分点训练与 4 篇实打实的架构论文定稿。',
    category: 'certification',
    categoryLabel: '考证与语言',
    audience: '备考软考高级、兼顾职称评定与架构沉淀的在职工程师',
    outcome: '吃透近 8 年真题、沉淀 25 道案例模板与 4 篇核心架构论文骨架',
    iconKey: 'award',
    tone: 'rose',
    totalEstimatedMinutes: 4500,
    defaultWeeklyMinutes: 450,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 52,
    tags: ['软考高级', '系统架构师', '案例分析', '架构论文'],
    flashcardSamples: [
      {
        id: 'se-fc-1',
        tag: '架构评估',
        prompt: 'ATAM 架构权衡分析法中，「敏感点」与「权衡点」有什么本质区别？',
        answer: '敏感点是显著影响某单一质量属性的关键架构决策；权衡点则是同时影响多个质量属性、提升一方会削弱另一方的关键决策。',
      },
      {
        id: 'se-fc-2',
        tag: '论文结构',
        prompt: '软考架构论文 300 字摘要里必须交代清楚哪五个要素？',
        answer: '项目立项背景与周期、系统核心业务目标、本人担任的架构角色、围绕题目落地的核心技术方案，以及上线后的量化成效。',
      },
      {
        id: 'se-fc-3',
        tag: '质量属性',
        prompt: '提升系统可用性最常考的三类架构战术分别是什么？',
        answer: '错误检测（心跳、监控探针）、错误恢复（主备切换、冗余重试与回滚）以及错误预防（熔断限流与异常隔离）。',
      },
    ],
    stages: [
      {
        id: 'se-s1',
        order: 1,
        title: '知识图谱与高频考点通关',
        summary: '抓大放小覆盖综合知识核心分值板块，不陷入冷门细节泥潭。',
        tasks: [
          {
            id: 'se-t1',
            title: '梳理计算机系统基础、操作系统、网络与数据库高频考点',
            estimatedMinutes: 420,
            deliverable: '基础板块思维导图与 120 道历年真题精练',
          },
          {
            id: 'se-t2',
            title: '精学软件架构风格、质量属性效用树与设计模式应用',
            estimatedMinutes: 480,
            deliverable: '架构风格选型对比表与质量战术速记卡',
          },
          {
            id: 'se-t3',
            title: '攻克信息安全、系统可靠性计算与知识产权必拿分专题',
            estimatedMinutes: 300,
            deliverable: '计算公式与法规必背要点清单',
          },
        ],
      },
      {
        id: 'se-s2',
        order: 2,
        title: '案例分析拆解与踩分点训练',
        summary: '读懂命题人问法，学会用条理清晰的专业术语精准踩点。',
        tasks: [
          {
            id: 'se-t4',
            title: '精刷近 8 年架构评估、数据库优化与微服务改造案例题',
            estimatedMinutes: 540,
            deliverable: '25 道真题案例标准答案要点拆解笔记',
          },
          {
            id: 'se-t5',
            title: '汇总分布式缓存、事务一致性与高可用容灾高频答题模板',
            estimatedMinutes: 360,
            deliverable: '6 类架构场景通用分析框架',
          },
          {
            id: 'se-t6',
            title: '限时 90 分钟完成 3 套案例机考排版作答演练',
            estimatedMinutes: 300,
            deliverable: '3 份自评踩分核对单与速度优化记录',
          },
        ],
      },
      {
        id: 'se-s3',
        order: 3,
        title: '高分架构论文打磨与限时成稿',
        summary: '围绕一个真实项目打磨多主题通用骨架，确保考场稳写 2500 字。',
        tasks: [
          {
            id: 'se-t7',
            title: '提炼 1 个真实主导项目的业务规模、痛点数据与演进主线',
            estimatedMinutes: 300,
            deliverable: '项目通用背景与量化成效素材库',
          },
          {
            id: 'se-t8',
            title: '打磨微服务、高可用、数据持久化与架构评估 4 篇主力论文',
            estimatedMinutes: 600,
            deliverable: '4 篇结构完整、细节自洽的 2600 字范文定稿',
          },
          {
            id: 'se-t9',
            title: '进行 2 次 120 分钟限时审题、画图与打字成文演练',
            estimatedMinutes: 300,
            deliverable: '机考打字节奏把控与架构图绘制规范',
          },
        ],
      },
      {
        id: 'se-s4',
        order: 4,
        title: '三科联考冲刺与盲区扫尾',
        summary: '按真实考试连考强度收口，守住三科同时 45+ 的安全边际。',
        tasks: [
          {
            id: 'se-t10',
            title: '完成 3 套全真机考三科连续模拟与错题回归',
            estimatedMinutes: 540,
            deliverable: '3 套全真联考复盘表',
          },
          {
            id: 'se-t11',
            title: '扫尾综合题高频易混概念与计算类易错点',
            estimatedMinutes: 240,
            deliverable: '考前最后 2 页必看避坑卡',
          },
          {
            id: 'se-t12',
            title: '终稿核对论文通用段落、项目周期与数据前后一致性',
            estimatedMinutes: 120,
            deliverable: '零矛盾考场论文核心参数速记卡',
          },
        ],
      },
    ],
  },
  {
    slug: 'deep-work-energy-4w',
    title: '深度工作与精力节律 28 天重塑',
    subtitle: '校准黄金专注时段与作息节律，告别低效忙碌',
    summary:
      '不靠透支意志力硬撑：用 28 天摸清自己的昼夜精力曲线，清理隐形分心源，把每天最清醒的 90 分钟稳稳留给高价值创造。',
    category: 'vitality',
    categoryLabel: '精力与生活',
    audience: '容易分心、下班筋疲力尽、想找回稳定产出的知识工作者与学生',
    outcome: '养成固定黄金深度专注窗、低摩擦启动仪式与个人精力手册',
    iconKey: 'brain',
    tone: 'emerald',
    totalEstimatedMinutes: 1200,
    defaultWeeklyMinutes: 300,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 20,
    tags: ['深度工作', '精力节律', '抗分心', '习惯重塑'],
    flashcardSamples: [
      {
        id: 'dw-fc-1',
        tag: '专注原理',
        prompt: '为什么「顺手回一条消息」只要 30 秒，却会显著破坏深度思考？',
        answer: '大脑存在注意力残留效应，每次中断后仍需 10 到 20 分钟才能把复杂工作记忆重新装载回同一深度。',
      },
      {
        id: 'dw-fc-2',
        tag: '精力匹配',
        prompt: '下午精力自然回落时，最适合安排哪三类低认知阻力任务？',
        answer: '集中回复消息与邮件、整理文档与素材归档、处理流程性报销或日程确认，把脑力高峰留给结构设计与写作。',
      },
      {
        id: 'dw-fc-3',
        tag: '睡眠恢复',
        prompt: '睡前写下明日三件待办清单，为什么有助于更快入睡？',
        answer: '把未完成事项外化到纸面可缓解大脑后台循环提醒（蔡格尼克效应），向神经系统发出「今天可以安心关机」的信号。',
      },
    ],
    stages: [
      {
        id: 'dw-s1',
        order: 1,
        title: '精力基线审计与干扰源清理',
        summary: '先看清精力都流去了哪里，再把高频打断源从物理层面移除。',
        tasks: [
          {
            id: 'dw-t1',
            title: '连续 5 天记录早中晚精力峰值与主要分心诱因',
            estimatedMinutes: 120,
            deliverable: '个人 5 日精力节律观察表',
          },
          {
            id: 'dw-t2',
            title: '收敛手机与电脑通知白名单，建立极简物理桌面',
            estimatedMinutes: 90,
            deliverable: '零无关弹窗设备配置与专注工作区布局',
          },
          {
            id: 'dw-t3',
            title: '在日程中锁定每天固定 90 分钟黄金深度专注窗',
            estimatedMinutes: 90,
            deliverable: '未来 4 周受保护的黄金时间块日程',
          },
        ],
      },
      {
        id: 'dw-s2',
        order: 2,
        title: '单核专注与批处理节律养成',
        summary: '把深度推进和零碎杂事彻底分流，体会不匆忙却高产的掌控感。',
        tasks: [
          {
            id: 'dw-t4',
            title: '每日完成 2 组 45 分钟单任务深度块并记录明确产出',
            estimatedMinutes: 240,
            deliverable: '7 天深度工作产出日志',
          },
          {
            id: 'dw-t5',
            title: '建立每日两次杂事批处理窗口，告别随时秒回焦虑',
            estimatedMinutes: 120,
            deliverable: '个人沟通响应节奏与批处理清单',
          },
        ],
      },
      {
        id: 'dw-s3',
        order: 3,
        title: '主动恢复与睡眠节律稳固',
        summary: '高质量专注离不开主动留白与稳定的夜间恢复。',
        tasks: [
          {
            id: 'dw-t6',
            title: '实践午间 15 分钟闭目放空与傍晚户外轻步放松',
            estimatedMinutes: 150,
            deliverable: '工作间隙主动充电微习惯记录',
          },
          {
            id: 'dw-t7',
            title: '建立睡前 45 分钟离屏与明日三件事收尾仪式',
            estimatedMinutes: 150,
            deliverable: '连续 7 天稳态入睡与晨起体感记录',
          },
        ],
      },
      {
        id: 'dw-s4',
        order: 4,
        title: '个人精力手册固化与迭代',
        summary: '把 28 天跑通的有效动作沉淀成长期可执行的默认生活节律。',
        tasks: [
          {
            id: 'dw-t8',
            title: '复盘 4 周专注时长与心情能量波动，微调日程结构',
            estimatedMinutes: 120,
            deliverable: '28 天精力与效率对比复盘单',
          },
          {
            id: 'dw-t9',
            title: '撰写 1 页个人高能日运行清单并设为日常默认模板',
            estimatedMinutes: 120,
            deliverable: '可长期复用的个人日程与恢复指南',
          },
        ],
      },
    ],
  },
  {
    slug: 'marathon-5k-to-10k-8w',
    title: '科学无伤跑：从 5 公里到半马进阶',
    subtitle: '心率分区循序渐进，兼顾耐力提升与膝踝保护',
    summary:
      '拒绝盲目堆跑量伤膝盖：通过有氧低心率筑基、跑姿力量防伤与阶梯式长距离拉练，8 周安全迈向 10 公里乃至半程马拉松。',
    category: 'vitality',
    categoryLabel: '精力与生活',
    audience: '已能轻松跑完 5 公里、计划备赛 10 公里或半马的进阶跑者',
    outcome: '建立扎实有氧耐力底座，无伤完成 15–21 公里长距离挑战',
    iconKey: 'footprints',
    tone: 'rose',
    totalEstimatedMinutes: 1920,
    defaultWeeklyMinutes: 240,
    minWeeklyMinutes: 120,
    maxWeeklyMinutes: 1200,
    flashcardDeckCount: 24,
    tags: ['科学跑步', '半马进阶', '有氧心率', '防伤力量'],
    flashcardSamples: [
      {
        id: 'mr-fc-1',
        tag: '跑量红线',
        prompt: '为什么进阶期建议每周总跑量增幅控制在 10% 以内，且每四周安排一周减量？',
        answer: '心肺适应快于肌腱与软骨修复速度；渐进增幅加周期减量能给膝踝结缔组织留出充分超量恢复窗口。',
      },
      {
        id: 'mr-fc-2',
        tag: '心率体感',
        prompt: '没有专业心率带时，怎样判断自己正处于理想的二区有氧轻松跑？',
        answer: '采用「对话测试」：跑步中可以顺畅说出完整长句而不大口喘气，步频轻快且结束后不觉透支。',
      },
      {
        id: 'mr-fc-3',
        tag: '赛事策略',
        prompt: '首次挑战长距离或半马时，为什么前 5 公里必须刻意压住配速？',
        answer: '起跑肾上腺素偏高极易配速失控、过早消耗肌糖原，前半程保守 5–10 秒反而更利于后程稳速无痛苦完赛。',
      },
    ],
    stages: [
      {
        id: 'mr-s1',
        order: 1,
        title: '有氧心率校准与跑姿筑基',
        summary: '放慢速度打牢有氧底盘，养成热身拉伸与轻快步频习惯。',
        tasks: [
          {
            id: 'mr-t1',
            title: '完成一次 5 公里舒适配速摸底并划定个人有氧心率区间',
            estimatedMinutes: 120,
            deliverable: '个人心率分区表与轻松跑参考配速',
          },
          {
            id: 'mr-t2',
            title: '完成两周低心率轻松跑与 175+ 轻快步频感知训练',
            estimatedMinutes: 240,
            deliverable: '6 次有氧跑心率漂移记录',
          },
          {
            id: 'mr-t3',
            title: '固化跑前 8 分钟动态激活与跑后 10 分钟静态拉伸常规',
            estimatedMinutes: 120,
            deliverable: '个人跑前跑后防伤动作清单',
          },
        ],
      },
      {
        id: 'mr-s2',
        order: 2,
        title: '防伤力量与周跑量阶梯爬坡',
        summary: '强壮臀腿核心承接冲击力，稳步延长周末长距离耐力。',
        tasks: [
          {
            id: 'mr-t4',
            title: '每周融入 2 次单腿平衡、臀中肌与核心稳定力量训练',
            estimatedMinutes: 210,
            deliverable: '6 次居家跑者力量打卡记录',
          },
          {
            id: 'mr-t5',
            title: '周末长距离慢跑由 8 公里循序拉长至 12 公里',
            estimatedMinutes: 270,
            deliverable: '3 次阶梯长距离配速与补水体感日志',
          },
          {
            id: 'mr-t6',
            title: '每周复核膝踝肌肉疲劳度与跑鞋缓震磨损状态',
            estimatedMinutes: 120,
            deliverable: '无伤体感预警与强度弹性调节表',
          },
        ],
      },
      {
        id: 'mr-s3',
        order: 3,
        title: '乳酸阈值与长距离补给模拟',
        summary: '加入适度节奏刺激提升巡航效率，提前演练真实补给方案。',
        tasks: [
          {
            id: 'mr-t7',
            title: '每周穿插 1 次温和节奏跑或变速跑提升有氧巡航能力',
            estimatedMinutes: 240,
            deliverable: '3 次节奏跑心率恢复曲线',
          },
          {
            id: 'mr-t8',
            title: '完成 15–16 公里半马模拟长距离并测试能量胶与补水节奏',
            estimatedMinutes: 300,
            deliverable: '经肠胃验证的长距离补给时间表',
          },
        ],
      },
      {
        id: 'mr-s4',
        order: 4,
        title: '赛前减量蓄力与完赛复盘',
        summary: '科学减量保留巅峰状态，从容迎接目标距离检验。',
        tasks: [
          {
            id: 'mr-t9',
            title: '赛前 10 天逐步缩减跑量，保持短距轻快激活与充足睡眠',
            estimatedMinutes: 180,
            deliverable: '赛前减量周作息与碳水补给计划',
          },
          {
            id: 'mr-t10',
            title: '制定分段配速表、装备清单与赛后 72 小时恢复方案',
            estimatedMinutes: 120,
            deliverable: '目标距离完赛配速卡与赛后复盘笔记',
          },
        ],
      },
    ],
  },
];

export function getBlueprintTaskCount(blueprint: Pick<BlueprintTemplate, 'stages'>): number {
  return blueprint.stages.reduce((sum, stage) => sum + stage.tasks.length, 0);
}

export function getBlueprintBySlug(slug: string): BlueprintTemplate | undefined {
  return BLUEPRINT_CATALOG.find((item) => item.slug === slug);
}

export function filterBlueprintCatalog(
  items: readonly BlueprintTemplate[],
  category: BlueprintCategory = 'all',
  query = '',
): BlueprintTemplate[] {
  const normalizedQuery = query.trim().toLowerCase();

  return items.filter((item) => {
    if (category !== 'all' && item.category !== category) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    const searchable = [
      item.title,
      item.subtitle,
      item.summary,
      item.categoryLabel,
      item.audience,
      item.outcome,
      ...item.tags,
      ...item.stages.flatMap((stage) => [
        stage.title,
        stage.summary,
        ...stage.tasks.flatMap((task) => [task.title, task.deliverable]),
      ]),
    ]
      .join(' ')
      .toLowerCase();

    return searchable.includes(normalizedQuery);
  });
}
