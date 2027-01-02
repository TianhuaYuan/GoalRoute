import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  copyTextSafely,
  DATA_MUTATED_EVENT,
  extractMermaidGanttBlock,
  formatMakeupWorkdayLabel,
  normalizeChinaHolidaysResponse,
  normalizeImportDocumentResponse,
  readFileAsBase64,
} from './api';
import { AutomationBlueprintsCard } from './AutomationBlueprintsCard';
import { ChinaHolidayStrip } from './ChinaHolidayStrip';
import { DocDropImporter } from './DocDropImporter';
import { DocVaultStudio } from './DocVaultStudio';
import { ObsidianExportCard } from './ObsidianExportCard';

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

function clearCookies(): void {
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

const SAMPLE_HOLIDAYS_PAYLOAD = {
  year: 2027,
  source: 'builtin_cn_2026_2027',
  days: [
    { date: '2027-02-06', name: '春节', isOffDay: true },
    { date: '2027-02-07', name: '春节', isOffDay: true },
    { date: '2027-02-08', name: '春节', isOffDay: true },
    { date: '2027-02-09', name: '春节', isOffDay: true },
    { date: '2027-02-10', name: '春节', isOffDay: true },
    { date: '2027-02-11', name: '春节', isOffDay: true },
    { date: '2027-02-12', name: '春节', isOffDay: true },
    { date: '2027-02-14', name: '春节', isOffDay: false },
    { date: '2027-04-04', name: '清明节', isOffDay: true },
    { date: '2027-04-05', name: '清明节', isOffDay: true },
    { date: '2027-04-06', name: '清明节', isOffDay: true },
  ],
  upcoming: [
    {
      name: '春节',
      startDate: '2027-02-06',
      endDate: '2027-02-12',
      daysUntil: 35,
      durationDays: 7,
      adjustedWorkdays: ['2027-02-14'],
      advice: '周日调休上班，建议减轻本周高压任务',
    },
    {
      name: '清明节',
      startDate: '2027-04-04',
      endDate: '2027-04-06',
      daysUntil: 92,
      durationDays: 3,
      adjustedWorkdays: [],
      advice: '清明节无需调休，适合完成阶段复盘与归档',
    },
  ],
};

const SAMPLE_IMPORT_RESULT = {
  title: '毕业设计开题报告执行计划',
  filename: '毕业设计开题报告.docx',
  markdown: '# 毕业设计开题报告\n\n## 1. 研究背景\n内容摘要',
  wordCount: 1680,
  totalEstimatedMinutes: 540,
  weeklyAvailableMinutes: 360,
  outline: [
    {
      id: 'sec_1',
      level: 1,
      title: '第一章 研究背景与意义',
      summary: '梳理现有个人排期工具在乐观偏差与重排上的核心痛点。',
      estimatedMinutes: 120,
      children: [
        {
          id: 'sec_1_1',
          level: 2,
          title: '1.1 历史执行日志偏差分析',
          summary: '统计近 30 天计划时长与实际耗时差异，推导个人纠偏系数。',
          estimatedMinutes: 60,
          children: [],
        },
      ],
    },
    {
      id: 'sec_2',
      level: 1,
      title: '第二章 约束求解与系统实现',
      summary: '构建三段式规划审批流并锁定已完成任务。',
      estimatedMinutes: 240,
      children: [],
    },
  ],
  stages: [
    {
      id: 'st_1',
      title: '文献调研与开题定稿',
      estimatedMinutes: 180,
      summary: '完成核心文献综述与问题定义。',
      tasks: [
        { id: 't_1', title: '整理 15 篇个人排期与认知纠偏论文笔记', estimatedMinutes: 90 },
        { id: 't_2', title: '绘制系统架构与约束流转图', estimatedMinutes: 90 },
      ],
    },
    {
      id: 'st_2',
      title: '原型实现与评测验证',
      estimatedMinutes: 360,
      tasks: [
        { id: 't_3', title: '实现 PageIndex 文档结构化解析器', estimatedMinutes: 180 },
        { id: 't_4', title: '跑通端到端对比实验并撰写第 4 章', estimatedMinutes: 180 },
      ],
    },
  ],
  flashcards: [
    {
      id: 'fc_1',
      front: '为什么个人规划系统需要动态工时乐观纠偏系数？',
      back: '人类普遍低估复杂任务耗时，结合真实执行日志动态缩放估时可避免排期雪崩。',
      sourceSection: '1.1 偏差分析',
    },
    {
      id: 'fc_2',
      front: 'PageIndex 解析相比纯文本切块的优势是什么？',
      back: '保留原文档标题层级与段落摘要，让分阶段拆解与引用出处可追踪。',
      sourceSection: '第二章 系统实现',
    },
  ],
};

const SAMPLE_OBSIDIAN_MARKDOWN = `---
title: GoalRoute 个人知识库总览
tags: [GoalRoute, 知识库]
---

# GoalRoute 个人执行总览

- [[毕业设计开题报告执行计划]]
- [[个人方法卡-五分钟起步]]

\`\`\`mermaid
gantt
    title 毕业设计推进甘特图
    dateFormat YYYY-MM-DD
    section 文献调研
    整理核心论文笔记 :done, t1, 2027-01-03, 2d
    绘制架构图 :active, t2, 2027-01-05, 2d
\`\`\`
`;

const SAMPLE_BLUEPRINTS_PAYLOAD = {
  origin: 'https://goalroute.local',
  openclawSkillMd: '---\nname: goalroute-planner\n---\n# GoalRoute Skill\nEndpoint: https://goalroute.local/mcp',
  cherryStudioMcpJson: JSON.stringify(
    {
      mcpServers: {
        goalroute: {
          url: 'https://goalroute.local/mcp',
          headers: { Authorization: 'Bearer gr_pat_your_token' },
        },
      },
    },
    null,
    2,
  ),
  n8nWebhookJson: JSON.stringify(
    {
      name: 'GoalRoute Daily Sync',
      nodes: [{ name: 'Webhook', type: 'n8n-nodes-base.webhook' }],
    },
    null,
    2,
  ),
  iosShortcutGuide:
    '1. 新建快捷指令并添加「听写文本」\n2. 请求 POST https://goalroute.local/api/v1/integrations/mobile/quick-capture\n3. 请求头携带 Authorization: Bearer gr_pat_your_token',
};

describe('doc-vault API helpers & normalizers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('readFileAsBase64 去除 data URL 前缀返回纯 Base64 字符串', async () => {
    const file = new File(['# 测试开题提纲\n内容'], 'outline.md', { type: 'text/markdown' });
    const base64 = await readFileAsBase64(file);
    expect(base64.length).toBeGreaterThan(0);
    expect(base64).not.toContain('data:');
    expect(base64).not.toContain('base64,');
  });

  it('extractMermaidGanttBlock 从 Markdown 中准确提取 mermaid gantt 代码块', () => {
    const gantt = extractMermaidGanttBlock(SAMPLE_OBSIDIAN_MARKDOWN);
    expect(gantt).toContain('gantt');
    expect(gantt).toContain('title 毕业设计推进甘特图');
    expect(gantt).not.toContain('```');
  });

  it('normalizeChinaHolidaysResponse 兼容 snake_case days 并自动汇总调休与避坑建议', () => {
    const normalized = normalizeChinaHolidaysResponse(
      {
        year: 2027,
        source: 'builtin_cn_2026_2027',
        days: [
          { date: '2027-02-06', name: '春节', is_off_day: true },
          { date: '2027-02-07', name: '春节', is_off_day: true },
          { date: '2027-02-14', name: '春节', is_off_day: false },
        ],
      },
      2027,
      '2027-01-02',
    );
    expect(normalized.upcoming).toHaveLength(1);
    expect(normalized.upcoming[0].name).toBe('春节');
    expect(normalized.upcoming[0].daysUntil).toBe(35);
    expect(normalized.upcoming[0].adjustedWorkdays).toEqual(['2027-02-14']);
    expect(normalized.upcoming[0].advice).toContain('调休补班');
  });

  it('normalizeImportDocumentResponse 将扁平 level 大纲组装为嵌套 PageIndex 目录树', () => {
    const normalized = normalizeImportDocumentResponse(
      {
        document_title: '课程设计任务书',
        outline: [
          { id: 'n1', level: 1, heading: '一、总体要求', excerpt: '明确架构要求' },
          { id: 'n2', level: 2, heading: '1.1 数据接口', excerpt: '对齐 REST 契约' },
          { id: 'n3', level: 1, heading: '二、交付标准', excerpt: '单测覆盖核心路径' },
        ],
        plan_stages: [
          {
            stage_title: '接口实现阶段',
            tasks: [{ task_title: '编写接口层', planned_minutes: 60 }],
          },
        ],
        review_cards: [{ question: '如何防 CSRF？', answer: '写请求携带 X-XSRF-TOKEN' }],
        created_goal_id: 'goal_snake_1',
        saved_flashcards_count: 1,
      },
      {
        filename: 'task.docx',
        weeklyAvailableMinutes: 360,
        createGoal: true,
      },
    );

    expect(normalized.title).toBe('课程设计任务书');
    expect(normalized.outline).toHaveLength(2);
    expect(normalized.outline[0].children).toHaveLength(1);
    expect(normalized.outline[0].children[0].title).toBe('1.1 数据接口');
    expect(normalized.createdGoalId).toBe('goal_snake_1');
    expect(normalized.savedFlashcardsCount).toBe(1);
  });

  it('copyTextSafely 仅调用 writeText 并在不可用时降级到隐藏 textarea execCommand，不触发 clipboard.readText', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText, readText },
    });

    const firstOk = await copyTextSafely('hello-vault');
    expect(firstOk).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello-vault');
    expect(readText).not.toHaveBeenCalled();

    // 模拟 writeText 抛错，验证降级到隐藏 textarea + execCommand('copy')
    writeText.mockRejectedValueOnce(new Error('NotAllowedError'));
    const execSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execSpy,
    });

    const fallbackOk = await copyTextSafely('fallback-vault');
    expect(fallbackOk).toBe(true);
    expect(execSpy).toHaveBeenCalledWith('copy');
    expect(readText).not.toHaveBeenCalled();
  });
});

