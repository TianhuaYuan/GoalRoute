import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import * as echarts from 'echarts';

const echartsInstanceMock = {
  setOption: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
};

const rfFitViewMock = vi.fn();

vi.mock('echarts', () => ({
  init: vi.fn(() => echartsInstanceMock),
}));

vi.mock('canvas-confetti', () => ({
  default: vi.fn(() => Promise.resolve()),
}));

vi.mock('@xyflow/react', () => ({
  BackgroundVariant: { Dots: 'dots' },
  MarkerType: { ArrowClosed: 'arrowclosed' },
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  Handle: () => null,
  Background: () => <div data-testid="rf-background" />,
  Controls: () => <div data-testid="rf-controls" />,
  Panel: ({ children }: { children?: ReactNode }) => <div data-testid="rf-panel">{children}</div>,
  ReactFlow: ({
    nodes = [],
    edges = [],
    nodeTypes,
    onInit,
    onNodeClick,
    children,
  }: {
    nodes?: Array<{
      id: string;
      type?: string;
      position?: { x: number; y: number };
      data: Record<string, unknown>;
    }>;
    edges?: Array<{ id: string; label?: string }>;
    nodeTypes?: Record<string, (props: { id: string; data: Record<string, unknown> }) => ReactNode>;
    onInit?: (instance: { fitView: typeof rfFitViewMock }) => void;
    onNodeClick?: (event: unknown, node: { id: string }) => void;
    children?: ReactNode;
  }) => {
    useEffect(() => {
      onInit?.({ fitView: rfFitViewMock });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <div data-testid="rf-canvas" data-node-count={nodes.length} data-edge-count={edges.length}>
        {nodes.map((node) => {
          const Renderer = node.type && nodeTypes ? nodeTypes[node.type] : null;
          return (
            <div
              key={node.id}
              data-testid={`rf-node-${node.id}`}
              data-pos-x={node.position?.x ?? 0}
              data-pos-y={node.position?.y ?? 0}
              onClick={(e) => onNodeClick?.(e, node)}
            >
              {Renderer ? <Renderer id={node.id} data={node.data} /> : node.id}
            </div>
          );
        })}
        {edges.map((edge) => (
          <span key={edge.id} data-testid={`rf-edge-${edge.id}`}>
            {edge.label ?? edge.id}
          </span>
        ))}
        {children}
      </div>
    );
  },
}));

import {
  AgentHubPanel,
  CognitiveTwinPanel,
  DreamSkillsPanel,
  EpisodicMemoryGraph,
  McpConnectPanel,
  Sm2ReviewHub,
  TelemetryRadarInbox,
  WeChatAgentDrawer,
  deleteMemoryEvent,
  getCognitiveProfile,
  getMemoryGraph,
  getWeChatStatus,
  resetAgentHubDemoState,
  runPatrolNow,
  type MemoryNodeDto,
} from './index';
import { computeMemoryGraphLayout } from './EpisodicMemoryGraph';

function stubMatchMedia(reducedMotion = true) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function stubClipboard() {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', {
    writable: true,
    configurable: true,
    value: { writeText },
  });
  return writeText;
}

describe('agent-hub API fallback, 401 resilience & CSRF layer', () => {
  beforeEach(() => {
    resetAgentHubDemoState();
    stubMatchMedia(true);
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.xray;
  });

  it('smoothly falls back to stateful Chinese demo data on 404 / 401 / network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: 'Not Found' } }), { status: 404 }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: 'Authentication required' } }), {
            status: 401,
          }),
        ),
    );

    const res404 = await getCognitiveProfile();
    expect(res404.source).toBe('demo');
    expect(res404.data.optimismRatio).toBe(1.38);
    expect(res404.data.energyCurve24h).toHaveLength(24);
    expect(res404.notice).toContain('404');

    const res401 = await getMemoryGraph();
    expect(res401.source).toBe('demo');
    expect(res401.data.nodes.length).toBeGreaterThanOrEqual(5);
    expect(res401.notice).toContain('401');
  });

  it('normalizes sparse/nullable real backend payloads without crashing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        if (input.endsWith('/channels/wechat/status')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                mode: 'SIMULATOR',
                status: 'UNBOUND',
                displayName: null,
                qrUrl: null,
                lastActiveAt: null,
                recentMessages: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      }),
    );

    const res = await getWeChatStatus();
    expect(res.source).toBe('api');
    expect(res.data.displayName).toBe('GoalRoute 个人助手 · 微信通道');
    expect(res.data.recentMessages).toEqual([]);
  });

  it('attaches X-XSRF-TOKEN header on mutating API calls and handles 204 DELETE', async () => {
    document.cookie = 'XSRF-TOKEN=test-csrf-token-123';
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      if (input.endsWith('/memory/events/mem_1') && init?.method === 'DELETE') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (input.endsWith('/assistant/patrol/run') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ generatedAt: '2027-01-02T08:00:00Z', ranTick: true, items: [] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const delRes = await deleteMemoryEvent('mem_1');
    expect(delRes.source).toBe('api');
    expect(delRes.data.deletedId).toBe('mem_1');

    const patrolRes = await runPatrolNow();
    expect(patrolRes.source).toBe('api');
    expect(patrolRes.data.ranTick).toBe(true);

    const deleteHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(deleteHeaders['X-XSRF-TOKEN']).toBe('test-csrf-token-123');
  });
});

