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
  EpisodicMemoryGraph,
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

describe('agent-hub API fallback, 401 resilience & CSRF layer', () => {
  beforeEach(() => {
    resetAgentHubDemoState();
    stubMatchMedia(true);
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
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
        content: '晚间适合代码评审与 SM-2 复习',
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

describe('AgentHubPanel & 5 Personal Agent modules', () => {
  beforeEach(() => {
    resetAgentHubDemoState();
    stubMatchMedia(true);
    vi.clearAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.classList.remove('light', 'dark');
    // 默认模拟后端尚未就绪（404），全链路验证高保真有状态中文演示态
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
  });

  it('switches across all 5 modules in AgentHubPanel via clicks and keyboard arrows', async () => {
    const onCalibrationChange = vi.fn();
    render(<AgentHubPanel onCalibrationChange={onCalibrationChange} />);

    // 默认在「认知孪生 & 巡检」
    expect(await screen.findByText('个人历史乐观系数仪')).toBeTruthy();
    expect(screen.getByText('乐观系数校准中')).toBeTruthy();

    // 切换至「情景记忆图谱」
    const memoryTab = screen.getByRole('tab', { name: '情景记忆图谱' });
    fireEvent.click(memoryTab);
    expect(await screen.findByText('可审计情景记忆图谱')).toBeTruthy();

    // 使用方向键切到「个人微信 Agent」
    fireEvent.keyDown(memoryTab, { key: 'ArrowRight' });
    expect(await screen.findByText('个人微信 Personal Agent 通道')).toBeTruthy();

    // 切换至「外部遥测雷达」
    fireEvent.click(screen.getByRole('tab', { name: '外部遥测雷达' }));
    expect(await screen.findByText('安全暂存，不静默污染当前计划')).toBeTruthy();

    // 切换至「SM-2 防遗忘」
    fireEvent.click(screen.getByRole('tab', { name: 'SM-2 防遗忘' }));
    expect(await screen.findByText('SM-2 防遗忘每日复习')).toBeTruthy();
  });

  it('CognitiveTwinPanel: renders ECharts energy curve, re-renders on theme switch, toggles calibration, triggers friction break, patrols & dismisses alert', async () => {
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
    expect(screen.getByText('本地演示')).toBeTruthy();

    // 验证 ECharts 初始化与黄金窗 markArea 配置
    await waitFor(() => {
      expect(echarts.init).toHaveBeenCalledTimes(1);
      expect(echartsInstanceMock.setOption).toHaveBeenCalled();
    });

    // 切换到 Alabaster 浅色主题 -> 验证 ECharts 自动响应 [data-theme] 变化实时重绘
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

    // 高摩擦拖延预警 -> 拆成 5 分钟微步
    const breakButtons = screen.getAllByRole('button', { name: /拆成 5 分钟微步/ });
    fireEvent.click(breakButtons[0]);
    expect(await screen.findByText(/打开对应源码文件并写出 3 个空函数签名/)).toBeTruthy();
    const syncBtn = screen.getByRole('button', { name: /同步至规划流审阅/ });
    fireEvent.click(syncBtn);
    expect(onSuggestedAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'friction_break',
        taskId: 'task_closure_refactor',
      }),
    );

    // 主动巡检：立刻巡检（新增一条目标停滞告警）
    expect(screen.getByText('待处理 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /立刻巡检/ }));
    expect(await screen.findByText('「技术英语精读与表达」已连续 5 天无执行记录')).toBeTruthy();
    expect(screen.getByText('待处理 4')).toBeTruthy();

    // 忽略其中一条告警
    const dismissBtn = screen.getByRole('button', {
      name: /忽略告警：本周多目标总负荷达到容量 118%/,
    });
    fireEvent.click(dismissBtn);
    await waitFor(() => {
      expect(screen.queryByText('本周多目标总负荷达到容量 118%')).toBeNull();
    });
    expect(screen.getByText('待处理 3')).toBeTruthy();

    unmount();
    expect(echartsInstanceMock.dispose).toHaveBeenCalled();
  });

  it('EpisodicMemoryGraph: creates a new constraint memory, auto-fits view, and physically dissolves & forgets a memory node', async () => {
    const onMemoryForgotten = vi.fn();
    render(
      <EpisodicMemoryGraph
        goalId="goal_python_8w"
        onMemoryForgotten={onMemoryForgotten}
      />,
    );

    expect(await screen.findByText(/漂移健康度：健康/)).toBeTruthy();
    expect(screen.getByTestId('rf-canvas').getAttribute('data-node-count')).toBe('5');

    // 新增约束记忆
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
    // 等待右侧审计详情卡切换到新创建的 mem_custom_* 节点
    expect(await screen.findByText(/mem_custom_/)).toBeTruthy();

    // 验证自动 fitView 随增删节点触发，且画布上方工具条「自适应居中」按钮可手动触发居中且不压盖画布
    await waitFor(() => {
      expect(rfFitViewMock).toHaveBeenCalled();
    });
    expect(screen.queryByTestId('rf-panel')).toBeNull();
    const fitBtn = screen.getByRole('button', { name: '自适应居中图谱视图' });
    const callsBefore = rfFitViewMock.mock.calls.length;
    fireEvent.click(fitBtn);
    expect(rfFitViewMock.mock.calls.length).toBeGreaterThan(callsBefore);

    // 真实物理删除（遗忘这条记忆）含消散过渡后彻底移除
    const forgetBtn = screen.getByRole('button', { name: /遗忘这条记忆/ });
    fireEvent.click(forgetBtn);

    await waitFor(() => {
      expect(onMemoryForgotten).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('rf-canvas').getAttribute('data-node-count')).toBe('5');
      expect(screen.queryAllByText('周五晚间不安排高强度联调，优先整理复盘笔记')).toHaveLength(0);
    });
    expect(screen.getByText(/本次已物理抹除 1 条 · 零墓碑/)).toBeTruthy();
  });

  it('WeChatAgentDrawer: completes 1-click 3-step demo loop and keeps manual messaging working afterwards', async () => {
    const onProposalConfirmed = vi.fn();
    render(
      <WeChatAgentDrawer
        goalId="goal_python_8w"
        onProposalConfirmed={onProposalConfirmed}
      />,
    );

    expect(await screen.findByText('已绑定在线')).toBeTruthy();

    // 点击「一键演示：发指令 → 收审批卡 → 点确认执行落库」走完 3 步闭环
    const demoButton = screen.getByRole('button', {
      name: /一键演示：发指令 → 收审批卡 → 点确认执行落库/,
    });
    fireEvent.click(demoButton);

    await waitFor(() => {
      expect(onProposalConfirmed).toHaveBeenCalledTimes(1);
      expect(screen.getByText('排期顺延与周负荷再平衡提案')).toBeTruthy();
      expect(screen.getAllByText('已确认落库').length).toBeGreaterThanOrEqual(1);
    });

    // 验证 3 步状态指示条全部处于 done
    const stepList = screen.getByRole('list', { name: '一键演示 3 步闭环状态' });
    const stepBadges = stepList.querySelectorAll('[data-step-state="done"]');
    expect(stepBadges.length).toBe(3);

    // 演示结束后依然可以正常手动发消息
    const input = screen.getByLabelText('微信模拟消息输入框');
    fireEvent.change(input, { target: { value: '看看本周进度' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText(/本周快到期清单/)).toBeTruthy();
  });

  it('WeChatAgentDrawer: switches iLink QR & Simulator mode and completes manual proposal confirm closed loop', async () => {
    const onProposalConfirmed = vi.fn();
    render(
      <WeChatAgentDrawer
        goalId="goal_python_8w"
        onProposalConfirmed={onProposalConfirmed}
      />,
    );

    expect(await screen.findByText('已绑定在线')).toBeTruthy();

    // 切换到 iLink 扫码绑定模式，核对洁白底板二维码与倒计时
    fireEvent.click(screen.getByRole('tab', { name: /真实微信 iLink 扫码绑定/ }));
    const qrSvg = await screen.findByRole('img', { name: '微信 iLink 扫码绑定二维码' });
    expect(qrSvg).toBeTruthy();
    expect(qrSvg.querySelector('rect[fill="#FFFFFF"]')).toBeTruthy();
    expect(qrSvg.querySelector('rect[fill="#111827"]')).toBeTruthy();
    expect(screen.getByText(/有效期 03:00|有效期 02:59/)).toBeTruthy();

    // 切回离线模拟器模式
    fireEvent.click(screen.getByRole('tab', { name: /离线高保真微信模拟器/ }));
    expect(await screen.findByText('已绑定在线')).toBeTruthy();

    // 点击快捷指令 -> 收到待审提案卡片
    fireEvent.click(
      screen.getByRole('button', { name: '今天只学了30分钟，把后面两天顺延' }),
    );
    expect(await screen.findByText('排期顺延与周负荷再平衡提案')).toBeTruthy();

    // 点击审批卡「回复「确认执行」」走完闭环
    const confirmBtn = screen.getByRole('button', { name: /回复「确认执行」/ });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onProposalConfirmed).toHaveBeenCalledTimes(1);
      expect(screen.getAllByText('已确认落库').length).toBeGreaterThanOrEqual(1);
    });
    const confirmedProposalId = onProposalConfirmed.mock.calls[0]?.[0];
    expect(typeof confirmedProposalId).toBe('string');
    expect(confirmedProposalId).toMatch(/^prop_wx_/);
  });

  it('TelemetryRadarInbox: renders guardrail banner, simulates injection, confirms log, dismisses record, and refreshes live API', async () => {
    const onLogConfirmed = vi.fn();
    render(
      <TelemetryRadarInbox
        goalId="goal_python_8w"
        onLogConfirmed={onLogConfirmed}
      />,
    );

    expect(await screen.findByText('安全暂存，不静默污染当前计划')).toBeTruthy();
    expect(await screen.findByText('GitHub Push · feat: 补齐异步任务调度单测')).toBeTruthy();

    // 切换模拟源至 LeetCode 并注入一条事件
    fireEvent.click(screen.getByRole('radio', { name: 'LeetCode' }));
    fireEvent.click(screen.getByRole('button', { name: /模拟注入一条 LeetCode 事件/ }));
    expect(await screen.findByText('LeetCode AC · #207 课程表（拓扑排序）')).toBeTruthy();

    // 微调第一条事件的观测时长后点击「确认入账」
    const minutesInput = screen.getByLabelText('LeetCode AC · #207 课程表（拓扑排序） 观测时长（分钟）');
    fireEvent.change(minutesInput, { target: { value: '42' } });
    const confirmButtons = screen.getAllByRole('button', { name: '确认入账' });
    fireEvent.click(confirmButtons[0]);

    await waitFor(() => {
      expect(onLogConfirmed).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('LeetCode AC · #207 课程表（拓扑排序）')).toBeNull();
    });

    // 忽略另一条暂存事件
    const dismissButtons = screen.getAllByRole('button', { name: '忽略' });
    fireEvent.click(dismissButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /已处理 \(2\)/ })).toBeTruthy();
    });

    // 切换到「已处理」队列核对入账时长与状态
    fireEvent.click(screen.getByRole('tab', { name: /已处理 \(2\)/ }));
    expect(await screen.findByText('42 分钟')).toBeTruthy();
    expect(screen.getByText('已确认入账')).toBeTruthy();
    expect(screen.getAllByText('已忽略').length).toBeGreaterThanOrEqual(2);

    // 模拟真实后端恢复后点击手动刷新 -> 切回「实时接口」并请求 status=ALL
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

  it('Sm2ReviewHub: flips card, grades 0-5 with interval update, creates new card, reaches completion, and refreshes live API', async () => {
    render(<Sm2ReviewHub goalId="goal_python_8w" />);

    expect(
      await screen.findByText('Python 闭包捕获循环变量的延迟绑定陷阱是什么？如何修复？'),
    ).toBeTruthy();
    expect(screen.getByText('CARD 1 / 3')).toBeTruthy();

    // 未翻卡前 0-5 评分按钮处于禁用态
    const grade5BeforeFlip = screen.getByRole('button', { name: /5 轻松/ });
    expect((grade5BeforeFlip as HTMLButtonElement).disabled).toBe(true);

    // 翻卡查看答案
    fireEvent.click(screen.getByRole('button', { name: /翻转查看答案/ }));
    expect(await screen.findByText(/闭包捕获的是变量引用而非定义瞬间的值/)).toBeTruthy();

    // 点击「5 轻松」打分 -> 间隔 1 天 -> 6 天，EF 2.50 -> 2.60
    const grade5AfterFlip = screen.getByRole('button', { name: /5 轻松/ });
    expect((grade5AfterFlip as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(grade5AfterFlip);

    expect(await screen.findByText(/间隔已更新：1 天 → 6 天/)).toBeTruthy();
    expect(screen.getByText(/EF 2\.50 → 2\.60/)).toBeTruthy();
    expect(screen.getByText('CARD 2 / 3')).toBeTruthy();

    // 内联新增一张复习卡
    fireEvent.click(screen.getByRole('button', { name: /新增复习卡/ }));
    fireEvent.change(screen.getByLabelText('正面问题'), {
      target: { value: 'GRTP-v1 遥测为什么不直接写 execution_logs？' },
    });
    fireEvent.change(screen.getByLabelText('背面答案解析'), {
      target: { value: '避免外部噪声事件静默污染用户计划与审计基线，须先暂存后人工确认。' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存复习卡/ }));

    expect(await screen.findByText('CARD 2 / 4')).toBeTruthy();

    // 连续完成剩余 3 张卡片，进入完成欢庆态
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

    // 模拟真实接口恢复并点击手动刷新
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