describe('ChinaHolidayStrip', () => {
  beforeEach(() => {
    clearCookies();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('拉取中国法定节假日并渲染倒计时、放假区间、调休补班高亮与避坑建议，支持切换节假日', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(SAMPLE_HOLIDAYS_PAYLOAD));

    render(<ChinaHolidayStrip year={2027} referenceDate="2027-01-02" />);

    await waitFor(() => {
      expect(screen.getByText(/距春节放假还有/)).toBeTruthy();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/calendar/china-holidays?year=2027',
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(screen.getByText(/02月06日 – 02月12日/)).toBeTruthy();
    expect(screen.getByTestId('holiday-makeup-alert').textContent).toContain('调休补班');
    expect(screen.getByTestId('holiday-makeup-alert').textContent).toContain('02月14日（周日）');
    expect(screen.getByTestId('holiday-makeup-alert').textContent).toContain('建议减轻本周高压任务');

    // 切换到清明节（无调休）
    fireEvent.click(screen.getByRole('button', { name: '清明节' }));
    expect(screen.getByText(/距清明节放假还有/)).toBeTruthy();
    expect(screen.getByText(/无需调休补班/)).toBeTruthy();
  });

  it('调休补班字符串已自带中文星期时不重复拼接空括号（）', async () => {
    expect(formatMakeupWorkdayLabel('2027-02-14（周日）')).toBe('02月14日（周日）');
    expect(formatMakeupWorkdayLabel('2027-02-20（周六）')).toBe('02月20日（周六）');
    expect(formatMakeupWorkdayLabel('调休补班（）')).toBe('调休补班');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        year: 2027,
        source: 'builtin_cn_2026_2027',
        days: [],
        upcoming: [
          {
            name: '春节假期',
            startDate: '2027-02-06',
            endDate: '2027-02-12',
            daysUntil: 35,
            durationDays: 7,
            adjustedWorkdays: ['2027-02-14（周日）', '2027-02-20（周六）'],
            advice: '节后周日调休上班，建议减轻高压任务',
          },
        ],
      }),
    );

    render(<ChinaHolidayStrip year={2027} referenceDate="2027-01-02" />);

    await waitFor(() => {
      expect(screen.getByTestId('holiday-makeup-alert')).toBeTruthy();
    });

    const alertText = screen.getByTestId('holiday-makeup-alert').textContent ?? '';
    expect(alertText).toContain('02月14日（周日）、02月20日（周六）');
    expect(alertText).not.toContain('（）');
    expect(alertText).not.toContain('()');
    expect(screen.getByText(/距春节假期还有/)).toBeTruthy();
  });
});