describe('EpisodicMemoryGraph anti-collision layout algorithm', () => {
  it('places mixed-category nodes with content-aware heights and zero bounding-box overlaps', () => {
    const sampleNodes: MemoryNodeDto[] = [
      {
        memoryId: 'm1',
        goalId: null,
        kind: 'HABIT',
        content: '上午九点至十一点半优先处理核心架构与求解器建模任务，减少会议打断',
        tags: ['精力窗', '编码'],
        confidence: 0.94,
        validFrom: '2027-01-01T00:00:00Z',
        validTo: null,
        recallCount: 12,
      },
      {
        memoryId: 'm2',
        goalId: null,
        kind: 'HABIT',
        content: '午后轻任务复盘',
        tags: ['节奏'],
        confidence: 0.85,
        validFrom: '2027-01-01T00:00:00Z',
        validTo: null,
        recallCount: 4,
      },
      {
        memoryId: 'm3',
        goalId: null,
        kind: 'PREFERENCE',
        content: '周末不排超长编码任务，只安排错题复盘与阅读',
        tags: ['排期偏好'],
        confidence: 0.89,
        validFrom: '2027-01-01T00:00:00Z',
        validTo: null,
        recallCount: 7,
      },
      {
        memoryId: 'm4',
        goalId: null,
        kind: 'LESSON',
        content: '单任务预估超过九十分钟时顺延率明显上升，必须拆分为 25 到 45 分钟可验收切片',
        tags: ['反拖延', '粒度拆解'],
        confidence: 0.91,
        validFrom: '2027-01-01T00:00:00Z',
        validTo: null,
        recallCount: 9,
      },
      {
        memoryId: 'm5',
        goalId: null,
        kind: 'FACT',
        content: '近三十天编程实战平均乐观系数为 1.44 倍',
        tags: ['工时校准'],
        confidence: 0.87,
        validFrom: '2027-01-01T00:00:00Z',
        validTo: null,
        recallCount: 6,
      },
      {
        memoryId: 'm6',
        goalId: null,
        kind: 'LESSON',
        content: '晚间适合代码评审与间隔复习',
        tags: ['复习'],
        confidence: 0.83,
        validFrom: '2027-01-01T00:00:00Z',
        validTo: null,
        recallCount: 5,
      },
      {
        memoryId: 'm7',
        goalId: null,
        kind: 'FACT',
        content: '系统设计文档平均需要额外 30% 校对时间',
        tags: ['写作'],
        confidence: 0.81,
        validFrom: '2027-01-01T00:00:00Z',
        validTo: null,
        recallCount: 3,
      },
    ];

    const boxes = Array.from(computeMemoryGraphLayout(sampleNodes).values());
    expect(boxes).toHaveLength(sampleNodes.length);

    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(40);
      expect(box.y).toBeGreaterThanOrEqual(32);
    }

    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlapsX = a.x < b.x + b.width + 16 && b.x < a.x + a.width + 16;
        const overlapsY = a.y < b.y + b.height + 16 && b.y < a.y + a.height + 16;
        expect(overlapsX && overlapsY).toBe(false);
      }
    }
  });
});

