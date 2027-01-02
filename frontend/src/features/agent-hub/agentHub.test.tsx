import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import * as echarts from 'echarts';

const echartsInstanceMock = {
  setOption: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
};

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
    onNodeClick,
    children,
  }: {
    nodes?: Array<{ id: string; type?: string; data: Record<string, unknown> }>;
    edges?: Array<{ id: string; label?: string }>;
    nodeTypes?: Record<string, (props: { id: string; data: Record<string, unknown> }) => ReactNode>;
    onNodeClick?: (event: unknown, node: { id: string }) => void;
    children?: ReactNode;
  }) => (
    <div data-testid="rf-canvas" data-node-count={nodes.length} data-edge-count={edges.length}>
      {nodes.map((node) => {
        const Renderer = node.type && nodeTypes ? nodeTypes[node.type] : null;
        return (
          <div
            key={node.id}
            data-testid={`rf-node-${node.id}`}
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
  ),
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
  resetAgentHubDemoState,
  runPatrolNow,
} from './index';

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

describe('agent-hub API fallback & CSRF layer', () => {
  beforeEach(() => {
    resetAgentHubDemoState();
    stubMatchMedia(true);
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('smoothly falls back to stateful Chinese demo data on 404 / network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Not Found' } }), { status: 404 })),
    );

    const res = await getCognitiveProfile();
    expect(res.source).toBe('demo');
    expect(res.data.optimismRatio).toBe(1.38);
    expect(res.data.energyCurve24h).toHaveLength(24);
    expect(res.notice).toContain('404');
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

describe('AgentHubPanel & 5 Personal Agent modules', () => {
  beforeEach(() => {
    resetAgentHubDemoState();
    stubMatchMedia(true);
    vi.clearAllMocks();
    // 默认模拟后端尚未就绪（404），全链路验证高保真有状态中文演示态
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 404 })),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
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

  it('CognitiveTwinPanel: renders ECharts energy curve, toggles calibration, triggers friction break, patrols & dismisses alert', async () => {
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

    // 验证 ECharts 初始化与黄金窗 markArea 配置
    await waitFor(() => {
      expect(echarts.init).toHaveBeenCalledTimes(1);
      expect(echartsInstanceMock.setOption).toHaveBeenCalled();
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

  it('EpisodicMemoryGraph: creates a new constraint memory and physically forgets a memory node', async () => {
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

    // 真实物理删除（遗忘这条记忆）
    const forgetBtn = screen.getByRole('button', { name: /遗忘这条记忆/ });
    fireEvent.click(forgetBtn);

    await waitFor(() => {
      expect(onMemoryForgotten).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('rf-canvas').getAttribute('data-node-count')).toBe('5');
      expect(screen.queryAllByText('周五晚间不安排高强度联调，优先整理复盘笔记')).toHaveLength(0);
    });
    expect(screen.getByText(/本次已物理抹除 1 条 · 零墓碑/)).toBeTruthy();
  });

  it('WeChatAgentDrawer: switches iLink QR & Simulator mode and completes proposal confirm closed loop', async () => {
    const onProposalConfirmed = vi.fn();
    render(
      <WeChatAgentDrawer
        goalId="goal_python_8w"
        onProposalConfirmed={onProposalConfirmed}
      />,
    );

    expect(await screen.findByText('已绑定在线')).toBeTruthy();

    // 切换到 iLink 扫码绑定模式，核对二维码与倒计时
    fireEvent.click(screen.getByRole('tab', { name: /真实微信 iLink 扫码绑定/ }));
    expect(await screen.findByRole('img', { name: '微信 iLink 扫码绑定二维码' })).toBeTruthy();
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

  it('TelemetryRadarInbox: renders guardrail banner, simulates injection, confirms log, and dismisses record', async () => {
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
  });

  it('Sm2ReviewHub: flips card, grades 0-5 with interval update, creates new card, and reaches completion state', async () => {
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
  });
});