describe('DocDropImporter', () => {
  beforeEach(() => {
    clearCookies();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('拖拽 .docx 自动转 Base64 调用 import-document，展示 PageIndex 树并支持一键建目标与存 SM-2 闪卡（含 X-XSRF-TOKEN 与 goalroute:data-mutated）', async () => {
    // 缺失 Cookie 时先 GET /api/v1/auth/csrf 种下 gr_csrf
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/csrf')) {
        document.cookie = 'gr_csrf=csrf_token_vault_99; path=/';
        return jsonResponse({ ok: true });
      }
      if (url.includes('/api/v1/vault/import-document')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        if (body.createGoal === true) {
          return jsonResponse({
            ...SAMPLE_IMPORT_RESULT,
            createdGoalId: 'goal_created_88',
          });
        }
        if (body.saveFlashcardsGoalId) {
          return jsonResponse({
            ...SAMPLE_IMPORT_RESULT,
            savedFlashcardsCount: 2,
          });
        }
        return jsonResponse(SAMPLE_IMPORT_RESULT);
      }
      return jsonResponse({}, 404);
    });

    const mutatedSpy = vi.fn();
    window.addEventListener(DATA_MUTATED_EVENT, mutatedSpy);

    render(<DocDropImporter goalId="goal_existing_1" />);

    const docxFile = new File(['PK\x03\x04docx-mock-content'], '毕业设计开题报告.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    const dropzone = screen.getByTestId('vault-dropzone');
    fireEvent.dragOver(dropzone, { dataTransfer: { files: [docxFile] } });
    fireEvent.drop(dropzone, { dataTransfer: { files: [docxFile] } });

    await waitFor(() => {
      expect(screen.getByTestId('vault-parsed-result')).toBeTruthy();
    });

    // 验证首次解析请求携带纯 Base64、X-XSRF-TOKEN、credentials: 'include'、createGoal: false
    const parseCall = fetchSpy.mock.calls.find(([url]) => String(url).includes('/vault/import-document'));
    expect(parseCall).toBeDefined();
    const parseInit = parseCall?.[1] as RequestInit;
    expect(parseInit.credentials).toBe('include');
    expect((parseInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('csrf_token_vault_99');
    const parsePayload = JSON.parse(String(parseInit.body)) as Record<string, unknown>;
    expect(parsePayload.filename).toBe('毕业设计开题报告.docx');
    expect(typeof parsePayload.contentBase64).toBe('string');
    expect((parsePayload.contentBase64 as string).length).toBeGreaterThan(0);
    expect(parsePayload.contentBase64).not.toContain('base64,');
    expect(parsePayload.createGoal).toBe(false);

    // 验证 PageIndex 目录树渲染与展开/收起交互
    expect(screen.getByText('第一章 研究背景与意义')).toBeTruthy();
    expect(screen.getByText('1.1 历史执行日志偏差分析')).toBeTruthy();
    const collapseBtn = screen.getByRole('button', { name: '收起目录 第一章 研究背景与意义' });
    fireEvent.click(collapseBtn);
    expect(screen.queryByText('1.1 历史执行日志偏差分析')).toBeNull();

    // 切换右侧到 SM-2 记忆卡预览
    fireEvent.click(screen.getByRole('tab', { name: /SM-2 记忆卡预览/ }));
    expect(screen.getByText(/为什么个人规划系统需要动态工时乐观纠偏系数/)).toBeTruthy();

    // 点击「创建正式目标」
    fireEvent.click(screen.getByRole('button', { name: '创建正式目标' }));
    await waitFor(() => {
      expect(screen.getByTestId('vault-import-status').textContent).toContain('创建为正式目标');
    });
    expect(mutatedSpy).toHaveBeenCalledTimes(1);

    // 点击「存入 SM-2 记忆卡」（优先绑定刚创建的 goal_created_88）
    fireEvent.click(screen.getByRole('button', { name: '存入 SM-2 记忆卡' }));
    await waitFor(() => {
      expect(screen.getByTestId('vault-import-status').textContent).toContain('已将 2 张 SM-2 记忆卡存入复习库');
    });
    expect(mutatedSpy).toHaveBeenCalledTimes(2);

    const saveCardsCall = fetchSpy.mock.calls.filter(([url]) =>
      String(url).includes('/vault/import-document'),
    )[2];
    const saveCardsPayload = JSON.parse(String((saveCardsCall?.[1] as RequestInit).body)) as Record<
      string,
      unknown
    >;
    expect(saveCardsPayload.saveFlashcardsGoalId).toBe('goal_created_88');
    expect((saveCardsCall?.[1]?.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('csrf_token_vault_99');

    window.removeEventListener(DATA_MUTATED_EVENT, mutatedSpy);
  });

  it('支持切换「直接粘贴文本试解析」并通过 rawText 调用接口', async () => {
    document.cookie = 'XSRF-TOKEN=xsrf_paste_123; path=/';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(SAMPLE_IMPORT_RESULT));

    render(<DocDropImporter />);

    fireEvent.click(screen.getByRole('tab', { name: '直接粘贴文本试解析' }));
    fireEvent.click(screen.getByRole('button', { name: '填入开题提纲示例' }));
    fireEvent.click(screen.getByRole('button', { name: '解析文本结构' }));

    await waitFor(() => {
      expect(screen.getByTestId('vault-parsed-result')).toBeTruthy();
    });

    const call = fetchSpy.mock.calls[0];
    const init = call?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('xsrf_paste_123');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.contentBase64).toBeNull();
    expect(String(body.rawText)).toContain('基于大语言模型的个人执行规划系统开题报告');
  });

  it('通过文件选择框上传 .md 文件时转 Base64 解析，且接口失败后状态正常复位', async () => {
    document.cookie = 'XSRF-TOKEN=xsrf_md_select; path=/';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ detail: '文档解析服务繁忙' }, 500))
      .mockResolvedValueOnce(jsonResponse({ ...SAMPLE_IMPORT_RESULT, filename: '课程笔记.md' }));

    render(<DocDropImporter />);

    const mdFile = new File(['# 课程笔记\n## 第一节\n核心要点'], '课程笔记.md', {
      type: 'text/markdown',
    });
    const fileInput = screen.getByTestId('vault-file-input');

    // 首次失败：展示中文错误提示并复位 parsing 状态
    fireEvent.change(fileInput, { target: { files: [mdFile] } });
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('文档解析服务繁忙');
    });

    // 再次选择同一文件成功解析
    fireEvent.change(fileInput, { target: { files: [mdFile] } });
    await waitFor(() => {
      expect(screen.getByTestId('vault-parsed-result')).toBeTruthy();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const secondPayload = JSON.parse(String((fetchSpy.mock.calls[1]?.[1] as RequestInit).body)) as Record<
      string,
      unknown
    >;
    expect(secondPayload.filename).toBe('课程笔记.md');
    expect(typeof secondPayload.contentBase64).toBe('string');
    expect((secondPayload.contentBase64 as string).length).toBeGreaterThan(0);
  });

  it('阶段标题自带「阶段一：」前缀时自动去重，不出现「阶段 1 阶段一」重复', async () => {
    document.cookie = 'XSRF-TOKEN=xsrf_dedup_1; path=/';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        ...SAMPLE_IMPORT_RESULT,
        stages: [
          {
            id: 'st_dedup_1',
            title: '阶段一：文献梳理与问题边界定稿',
            estimatedMinutes: 120,
            tasks: [{ id: 't_d1', title: '整理核心痛点对照表', estimatedMinutes: 60 }],
          },
        ],
      }),
    );

    render(<DocDropImporter />);
    fireEvent.click(screen.getByRole('tab', { name: '直接粘贴文本试解析' }));
    fireEvent.click(screen.getByRole('button', { name: '填入开题提纲示例' }));
    fireEvent.click(screen.getByRole('button', { name: '解析文本结构' }));

    await waitFor(() => {
      expect(screen.getByTestId('vault-stages-list')).toBeTruthy();
    });

    const stagesText = screen.getByTestId('vault-stages-list').textContent ?? '';
    expect(stagesText).toContain('阶段 1');
    expect(stagesText).toContain('文献梳理与问题边界定稿');
    expect(stagesText).not.toContain('阶段一：');
  });
});

