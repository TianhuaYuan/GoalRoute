import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOALROUTE_DATA_MUTATED_EVENT } from './api';
import { BilibiliCourseImporter } from './BilibiliCourseImporter';
import { ChinaConnectorsHub } from './ChinaConnectorsHub';
import { ChinaMcpPresetGallery } from './ChinaMcpPresetGallery';
import { ChinaPushAndDevRadarPanel } from './ChinaPushAndDevRadarPanel';
import { WebClipperCard } from './WebClipperCard';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function clearCookies() {
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

describe('BilibiliCourseImporter', () => {
  beforeEach(() => {
    clearCookies();
    document.cookie = 'XSRF-TOKEN=csrf_bili_token_123; path=/';
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    vi.restoreAllMocks();
  });

  it('支持快捷示例填入、解析课程结构、一键生成正式学习目标并派发 goalroute:data-mutated', async () => {
    const mutatedListener = vi.fn();
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/v1/importers/bilibili/parse')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { createGoal?: boolean };
        return jsonResponse({
          bvid: 'BV1py4y1L7aK',
          title: 'Python 异步工程实战课',
          author: '架构工程实验室',
          source: 'bilibili_live',
          episode_count: 24,
          raw_total_minutes: 420,
          calibrated_total_minutes: 540,
          optimism_ratio: 1.29,
          estimated_weeks: 2,
          weekly_available_minutes: 360,
          apply_cognitive_calibration: true,
          goal_id: body.createGoal ? 'goal_bili_88' : null,
          stages: [
            {
              id: 'st_1',
              title: '事件循环与协程核心',
              episode_count: 10,
              raw_minutes: 180,
              calibrated_minutes: 230,
              tasks: [
                { id: 't1', title: '理解 asyncio 任务调度模型', estimated_minutes: 45 },
              ],
            },
            {
              id: 'st_2',
              title: '高并发实战与测试压测',
              episode_count: 14,
              raw_minutes: 240,
              calibrated_minutes: 310,
              tasks: [
                { id: 't2', title: '编写并发限流与超时重试单测', estimated_minutes: 60 },
              ],
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    const onGoalCreated = vi.fn();
    render(<BilibiliCourseImporter onGoalCreated={onGoalCreated} />);

    // 点击快捷示例自动填入标准 BV 号链接
    fireEvent.click(screen.getByRole('button', { name: /Python 异步工程实战课/ }));
    const input = screen.getByLabelText('B站课程链接或 BV 号') as HTMLInputElement;
    expect(input.value).toContain('BV1py4y1L7aK');

    // 点击解析课程结构（createGoal: false）
    fireEvent.click(screen.getByRole('button', { name: '解析课程结构' }));

    await waitFor(() => {
      expect(screen.getByTestId('bilibili-preview')).toBeTruthy();
    });

    expect(screen.getByTestId('bilibili-episode-count').textContent).toContain('24 集');
    expect(screen.getByTestId('bilibili-calibrated-total').textContent).toContain('9 小时');
    expect(screen.getByText('事件循环与协程核心')).toBeTruthy();
    expect(screen.getByText('高并发实战与测试压测')).toBeTruthy();
    expect(mutatedListener).not.toHaveBeenCalled();

    // 核验首轮解析请求头带 credentials: 'include' 与 X-XSRF-TOKEN
    const firstCall = fetchSpy.mock.calls[0];
    const firstInit = firstCall?.[1] as RequestInit;
    expect(firstInit.credentials).toBe('include');
    expect((firstInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('csrf_bili_token_123');
    expect(JSON.parse(String(firstInit.body))).toMatchObject({
      weeklyAvailableMinutes: 360,
      applyCognitiveCalibration: true,
      createGoal: false,
    });

    // 点击一键生成正式学习目标（createGoal: true）
    fireEvent.click(screen.getByRole('button', { name: '一键生成正式学习目标' }));

    await waitFor(() => {
      expect(screen.getByTestId('bilibili-goal-created')).toBeTruthy();
    });

    expect(onGoalCreated).toHaveBeenCalledWith('goal_bili_88', 'Python 异步工程实战课');
    expect(mutatedListener).toHaveBeenCalledTimes(1);

    const createCall = fetchSpy.mock.calls[1];
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({
      createGoal: true,
    });

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);
  });

  it('缺少 Cookie 时先请求 GET /api/v1/auth/csrf，网络异常时显示温暖提示并复位按钮状态', async () => {
    clearCookies();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/csrf')) {
        document.cookie = 'gr_csrf=csrf_from_endpoint_999; path=/';
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({ detail: 'Internal Server Error' }, 500);
    });

    render(<BilibiliCourseImporter />);
    fireEvent.click(screen.getByRole('button', { name: /系统设计与算法精讲课/ }));
    fireEvent.click(screen.getByRole('button', { name: '解析课程结构' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('服务暂时繁忙');
    });

    // 验证先请求了 /auth/csrf 且写请求携带了 gr_csrf 提取的 X-XSRF-TOKEN
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/api/v1/auth/csrf');
    const postInit = fetchSpy.mock.calls[1]?.[1] as RequestInit;
    expect(postInit.credentials).toBe('include');
    expect((postInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe(
      'csrf_from_endpoint_999',
    );

    // 验证 finally 确保按钮不再处于 loading 态
    const parseBtn = screen.getByRole('button', { name: '解析课程结构' }) as HTMLButtonElement;
    expect(parseBtn.disabled).toBe(false);
  });
});

describe('WebClipperCard', () => {
  beforeEach(() => {
    clearCookies();
    document.cookie = 'gr_csrf=csrf_clip_456; path=/';
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    vi.restoreAllMocks();
  });

  it('支持拆解行动计划与提炼 SM-2 记忆卡双模式，一键写入后派发 goalroute:data-mutated', async () => {
    const mutatedListener = vi.fn();
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/v1/importers/url-clip')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          mode?: string;
          goalId?: string | null;
          createGoal?: boolean;
        };
        if (body.mode === 'flashcards') {
          return jsonResponse({
            title: 'PostgreSQL 事务隔离核心笔记',
            mode: 'flashcards',
            summary: '梳理了读已提交、可重复读与串行化隔离级别的并发语义。',
            flashcards: [
              {
                id: 'fc_1',
                front: 'MVCC 快照读如何避免读写互相阻塞？',
                back: '通过事务版本号读取对应可见版本快照，读不加行锁。',
              },
              {
                id: 'fc_2',
                front: '幻读和不可重复读的核心区别是什么？',
                back: '不可重复读针对同一行更新，幻读针对范围查询出现新增或删除行。',
              },
            ],
            saved_count: body.goalId ? 2 : 0,
          });
        }

        return jsonResponse({
          title: 'FastAPI 异步并发最佳实践',
          mode: 'goal_draft',
          summary: '总结了连接池复用、取消传播与结构化并发的 3 项实践步骤。',
          action_steps: [
            { id: 's1', title: '统一使用异步 HTTP 客户端并复用连接池', estimated_minutes: 30 },
            { id: 's2', title: '为外部依赖配置明确超时与取消清理', estimated_minutes: 40 },
          ],
          goal_id: body.createGoal ? 'goal_clip_101' : null,
        });
      }
      return jsonResponse({}, 404);
    });

    render(<WebClipperCard goalId="goal_active_9" />);

    // 模式 1：拆解行动计划
    fireEvent.change(screen.getByLabelText('网页文章网址'), {
      target: { value: 'https://example.com/fastapi-async-guide' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提炼行动计划' }));

    await waitFor(() => {
      expect(screen.getByTestId('clipper-action-steps')).toBeTruthy();
    });
    expect(screen.getByText('统一使用异步 HTTP 客户端并复用连接池')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '一键写入行动目标' }));
    await waitFor(() => {
      expect(screen.getByTestId('clipper-committed-banner')).toBeTruthy();
    });
    expect(mutatedListener).toHaveBeenCalledTimes(1);

    // 模式 2：切换提炼 SM-2 记忆卡
    fireEvent.click(screen.getByRole('tab', { name: '提炼 SM-2 记忆卡' }));
    fireEvent.change(screen.getByLabelText('文章正文或笔记内容'), {
      target: { value: 'MVCC 通过多版本快照实现非阻塞读，可重复读防止同一行读取不一致。' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提炼 SM-2 记忆卡' }));

    await waitFor(() => {
      expect(screen.getByTestId('clipper-flashcards')).toBeTruthy();
    });
    expect(screen.getByText('MVCC 快照读如何避免读写互相阻塞？')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '一键存入 SM-2 记忆卡' }));
    await waitFor(() => {
      expect(screen.getByTestId('clipper-committed-banner').textContent).toContain('2 张 SM-2 记忆卡');
    });
    expect(mutatedListener).toHaveBeenCalledTimes(2);

    // 核验全部写请求均带 X-XSRF-TOKEN 与 credentials: 'include'
    for (const [, init] of fetchSpy.mock.calls) {
      const reqInit = init as RequestInit;
      expect(reqInit.credentials).toBe('include');
      expect((reqInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('csrf_clip_456');
    }

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);
  });
});

describe('ChinaPushAndDevRadarPanel', () => {
  beforeEach(() => {
    clearCookies();
    document.cookie = 'XSRF-TOKEN=csrf_push_radar_789; path=/';
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    vi.restoreAllMocks();
  });

  it('支持 5 通道手机推送切换与延迟 ms 展示，以及力扣中国和 Gitee 码云双雷达拉取入暂存箱', async () => {
    const mutatedListener = vi.fn();
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/channels/push/test')) {
        return jsonResponse({
          ok: true,
          channel: 'feishu',
          latency_ms: 142,
          http_status: 200,
          message: '飞书机器人已成功投递测试消息',
          sent_at: '2027-01-02T10:20:00Z',
        });
      }
      if (url.includes('/api/v1/connectors/leetcode-cn/pull')) {
        return jsonResponse({
          source: 'leetcode_cn_live',
          username: 'algo_coder',
          pulled_count: 2,
          difficulty_stats: { easy: 48, medium: 62, hard: 14, total: 124 },
          records: [
            {
              record_id: 'lc_rec_1',
              source: 'leetcode',
              title: '力扣中国每日刷题同步',
              summary: '近期新增 3 道中等难度动态规划题解',
              observed_minutes: 55,
              difficulty: 'medium',
              status: 'PENDING',
            },
          ],
        });
      }
      if (url.includes('/api/v1/connectors/gitee/pull')) {
        return jsonResponse({
          source: 'gitee_live',
          username: 'open_builder',
          pulled_count: 1,
          records: [
            {
              record_id: 'gt_rec_1',
              source: 'gitee',
              repo: 'open_builder/goalroute-lab',
              title: 'feat: 补齐并发调度边界单测',
              summary: '推送 2 次提交到主分支，新增核心测试',
              observed_minutes: 40,
              status: 'PENDING',
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChinaPushAndDevRadarPanel goalId="goal_dev_1" />);

    // 核验 5 个推送通道均可切换
    for (const label of ['Bark iPhone', '企业微信', 'Server酱个人微信', '飞书', '钉钉']) {
      fireEvent.click(screen.getByRole('tab', { name: label }));
    }

    // 切换到飞书并发送推送测试
    fireEvent.click(screen.getByRole('tab', { name: '飞书' }));
    fireEvent.change(screen.getByLabelText('飞书自定义机器人地址'), {
      target: { value: 'https://open.feishu.cn/open-apis/bot/v2/hook/user-demo-hook' },
    });
    fireEvent.click(screen.getByRole('button', { name: '立刻发到我手机' }));

    await waitFor(() => {
      expect(screen.getByTestId('push-latency-ms').textContent).toBe('142 ms');
    });
    expect(screen.getByTestId('push-receipt').textContent).toContain('飞书机器人已成功投递测试消息');

    // 下半区 1：力扣中国拉取入暂存箱
    fireEvent.change(screen.getByLabelText('力扣中国用户名'), {
      target: { value: 'algo_coder' },
    });
    fireEvent.click(screen.getByRole('button', { name: '拉取刷题进度' }));

    await waitFor(() => {
      expect(screen.getByTestId('radar-result-leetcode-cn')).toBeTruthy();
    });
    expect(screen.getByTestId('leetcode-difficulty-stats').textContent).toContain('124 题');
    expect(screen.getByText(/待确认暂存箱/)).toBeTruthy();
    expect(screen.getByText('力扣中国每日刷题同步')).toBeTruthy();

    // 下半区 2：切换 Gitee 码云拉取入暂存箱
    fireEvent.click(screen.getByRole('tab', { name: 'Gitee 码云' }));
    fireEvent.change(screen.getByLabelText('Gitee 码云用户名'), {
      target: { value: 'open_builder' },
    });
    fireEvent.click(screen.getByRole('button', { name: '拉取提交动态' }));

    await waitFor(() => {
      expect(screen.getByTestId('radar-result-gitee')).toBeTruthy();
    });
    expect(screen.getByText('open_builder/goalroute-lab')).toBeTruthy();
    expect(screen.getByText('feat: 补齐并发调度边界单测')).toBeTruthy();

    // 力扣 + Gitee 两次拉取均派发 goalroute:data-mutated
    expect(mutatedListener).toHaveBeenCalledTimes(2);

    // 全部写请求携带 credentials: 'include' 与 X-XSRF-TOKEN
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchSpy.mock.calls) {
      const reqInit = init as RequestInit;
      expect(reqInit.credentials).toBe('include');
      expect((reqInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('csrf_push_radar_789');
    }

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);
  });
});

describe('ChinaMcpPresetGallery', () => {
  beforeEach(() => {
    clearCookies();
    document.cookie = 'XSRF-TOKEN=csrf_mcp_321; path=/';
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    vi.restoreAllMocks();
  });

  it('拉取魔搭 MCP 预设并支持一键导入我的 MCP 列表、派发事件与展开国产模型速览', async () => {
    const mutatedListener = vi.fn();
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/integrations/china-presets')) {
        return jsonResponse({
          mcp_presets: [
            {
              id: 'ms_amap',
              name: '高德地图行程 MCP',
              description: '查询通勤耗时与周边自习地点，辅助排期留出路途缓冲。',
              endpoint_url: 'https://mcp.api-inference.modelscope.cn/amap/sse',
              protocol: 'Streamable HTTP',
              category: '出行效率',
            },
            {
              id: 'ms_fetch',
              name: '魔搭中文网页抓取 MCP',
              description: '稳定解析国内技术文档与公开网页结构，便于随时沉淀笔记。',
              endpoint_url: 'https://mcp.api-inference.modelscope.cn/fetch/mcp',
              protocol: 'Streamable HTTP',
              category: '信息采集',
            },
          ],
          llm_providers: [
            {
              id: 'deepseek',
              name: 'DeepSeek',
              base_url: 'https://api.deepseek.com/v1',
              recommended_models: ['deepseek-chat', 'deepseek-reasoner'],
            },
          ],
        });
      }
      if (url.includes('/api/v1/integrations/mcp/servers')) {
        return jsonResponse(
          {
            server_id: 'srv_amap_1',
            name: '高德地图行程 MCP',
            endpoint_url: 'https://mcp.api-inference.modelscope.cn/amap/sse',
            last_status: 'CONNECTED',
            enabled: true,
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    const onServerImported = vi.fn();
    render(<ChinaMcpPresetGallery onServerImported={onServerImported} />);

    await waitFor(() => {
      expect(screen.getByTestId('mcp-preset-grid')).toBeTruthy();
    });

    expect(screen.getByText('高德地图行程 MCP')).toBeTruthy();
    expect(screen.getByText('魔搭中文网页抓取 MCP')).toBeTruthy();

    // 点击第一张卡片的一键导入
    const importButtons = screen.getAllByRole('button', { name: '一键导入我的 MCP 列表' });
    fireEvent.click(importButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '已加入我的列表' })).toBeTruthy();
    });

    expect(onServerImported).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId: 'srv_amap_1',
        name: '高德地图行程 MCP',
      }),
    );
    expect(mutatedListener).toHaveBeenCalledTimes(1);

    const postCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/integrations/mcp/servers'),
    );
    expect(postCall).toBeDefined();
    const postInit = postCall?.[1] as RequestInit;
    expect(postInit.credentials).toBe('include');
    expect((postInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('csrf_mcp_321');

    // 展开底部国产大模型速览条
    fireEvent.click(screen.getByRole('button', { name: /国产大模型兼容接口速览/ }));
    expect(screen.getByText('DeepSeek')).toBeTruthy();
    expect(screen.getByText('https://api.deepseek.com/v1')).toBeTruthy();

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, mutatedListener);
  });
});

describe('ChinaConnectorsHub 总装', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('渲染全部 4 个模块并支持双主题绑定与顶部分区切换', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ mcpPresets: [], llmProviders: [] }),
    );

    const { container } = render(<ChinaConnectorsHub goalId="goal_hub_1" theme="light" />);
    const rootSection = container.querySelector('section[data-theme="light"]');
    expect(rootSection).toBeTruthy();

    expect(screen.getByText('中国原生连接与投喂中心')).toBeTruthy();
    expect(screen.getByText('B站网课自动拆解')).toBeTruthy();
    expect(screen.getByText('网页文章与笔记剪藏')).toBeTruthy();
    expect(screen.getByText('手机与团队实时推送')).toBeTruthy();
    expect(screen.getByText('开发者学习与代码雷达')).toBeTruthy();
    expect(screen.getByText('魔搭 ModelScope MCP 预设商店')).toBeTruthy();

    // 切换到单模块分区：仅展示 B站课程导入
    fireEvent.click(screen.getByRole('tab', { name: 'B站网课导入' }));
    expect(screen.getByText('B站网课自动拆解')).toBeTruthy();
    expect(screen.queryByText('网页文章与笔记剪藏')).toBeNull();
  });
});