describe('AgentHubPanel (个人副脑) & all GoalRoute 3.0 modules', () => {
  beforeEach(() => {
    resetAgentHubDemoState();
    stubMatchMedia(true);
    vi.clearAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.classList.remove('light', 'dark');
    delete document.documentElement.dataset.xray;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 404 })),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.classList.remove('light', 'dark');
    delete document.documentElement.dataset.xray;
  });

  it('switches across all 5 human-language tabs in AgentHubPanel and supports legacy memory/review initialTab', async () => {
    const onCalibrationChange = vi.fn();
    const { rerender } = render(
      <AgentHubPanel onCalibrationChange={onCalibrationChange} />,
    );

    expect(screen.getByText('个人副脑')).toBeTruthy();
    // 默认落在「认知与复盘」->「精力与习惯」
    expect(await screen.findByText('精力节律与时间校准')).toBeTruthy();
    expect(screen.getByText('时间校准开启')).toBeTruthy();

    // 子切换到「记忆图谱」
    fireEvent.click(screen.getByRole('tab', { name: '记忆图谱' }));
    expect(await screen.findByText('我记住的习惯与偏好')).toBeTruthy();

    // 切换到「个人方法卡」
    const skillsTab = screen.getByRole('tab', { name: '个人方法卡' });
    fireEvent.click(skillsTab);
    expect(await screen.findByText('夜间复盘与明日晨报')).toBeTruthy();

    // 键盘右方向键切到「微信助手」
    fireEvent.keyDown(skillsTab, { key: 'ArrowRight' });
    expect(await screen.findByText('触发一次主动心跳推送')).toBeTruthy();

    // 切换到「外部进展与复习」-> 默认收件箱，再切子标签到「知识复习」
    fireEvent.click(screen.getByRole('tab', { name: '外部进展与复习' }));
    expect(
      await screen.findByText('外部进展收件箱 · 先确认再入账，不会偷偷改乱计划'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '知识复习' }));
    expect(await screen.findByText('知识复习 · 趁遗忘前巩固')).toBeTruthy();

    // 切换到「连接其他 AI」
    fireEvent.click(screen.getByRole('tab', { name: '连接其他 AI' }));
    expect(
      await screen.findByText('让其他 AI 助手也能读写你的目标与日程'),
    ).toBeTruthy();

    // 向下兼容旧 initialTab="memory" 与 "review"
    rerender(<AgentHubPanel initialTab="memory" />);
    expect(await screen.findByText('我记住的习惯与偏好')).toBeTruthy();

    rerender(<AgentHubPanel initialTab="review" />);
    expect(await screen.findByText('知识复习 · 趁遗忘前巩固')).toBeTruthy();
  });

  it('DreamSkillsPanel: runs star-orbit consolidation, toggles/edits/deletes skills, copies SKILL.md, and reveals X-Ray preview', async () => {
    const writeText = stubClipboard();
    const onSkillsChanged = vi.fn();
    render(<DreamSkillsPanel goalId="goal_python_8w" onSkillsChanged={onSkillsChanged} />);

    expect(await screen.findByText('我的个人方法卡')).toBeTruthy();
    const list = screen.getByRole('list', { name: '个人方法卡列表' });
    const initialCount = within(list).getAllByRole('listitem').length;
    expect(initialCount).toBeGreaterThanOrEqual(2);

    // 触发「立即做一次深度复盘」
    fireEvent.click(screen.getByRole('button', { name: /立即做一次深度复盘/ }));
    expect(await screen.findByText('明日晨报与最新习惯更新')).toBeTruthy();
    expect(screen.getByText(/整理记忆/)).toBeTruthy();
    expect(onSkillsChanged).toHaveBeenCalled();

    // 一键复制为 SKILL.md 给其他 AI 用
    const copyBtns = screen.getAllByRole('button', {
      name: /一键复制为 SKILL\.md 给其他 AI 用/,
    });
    fireEvent.click(copyBtns[0]);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(writeText.mock.calls[0]?.[0]).toContain('---');

    // 开关启用/停用第一张方法卡
    const switches = screen.getAllByRole('switch');
    const firstSwitch = switches[0];
    const beforeChecked = firstSwitch.getAttribute('aria-checked');
    fireEvent.click(firstSwitch);
    await waitFor(() => {
      expect(firstSwitch.getAttribute('aria-checked')).toBe(
        beforeChecked === 'true' ? 'false' : 'true',
      );
    });

    // 内联编辑第一张方法卡
    const editButtons = screen.getAllByRole('button', { name: /编辑方法卡/ });
    fireEvent.click(editButtons[0]);
    const titleInput = screen.getByLabelText('方法标题');
    fireEvent.change(titleInput, { target: { value: '自定义上午深度冲刺法' } });
    fireEvent.click(screen.getByRole('button', { name: /保存修改/ }));
    expect(await screen.findByText('自定义上午深度冲刺法')).toBeTruthy();

    // 开启 X-Ray 透视，核对 slug / skillId / 原始 SKILL.md 展开
    document.documentElement.dataset.xray = 'true';
    expect(await screen.findAllByText(/slug=/)).toBeTruthy();
    expect(screen.getAllByText(/skillId=/).length).toBeGreaterThanOrEqual(1);

    // 删除该卡片
    const deleteBtn = screen.getByRole('button', {
      name: '删除方法卡：自定义上午深度冲刺法',
    });
    fireEvent.click(deleteBtn);
    await waitFor(() => {
      expect(screen.queryByText('自定义上午深度冲刺法')).toBeNull();
    });
  });

  it('McpConnectPanel: lists 5 capabilities, switches & copies client JSON configs, simulates live MCP call, and shows X-Ray JSON-RPC & A2A card', async () => {
    const writeText = stubClipboard();
    render(<McpConnectPanel goalId="goal_python_8w" />);

    expect(
      await screen.findByText('让其他 AI 助手也能读写你的目标与日程'),
    ).toBeTruthy();

    // 核对 5 个开放能力与只读/安全提案徽章
    const capList = screen.getByRole('list', { name: 'GoalRoute 开放能力列表' });
    expect(within(capList).getAllByRole('listitem')).toHaveLength(5);
    expect(within(capList).getByText('查看今日聚焦')).toBeTruthy();
    expect(within(capList).getByText('读取个人时间画像')).toBeTruthy();
    expect(within(capList).getByText('查看风险提醒')).toBeTruthy();
    expect(within(capList).getByText('沙盘推演重排')).toBeTruthy();
    expect(within(capList).getByText('拆解 5 分钟微步')).toBeTruthy();
    expect(within(capList).getAllByText('只读查询')).toHaveLength(3);
    expect(within(capList).getAllByText('安全提案 · 先审后写')).toHaveLength(2);

    // 切换客户端并一键复制配置 JSON
    fireEvent.click(screen.getByRole('tab', { name: 'Claude Desktop' }));
    expect(screen.getByText('claude_desktop_config.json')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'OpenClaw' }));
    expect(screen.getByText('openclaw.mcp.json')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /一键复制配置/ }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(screen.getByText('已复制配置')).toBeTruthy();
    });
    expect(writeText.mock.calls[0]?.[0]).toContain('/mcp');

    // 现场模拟外部 AI 发起一次 MCP 调用（选「沙盘推演重排」）
    fireEvent.click(screen.getByRole('radio', { name: '沙盘推演重排' }));
    fireEvent.click(
      screen.getByRole('button', { name: /现场模拟外部 AI 发起一次 MCP 调用/ }),
    );
    expect(await screen.findByText('调用成功')).toBeTruthy();
    expect(screen.getByText(/耗时 \d+ ms/)).toBeTruthy();
    expect(screen.getAllByText(/prop_mcp_sim_/).length).toBeGreaterThanOrEqual(1);

    // 默认态不显示 X-Ray 原始帧面板，开启 data-xray="true" 后立即展示 JSON-RPC 2.0 & A2A 卡片
    expect(screen.queryByTestId('mcp-xray-panel')).toBeNull();
    document.documentElement.dataset.xray = 'true';
    const xrayPanel = await screen.findByTestId('mcp-xray-panel');
    expect(within(xrayPanel).getAllByText(/JSON-RPC 2\.0/).length).toBeGreaterThanOrEqual(1);
    expect(within(xrayPanel).getByText(/\.well-known\/agent\.json/)).toBeTruthy();
    expect(within(xrayPanel).getByText(/"protocol": "a2a\/1\.0"/)).toBeTruthy();
  });

  it('CognitiveTwinPanel: renders ECharts energy curve, re-renders on theme switch, triggers friction break, patrols, and shows X-Ray EWMA params', async () => {
    const onCalibrationChange = vi.fn();
    const onSuggestedAction = vi.fn();
    const { unmount } = render(
      <CognitiveTwinPanel
        goalId="goal_python_8w"
        onCalibrationChange={onCalibrationChange}
        onSuggestedAction={onSuggestedAction}
      />,
    );

    expect(await screen.findByText('1.38x')).toBeTruthy();
    expect(screen.getByText('78%')).toBeTruthy();
    expect(screen.getByText('62%')).toBeTruthy();
    expect(screen.getByText('09:00-11:30')).toBeTruthy();
    expect(screen.getByText('19:30-21:30')).toBeTruthy();

    await waitFor(() => {
      expect(echarts.init).toHaveBeenCalledTimes(1);
      expect(echartsInstanceMock.setOption).toHaveBeenCalled();
    });

    // 切换到 Alabaster 浅色主题 -> 验证 ECharts 响应重绘
    document.documentElement.setAttribute('data-theme', 'light');
    await waitFor(() => {
      expect(echarts.init).toHaveBeenCalledTimes(2);
    });

    const energyTable = screen.getByRole('table', { name: '24 小时个人精力曲线数据表' });
    expect(within(energyTable).getAllByRole('row').length).toBeGreaterThanOrEqual(24);

    // 切换自动校准开关
    const calibrationSwitch = screen.getByRole('switch', { name: '自动校准开关' });
    expect(calibrationSwitch.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(calibrationSwitch);
    expect(calibrationSwitch.getAttribute('aria-checked')).toBe('false');
    expect(onCalibrationChange).toHaveBeenCalledWith(false);

    // 高摩擦大任务 -> 拆成 5 分钟微步
    const breakButtons = screen.getAllByRole('button', { name: /拆成 5 分钟微步/ });
    fireEvent.click(breakButtons[0]);
    expect(await screen.findByText(/打开对应源码文件并写出 3 个空函数签名/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /同步至规划流审阅/ }));
    expect(onSuggestedAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'friction_break',
        taskId: 'task_closure_refactor',
      }),
    );

    // 主动巡检 + 忽略一条提醒
    expect(screen.getByText('待处理 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /立刻巡检/ }));
    expect(await screen.findByText('「技术英语精读与表达」已连续 5 天无执行记录')).toBeTruthy();
    expect(screen.getByText('待处理 4')).toBeTruthy();

    const dismissBtn = screen.getByRole('button', {
      name: /忽略告警：本周多目标总负荷达到容量 118%/,
    });
    fireEvent.click(dismissBtn);
    await waitFor(() => {
      expect(screen.queryByText('本周多目标总负荷达到容量 118%')).toBeNull();
    });
    expect(screen.getByText('待处理 3')).toBeTruthy();

    // X-Ray 透视 EWMA 底层参数
    document.documentElement.dataset.xray = 'true';
    expect(await screen.findByText('EWMA 引擎参数透视')).toBeTruthy();
    expect(screen.getByText('sampleCount=18')).toBeTruthy();

    unmount();
    expect(echartsInstanceMock.dispose).toHaveBeenCalled();
  });

  it('CognitiveTwinPanel: honestly handles 0-sample fresh accounts without hallucinating 1.38x', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        if (input.includes('/assistant/cognitive-profile')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                sampleCount: 0,
                confidence: 'low',
                optimismRatio: 1,
                completionRate30d: 0,
                deferralRateOver90m: 0,
                byCategory: [],
                energyCurve24h: [],
                goldenWindows: [],
                frictionCandidates: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (input.includes('/assistant/patrol/alerts')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                generatedAt: '2027-01-02T09:00:00Z',
                ranTick: true,
                items: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      }),
    );

    render(<CognitiveTwinPanel />);

    expect(
      await screen.findByText(
        '还没有足够的历史记录 · 完成几次任务后，我会帮你自动校准时间预估',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('1.38x')).toBeNull();
    expect(screen.queryByText(/偏乐观 38%/)).toBeNull();
  });

  it('EpisodicMemoryGraph: creates a constraint memory, auto-fits view, shows X-Ray node telemetry, and physically dissolves & forgets a memory', async () => {
    const onMemoryForgotten = vi.fn();
    render(
      <EpisodicMemoryGraph
        goalId="goal_python_8w"
        onMemoryForgotten={onMemoryForgotten}
      />,
    );

    expect(await screen.findByText('我记住的习惯与偏好')).toBeTruthy();
    expect(screen.getByTestId('rf-canvas').getAttribute('data-node-count')).toBe('5');

    fireEvent.click(screen.getByRole('button', { name: /新增约束记忆/ }));
    const createForm = screen.getByRole('form', { name: '新增约束记忆表单' });
    fireEvent.click(within(createForm).getByRole('button', { name: '偏好' }));
    fireEvent.change(screen.getByLabelText('记忆内容'), {
      target: { value: '周五晚间不安排高强度联调，优先整理复盘笔记' },
    });
    fireEvent.change(screen.getByLabelText(/关联标签/), {
      target: { value: '排期偏好, 复盘' },
    });
    fireEvent.click(screen.getByRole('button', { name: /写入记忆图谱/ }));

    expect(
      (await screen.findAllByText('周五晚间不安排高强度联调，优先整理复盘笔记')).length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('rf-canvas').getAttribute('data-node-count')).toBe('6');

    // X-Ray 透视 memoryId 与 driftRate
    document.documentElement.dataset.xray = 'true';
    expect(await screen.findByText(/memoryId=mem_custom_/)).toBeTruthy();
    expect(screen.getByText(/driftRate=/)).toBeTruthy();

    await waitFor(() => {
      expect(rfFitViewMock).toHaveBeenCalled();
    });
    expect(screen.queryByTestId('rf-panel')).toBeNull();
    const fitBtn = screen.getByRole('button', { name: '自适应居中图谱视图' });
    const callsBefore = rfFitViewMock.mock.calls.length;
    fireEvent.click(fitBtn);
    expect(rfFitViewMock.mock.calls.length).toBeGreaterThan(callsBefore);

    // 遗忘这条记忆
    fireEvent.click(screen.getByRole('button', { name: /遗忘这条记忆/ }));
    await waitFor(() => {
      expect(onMemoryForgotten).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('rf-canvas').getAttribute('data-node-count')).toBe('5');
      expect(screen.queryAllByText('周五晚间不安排高强度联调，优先整理复盘笔记')).toHaveLength(0);
    });
    expect(screen.getByText(/本次已彻底抹除 1 条/)).toBeTruthy();
  });

  it('WeChatAgentDrawer: displays warm welcome bubble on empty API history, dispatches proactive heartbeat push, and runs 1-click 3-step demo', async () => {
    // 1. 新账号空消息场景 -> 依然有温暖引导欢迎气泡（绝不出现空黑窗）
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        if (input.endsWith('/channels/wechat/status')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                mode: 'SIMULATOR',
                status: 'BOUND',
                displayName: 'GoalRoute 微信助手',
                qrUrl: null,
                lastActiveAt: null,
                recentMessages: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      }),
    );

    const onProposalConfirmed = vi.fn();
    render(
      <WeChatAgentDrawer
        goalId="goal_python_8w"
        onProposalConfirmed={onProposalConfirmed}
      />,
    );

    expect(await screen.findByText('助手欢迎指引')).toBeTruthy();
    expect(
      screen.getByText(/你好，我是你的 GoalRoute 微信助手/),
    ).toBeTruthy();

    // 2. 点击「触发一次主动心跳推送」-> 立即弹出带「主动提醒」标识的微信气泡
    fireEvent.click(
      screen.getByRole('button', { name: /触发一次主动心跳推送/ }),
    );
    expect(await screen.findByText('主动提醒')).toBeTruthy();
    expect(screen.getByText(/条待留意风险/)).toBeTruthy();
    expect(screen.getByText('主动巡检 · 一键平滑排期建议')).toBeTruthy();

    // 3. 点击「一键演示：发指令 → 收审批卡 → 点确认执行落库」走完 3 步闭环
    fireEvent.click(
      screen.getByRole('button', {
        name: /一键演示：发指令 → 收审批卡 → 点确认执行落库/,
      }),
    );

    await waitFor(() => {
      expect(onProposalConfirmed).toHaveBeenCalledTimes(1);
      expect(screen.getByText('排期顺延与周负荷再平衡提案')).toBeTruthy();
      expect(screen.getAllByText('已确认落库').length).toBeGreaterThanOrEqual(1);
    });

    const stepList = screen.getByRole('list', { name: '一键演示 3 步闭环状态' });
    expect(stepList.querySelectorAll('[data-step-state="done"]').length).toBe(3);

    // 演示结束后依然可以手动发消息
    const input = screen.getByLabelText('微信模拟消息输入框');
    fireEvent.change(input, { target: { value: '看看本周进度' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText(/本周快到期清单/)).toBeTruthy();
  });

  it('WeChatAgentDrawer: switches iLink QR with pure-white plate & Simulator mode and completes manual confirm loop', async () => {
    const onProposalConfirmed = vi.fn();
    render(
      <WeChatAgentDrawer
        goalId="goal_python_8w"
        onProposalConfirmed={onProposalConfirmed}
      />,
    );

    expect(await screen.findByText('已绑定在线')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /真实微信 iLink 扫码绑定/ }));
    const qrSvg = await screen.findByRole('img', { name: '微信 iLink 扫码绑定二维码' });
    expect(qrSvg).toBeTruthy();
    expect(qrSvg.querySelector('rect[fill="#FFFFFF"]')).toBeTruthy();
    expect(qrSvg.querySelector('rect[fill="#111827"]')).toBeTruthy();
    expect(screen.getByText(/有效期 03:00|有效期 02:59/)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /离线高保真微信模拟器/ }));
    expect(await screen.findByText('已绑定在线')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: '今天只学了30分钟，把后面两天顺延' }),
    );
    expect(await screen.findByText('排期顺延与周负荷再平衡提案')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /回复「确认执行」/ }));
    await waitFor(() => {
      expect(onProposalConfirmed).toHaveBeenCalledTimes(1);
      expect(screen.getAllByText('已确认落库').length).toBeGreaterThanOrEqual(1);
    });
    expect(onProposalConfirmed.mock.calls[0]?.[0]).toMatch(/^prop_wx_/);
  });

  it('TelemetryRadarInbox: merges controls into a single bar, uses human copy with X-Ray GRTP-v1 reveal, simulates/confirms/dismisses & refreshes live API', async () => {
    const onLogConfirmed = vi.fn();
    render(
      <TelemetryRadarInbox
        goalId="goal_python_8w"
        onLogConfirmed={onLogConfirmed}
      />,
    );

    expect(
      await screen.findByText('外部进展收件箱 · 先确认再入账，不会偷偷改乱计划'),
    ).toBeTruthy();
    expect(screen.queryByTestId('telemetry-xray-bar')).toBeNull();
    expect(screen.getByTestId('telemetry-single-control-bar')).toBeTruthy();
    expect(await screen.findByText('GitHub Push · feat: 补齐异步任务调度单测')).toBeTruthy();

    // 在单行控制条中切到 LeetCode 并点「模拟收到 LeetCode 进展」
    const controlBar = screen.getByTestId('telemetry-single-control-bar');
    fireEvent.click(within(controlBar).getByRole('button', { name: /LeetCode/ }));
    fireEvent.click(
      within(controlBar).getByRole('button', { name: /模拟收到 LeetCode 进展/ }),
    );
    expect(await screen.findByText('LeetCode AC · #207 课程表（拓扑排序）')).toBeTruthy();

    // 微调投入时长后确认入账
    const minutesInput = screen.getByLabelText(
      'LeetCode AC · #207 课程表（拓扑排序） 投入时长（分钟）',
    );
    fireEvent.change(minutesInput, { target: { value: '42' } });
    fireEvent.click(screen.getAllByRole('button', { name: '确认入账' })[0]);

    await waitFor(() => {
      expect(onLogConfirmed).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('LeetCode AC · #207 课程表（拓扑排序）')).toBeNull();
    });

    // 切回「全部」忽略一条记录
    fireEvent.click(within(controlBar).getByRole('button', { name: '全部' }));
    fireEvent.click(screen.getAllByRole('button', { name: '忽略' })[0]);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /已处理 \(2\)/ })).toBeTruthy();
    });

    // 开启 X-Ray 透视 -> 呈现 GRTP-v1 安全暂存隔离参数
    document.documentElement.dataset.xray = 'true';
    const xrayBar = await screen.findByTestId('telemetry-xray-bar');
    expect(within(xrayBar).getByText(/GRTP-v1/)).toBeTruthy();

    // 切到「已处理」队列检查 42 分钟与状态
    fireEvent.click(screen.getByRole('tab', { name: /已处理 \(2\)/ }));
    expect(await screen.findByText('42 分钟')).toBeTruthy();
    expect(screen.getByText('已确认入账')).toBeTruthy();

    // 真实后端恢复刷新
    const liveFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            {
              recordId: 'tel_live_99',
              source: 'github',
              goalId: 'goal_python_8w',
              taskId: null,
              title: 'Live GitHub Commit · 实盘同步验证',
              summary: '实时接口返回暂存记录',
              observedMinutes: 30,
              status: 'PENDING',
              createdAt: '2027-01-02T09:00:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', liveFetch);

    fireEvent.click(screen.getByRole('button', { name: '刷新暂存箱' }));
    expect(await screen.findByText('实时接口')).toBeTruthy();
    expect(liveFetch).toHaveBeenCalledWith(
      expect.stringContaining('/telemetry/pending?status=ALL'),
      expect.any(Object),
    );
    fireEvent.click(screen.getByRole('tab', { name: /待确认 \(1\)/ }));
    expect(await screen.findByText('Live GitHub Commit · 实盘同步验证')).toBeTruthy();
  });

  it('Sm2ReviewHub: hides SM-2/EF jargon by default, reveals params on data-xray="true", flips/grades/creates/completes & refreshes live API', async () => {
    render(<Sm2ReviewHub goalId="goal_python_8w" />);

    expect(await screen.findByText('知识复习 · 趁遗忘前巩固')).toBeTruthy();
    expect(
      screen.getByText('Python 闭包捕获循环变量的延迟绑定陷阱是什么？如何修复？'),
    ).toBeTruthy();
    expect(screen.getByText('第 1 / 3 张')).toBeTruthy();
    expect(screen.queryByTestId('sm2-xray-bar')).toBeNull();
    expect(screen.queryByText(/EF 难度因子/)).toBeNull();

    // 开启 X-Ray 透视 -> 浮现 SM-2 EF / intervalDays / repetitions 参数
    document.documentElement.dataset.xray = 'true';
    const xrayBar = await screen.findByTestId('sm2-xray-bar');
    expect(within(xrayBar).getByText(/EF=2\.50/)).toBeTruthy();
    expect(within(xrayBar).getByText(/intervalDays=1/)).toBeTruthy();
    expect(within(xrayBar).getByText(/repetitions=1/)).toBeTruthy();

    // 未翻卡前 0-5 评分按钮处于禁用态
    const grade5BeforeFlip = screen.getByRole('button', { name: /5 轻松/ });
    expect((grade5BeforeFlip as HTMLButtonElement).disabled).toBe(true);

    // 翻卡并打 5 分
    fireEvent.click(screen.getByRole('button', { name: /翻转查看答案/ }));
    expect(await screen.findByText(/闭包捕获的是变量引用而非定义瞬间的值/)).toBeTruthy();

    const grade5AfterFlip = screen.getByRole('button', { name: /5 轻松/ });
    expect((grade5AfterFlip as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(grade5AfterFlip);

    expect(await screen.findByText(/间隔已更新：1 天 → 6 天/)).toBeTruthy();
    expect(screen.getByText(/EF 2\.50 → 2\.60/)).toBeTruthy();
    expect(screen.getByText('第 2 / 3 张')).toBeTruthy();

    // 内联新增复习卡
    fireEvent.click(screen.getByRole('button', { name: /新增复习卡/ }));
    fireEvent.change(screen.getByLabelText('正面问题'), {
      target: { value: '外部进展为什么先暂存再确认入账？' },
    });
    fireEvent.change(screen.getByLabelText('背面答案解析'), {
      target: { value: '避免外部噪声记录直接改乱现有日程与学习统计。' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存复习卡/ }));

    expect(await screen.findByText('第 2 / 4 张')).toBeTruthy();

    // 完成剩余 3 张卡片
    for (let step = 0; step < 3; step += 1) {
      const flipBtn = await screen.findByRole('button', { name: /翻转查看答案/ });
      fireEvent.click(flipBtn);
      await waitFor(() => {
        const btn = screen.getByRole('button', { name: /4 良好/ }) as HTMLButtonElement;
        expect(btn.disabled).toBe(false);
      });
      fireEvent.click(screen.getByRole('button', { name: /4 良好/ }));
    }

    expect(await screen.findByText('今日到期复习全部完成')).toBeTruthy();
    expect(screen.getByText(/已完成 4 \/ 4 张 · 100%/)).toBeTruthy();

    // 真实后端恢复并手动刷新
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            dueCount: 1,
            items: [
              {
                cardId: 'card_live_1',
                goalId: 'goal_python_8w',
                taskId: null,
                front: '实时接口复习卡：什么是幂等键？',
                back: '保证重复提交仅执行一次写操作。',
                easinessFactor: 2.5,
                intervalDays: 1,
                repetitions: 0,
                dueDate: '2027-01-02',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '刷新到期复习卡' }));
    expect(await screen.findByText('实时接口')).toBeTruthy();
    expect(await screen.findByText('实时接口复习卡：什么是幂等键？')).toBeTruthy();
  });
});