describe('ObsidianExportCard', () => {
  beforeEach(() => {
    clearCookies();
    document.cookie = 'XSRF-TOKEN=xsrf_obsidian_01; path=/';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('渲染 Obsidian Markdown 与 Mermaid 甘特图切换、支持复制/下载 .md & .zip、监听数据变更刷新并推送 Flomo', async () => {
    let markdownCallCount = 0;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/vault/export/obsidian') && url.includes('format=markdown')) {
        markdownCallCount += 1;
        return jsonResponse({
          filename: 'GoalRoute-Vault.md',
          markdown: SAMPLE_OBSIDIAN_MARKDOWN,
          goalCount: 3,
          taskCount: 12,
          skillCount: 4,
        });
      }
      if (url.includes('/vault/export/obsidian') && url.includes('format=zip')) {
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="GoalRoute-Obsidian-Vault.zip"',
          },
        });
      }
      if (url.includes('/vault/flomo/push')) {
        return jsonResponse({
          ok: true,
          latencyMs: 128,
          message: '今日复盘已写入 Flomo 灵感库',
        });
      }
      return jsonResponse({}, 404);
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const createObjectURL = vi.fn().mockReturnValue('blob:vault-download');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<ObsidianExportCard goalId="goal_thesis_1" />);

    await waitFor(() => {
      expect(screen.getByTestId('obsidian-preview-code').textContent).toContain('GoalRoute 个人执行总览');
    });
    expect(markdownCallCount).toBe(1);

    // 派发 goalroute:data-mutated 验证自动刷新
    window.dispatchEvent(new CustomEvent(DATA_MUTATED_EVENT));
    await waitFor(() => {
      expect(markdownCallCount).toBe(2);
    });

    // 切换到 Mermaid 甘特图标签并复制
    fireEvent.click(screen.getByRole('tab', { name: 'Mermaid 甘特图代码' }));
    expect(screen.getByTestId('obsidian-preview-code').textContent).toContain('title 毕业设计推进甘特图');

    fireEvent.click(screen.getByRole('button', { name: '复制当前内容' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('title 毕业设计推进甘特图'));
      expect(screen.getByText('已复制')).toBeTruthy();
    });

    // 下载 .md
    fireEvent.click(screen.getByRole('button', { name: '下载 .md' }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);

    // 下载完整 .zip 知识库
    fireEvent.click(screen.getByRole('button', { name: '下载完整 .zip 知识库' }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/vault/export/obsidian?format=zip&goalId=goal_thesis_1',
        expect.objectContaining({ credentials: 'include' }),
      );
      expect(createObjectURL).toHaveBeenCalledTimes(2);
      expect(clickSpy).toHaveBeenCalledTimes(2);
    });

    // Flomo 推送：先校验非法地址提示，再填合法 Webhook 推送
    const webhookInput = screen.getByPlaceholderText('https://flomoapp.com/iwh/你的专属路径');
    fireEvent.change(webhookInput, { target: { value: 'https://evil.example.com/hook' } });
    fireEvent.click(screen.getByRole('button', { name: '推送到 Flomo' }));
    expect(screen.getByRole('alert').textContent).toContain('https://flomoapp.com/iwh/');

    fireEvent.change(webhookInput, { target: { value: 'https://flomoapp.com/iwh/demo123/abc456/' } });
    fireEvent.click(screen.getByRole('button', { name: '推送到 Flomo' }));

    await waitFor(() => {
      expect(screen.getByTestId('flomo-push-receipt').textContent).toContain('128 ms');
      expect(screen.getByTestId('flomo-push-receipt').textContent).toContain('今日复盘已写入 Flomo 灵感库');
    });

    const flomoCall = fetchSpy.mock.calls.find(([url]) => String(url).includes('/vault/flomo/push'));
    expect(flomoCall).toBeDefined();
    const flomoInit = flomoCall?.[1] as RequestInit;
    expect(flomoInit.credentials).toBe('include');
    expect((flomoInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('xsrf_obsidian_01');
    const flomoBody = JSON.parse(String(flomoInit.body)) as { webhookUrl: string; tags: string[] };
    expect(flomoBody.webhookUrl).toBe('https://flomoapp.com/iwh/demo123/abc456/');
    expect(flomoBody.tags).toEqual(['#GoalRoute', '#复盘']);
  });
});

describe('AutomationBlueprintsCard', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('拉取 4 类自动化蓝图，支持 4 标签切换与一键复制反馈', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse(SAMPLE_BLUEPRINTS_PAYLOAD));

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(<AutomationBlueprintsCard />);

    await waitFor(() => {
      expect(screen.getByTestId('blueprint-code-block').textContent).toContain('name: goalroute-planner');
    });

    // 切换到 Cherry Studio MCP
    fireEvent.click(screen.getByRole('tab', { name: 'Cherry Studio MCP' }));
    expect(screen.getByTestId('blueprint-code-block').textContent).toContain('"mcpServers"');

    // 切换到 n8n 自动化
    fireEvent.click(screen.getByRole('tab', { name: 'n8n 自动化' }));
    expect(screen.getByTestId('blueprint-code-block').textContent).toContain('GoalRoute Daily Sync');

    // 切换到 iOS 快捷指令并一键复制
    fireEvent.click(screen.getByRole('tab', { name: 'iOS 快捷指令' }));
    expect(screen.getByTestId('blueprint-code-block').textContent).toContain('quick-capture');

    fireEvent.click(screen.getByTestId('copy-blueprint-btn'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('quick-capture'));
      expect(screen.getByTestId('copy-blueprint-btn').textContent).toContain('已复制');
    });
  });

  it('剪贴板 API 不可用时降级使用隐藏 textarea 复制蓝图并展示已复制反馈', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse(SAMPLE_BLUEPRINTS_PAYLOAD));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const execSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execSpy,
    });

    render(<AutomationBlueprintsCard />);
    await waitFor(() => {
      expect(screen.getByTestId('blueprint-code-block').textContent).toContain('goalroute-planner');
    });

    fireEvent.click(screen.getByTestId('copy-blueprint-btn'));
    await waitFor(() => {
      expect(execSpy).toHaveBeenCalledWith('copy');
      expect(screen.getByTestId('copy-blueprint-btn').textContent).toContain('已复制');
    });
  });
});

describe('DocVaultStudio integration', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('在暗夜与暖瓷浅色双模下完整渲染全部四个核心模块', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/calendar/china-holidays')) {
        return jsonResponse(SAMPLE_HOLIDAYS_PAYLOAD);
      }
      if (url.includes('/vault/export/obsidian')) {
        return jsonResponse({ filename: 'Vault.md', markdown: SAMPLE_OBSIDIAN_MARKDOWN });
      }
      if (url.includes('/vault/automation-blueprints')) {
        return jsonResponse(SAMPLE_BLUEPRINTS_PAYLOAD);
      }
      return jsonResponse({}, 404);
    });

    const { rerender } = render(<DocVaultStudio theme="dark" goalId="goal_studio_1" />);
    expect(screen.getByTestId('doc-vault-studio').getAttribute('data-theme')).toBe('dark');
    expect(screen.getByTestId('china-holiday-strip')).toBeTruthy();
    expect(screen.getByTestId('doc-drop-importer')).toBeTruthy();
    expect(screen.getByTestId('obsidian-export-card')).toBeTruthy();
    expect(screen.getByTestId('automation-blueprints-card')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText(/距春节放假还有/)).toBeTruthy();
      expect(screen.getByTestId('obsidian-preview-code').textContent).toContain('GoalRoute 个人执行总览');
      expect(screen.getByTestId('blueprint-code-block').textContent).toContain('goalroute-planner');
    });

    rerender(<DocVaultStudio theme="light" goalId="goal_studio_1" />);
    expect(screen.getByTestId('doc-vault-studio').getAttribute('data-theme')).toBe('light');
  });
});
