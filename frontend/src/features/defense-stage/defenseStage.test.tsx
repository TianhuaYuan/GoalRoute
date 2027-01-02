import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { useEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const rfFitViewMock = vi.fn();
const rfZoomInMock = vi.fn();
const rfZoomOutMock = vi.fn();

vi.mock('@xyflow/react', () => ({
  BackgroundVariant: { Dots: 'dots' },
  MarkerType: { ArrowClosed: 'arrowclosed' },
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  Handle: () => null,
  Background: () => <div data-testid="rf-background" />,
  BaseEdge: ({ id }: { id?: string }) => <path data-testid={`rf-base-edge-${id ?? 'unknown'}`} />,
  EdgeLabelRenderer: ({ children }: { children?: ReactNode }) => (
    <div data-testid="rf-edge-label-renderer">{children}</div>
  ),
  ReactFlowProvider: ({ children }: { children?: ReactNode }) => (
    <div data-testid="rf-provider">{children}</div>
  ),
  getBezierPath: () => ['M 0 0 C 10 10 20 20 30 30', 15, 15, 0, 0] as const,
  getSmoothStepPath: () => ['M 0 0 L 30 30', 15, 15, 0, 0] as const,
  useNodesInitialized: () => true,
  useReactFlow: () => ({
    fitView: rfFitViewMock,
    zoomIn: rfZoomInMock,
    zoomOut: rfZoomOutMock,
  }),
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
    edges?: Array<{ id: string; label?: string; source?: string; target?: string }>;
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
      <div
        data-testid="rf-canvas"
        data-node-count={nodes.length}
        data-edge-count={edges.length}
      >
        {nodes.map((node) => {
          const Renderer = node.type && nodeTypes ? nodeTypes[node.type] : null;
          return (
            <div
              key={node.id}
              data-testid={`rf-node-${node.id}`}
              data-pos-x={node.position?.x ?? 0}
              data-pos-y={node.position?.y ?? 0}
              onClick={(event) => onNodeClick?.(event, node)}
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
  ARCH_EDGES,
  ARCH_LAYERS,
  ARCH_NODES,
  ArchitectureLiveMap,
  DEFENSE_ACTS,
  DEFENSE_TOTAL_SECONDS,
  DefenseStageOverlay,
  JUDGE_QA_ITEMS,
  JudgeQaArsenal,
  QA_CATEGORIES,
} from './index';

function mockFetchOffline(): ReturnType<typeof vi.fn> {
  const fn = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', fn);
  return fn;
}

function mockFetchHealthy(statusText = 'ok'): ReturnType<typeof vi.fn> {
  const fn = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ status: statusText }),
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('GoalRoute 4.0 毕业答辩现场演播台（defense-stage）', () => {
  beforeEach(() => {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.classList.add('dark');
    document.documentElement.classList.remove('light');
    mockFetchOffline();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    cleanup();
  });

  describe('1. 隐形态、全局 Shift+D 热键、输入框屏蔽与 Esc 关闭', () => {
    it('默认未传 open 且 defaultOpen=false 时 100% 隐形（零 DOM 污染）', () => {
      const { container } = render(<DefenseStageOverlay />);
      expect(container.firstChild).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();
    });

    it('支持全局 Shift+D 唤起与再次关闭，并屏蔽含修饰键的组合按键', () => {
      const onOpenChange = vi.fn();
      render(<DefenseStageOverlay onOpenChange={onOpenChange} />);

      // 带 Ctrl / Meta / Alt 修饰键不应误触发
      fireEvent.keyDown(window, { key: 'D', shiftKey: true, ctrlKey: true });
      fireEvent.keyDown(window, { key: 'D', shiftKey: true, metaKey: true });
      fireEvent.keyDown(window, { key: 'D', shiftKey: true, altKey: true });
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();

      // 正常 Shift+D 唤起
      fireEvent.keyDown(window, { key: 'D', shiftKey: true });
      expect(screen.getByTestId('defense-stage-overlay')).toBeTruthy();
      expect(screen.getByRole('dialog', { name: 'GoalRoute 毕业答辩现场演播台' })).toBeTruthy();
      expect(onOpenChange).toHaveBeenLastCalledWith(true);

      // 再次 Shift+D 关闭
      fireEvent.keyDown(window, { key: 'd', shiftKey: true });
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();
      expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });

    it('焦点或事件目标位于 input / textarea / select / contentEditable 时自动屏蔽 Shift+D', () => {
      render(
        <div>
          <input data-testid="guard-input" />
          <textarea data-testid="guard-textarea" />
          <select data-testid="guard-select">
            <option value="a">选项 A</option>
          </select>
          <div data-testid="guard-ce" contentEditable suppressContentEditableWarning>
            可编辑区
          </div>
          <DefenseStageOverlay />
        </div>,
      );

      const input = screen.getByTestId('guard-input');
      input.focus();
      fireEvent.keyDown(input, { key: 'D', shiftKey: true, bubbles: true });
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();

      const textarea = screen.getByTestId('guard-textarea');
      textarea.focus();
      fireEvent.keyDown(textarea, { key: 'D', shiftKey: true, bubbles: true });
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();

      const select = screen.getByTestId('guard-select');
      select.focus();
      fireEvent.keyDown(select, { key: 'D', shiftKey: true, bubbles: true });
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();

      const editable = screen.getByTestId('guard-ce');
      editable.focus();
      fireEvent.keyDown(editable, { key: 'D', shiftKey: true, bubbles: true });
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();

      // 移出表单控件后正常唤起
      (document.activeElement as HTMLElement | null)?.blur?.();
      fireEvent.keyDown(window, { key: 'D', shiftKey: true });
      expect(screen.getByTestId('defense-stage-overlay')).toBeTruthy();

      // 演播台开启后聚焦 input 按 Shift+D 也不得误关闭
      input.focus();
      fireEvent.keyDown(input, { key: 'D', shiftKey: true, bubbles: true });
      expect(screen.getByTestId('defense-stage-overlay')).toBeTruthy();
    });

    it('开启后按 Esc 键可立即关闭演播台', () => {
      const onOpenChange = vi.fn();
      render(<DefenseStageOverlay defaultOpen onOpenChange={onOpenChange} />);
      expect(screen.getByTestId('defense-stage-overlay')).toBeTruthy();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('defense-stage-overlay')).toBeNull();
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  describe('2. 顶栏 3 视角切换与全屏/底栏倒计时状态无缝延续', () => {
    it('支持在「3 分钟现场演示遥控」「活体系统架构图」「评委 Q&A 速查」间自由切换', () => {
      render(<DefenseStageOverlay defaultOpen />);

      expect(screen.getByTestId('defense-teleprompter-full')).toBeTruthy();

      fireEvent.click(screen.getByRole('tab', { name: '活体系统架构图' }));
      expect(screen.getByTestId('rf-canvas')).toBeTruthy();
      expect(screen.getByTestId('arch-node-inspector')).toBeTruthy();

      fireEvent.click(screen.getByRole('tab', { name: '评委 Q&A 速查' }));
      expect(screen.getByTestId('judge-qa-arsenal')).toBeTruthy();

      fireEvent.click(screen.getByRole('tab', { name: '3 分钟现场演示遥控' }));
      expect(screen.getByTestId('defense-teleprompter-full')).toBeTruthy();
    });

    it('收折至右下角底栏与再次展开时完整保留倒计时、运行态与勾选进度', () => {
      vi.useFakeTimers();
      render(<DefenseStageOverlay defaultOpen />);

      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:30');

      // 勾选步骤 1 并启动计时
      const checkboxes = screen.getAllByRole('checkbox');
      fireEvent.click(checkboxes[0]);
      expect(checkboxes[0].getAttribute('aria-checked')).toBe('true');

      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      act(() => {
        vi.advanceTimersByTime(7000);
      });
      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:23');

      // 收折到右下角极简底栏，倒计时不归零且继续运行
      fireEvent.click(screen.getByRole('button', { name: '收折底栏' }));
      expect(screen.getByTestId('defense-teleprompter-dock')).toBeTruthy();
      expect(screen.getByTestId('defense-dock-countdown').textContent).toBe('00:23');

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.getByTestId('defense-dock-countdown').textContent).toBe('00:19');

      // 重新展开回全屏演播台，倒计时和清单勾选完全保留
      fireEvent.click(screen.getByRole('button', { name: '展开演播台' }));
      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:19');
      expect(screen.getAllByRole('checkbox')[0].getAttribute('aria-checked')).toBe('true');
    });
  });

  describe('3. 6 幕 3 分钟遥控提词条交互、自动推进与跳转联动', () => {
    it('校验 6 幕脚本结构与 180 秒总时长，支持切幕、暂停、重置、清单勾选与跳转回调', () => {
      vi.useFakeTimers();
      const onNavigate = vi.fn();
      expect(DEFENSE_ACTS).toHaveLength(6);
      expect(DEFENSE_TOTAL_SECONDS).toBe(180);

      render(<DefenseStageOverlay defaultOpen onNavigate={onNavigate} />);

      // 启动并推进 30 秒，验证第 1 幕归零后自动推进到第 2 幕
      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      act(() => {
        vi.advanceTimersByTime(30000);
      });
      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:30');
      expect(screen.getByText(DEFENSE_ACTS[1].hookQuote)).toBeTruthy();

      // 暂停计时后推进时间不再扣减
      fireEvent.click(screen.getByRole('button', { name: '暂停计时' }));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:30');

      // 点击「一键跳转到这一幕页面」验证传递第 2 幕目标空间
      fireEvent.click(
        screen.getByRole('button', {
          name: new RegExp(DEFENSE_ACTS[1].targetLabel),
        }),
      );
      expect(onNavigate).toHaveBeenCalledWith(
        DEFENSE_ACTS[1].targetSpace,
        DEFENSE_ACTS[1].targetTab,
      );

      // 勾选步骤、运行 6 秒后测试「重来本幕」与「重置 3 分钟」
      fireEvent.click(screen.getAllByRole('checkbox')[1]);
      expect(screen.getByText('已完成 1 / 3 步')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      act(() => {
        vi.advanceTimersByTime(6000);
      });
      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:24');

      fireEvent.click(screen.getByRole('button', { name: '重来本幕' }));
      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:30');

      fireEvent.click(screen.getByRole('button', { name: '重置 3 分钟' }));
      expect(screen.getByText(DEFENSE_ACTS[0].hookQuote)).toBeTruthy();
      expect(screen.getByText('已完成 0 / 3 步')).toBeTruthy();
    });

    it('第 6 幕倒计时归零时平滑停在 00:00 并展示演练完成态', () => {
      vi.useFakeTimers();
      render(<DefenseStageOverlay defaultOpen />);

      // 切换到第 6 幕
      const act6Button = screen.getByRole('button', { name: /第 6 幕/ });
      fireEvent.click(act6Button);
      expect(screen.getByText(DEFENSE_ACTS[5].hookQuote)).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      act(() => {
        vi.advanceTimersByTime(30000);
      });

      expect(screen.getByTestId('defense-full-countdown').textContent).toBe('00:00');
      expect(screen.getByText('3 分钟演练已完成')).toBeTruthy();
    });
  });

  describe('4. 四层 14 节点活体系统架构图与 /api/v1/health 探针', () => {
    it('完整渲染 4 层 14 节点与 18 条连线，点击节点实时更新右侧开题抽屉并触发实景跳转', async () => {
      expect(ARCH_LAYERS).toHaveLength(4);
      expect(ARCH_NODES).toHaveLength(14);
      expect(ARCH_EDGES).toHaveLength(18);

      const onNavigate = vi.fn();
      render(<ArchitectureLiveMap theme="dark" onNavigate={onNavigate} />);

      const canvas = screen.getByTestId('rf-canvas');
      expect(canvas.getAttribute('data-node-count')).toBe('14');
      expect(canvas.getAttribute('data-edge-count')).toBe('18');

      // 点击 L4 CAS 原子落库节点
      const casSpec = ARCH_NODES.find((node) => node.id === 'arch-l4-cas');
      expect(casSpec).toBeDefined();
      fireEvent.click(screen.getByTestId('arch-node-arch-l4-cas'));

      expect(screen.getByTestId('arch-inspector-title').textContent).toBe(casSpec!.title);
      expect(screen.getByTestId('arch-inspector-thesis').textContent).toBe(casSpec!.thesisModule);
      expect(screen.getByTestId('arch-inspector-note').textContent).toBe(casSpec!.defenseNote);

      // 切换 L1 层筛选
      fireEvent.click(screen.getByRole('tab', { name: /L1 感知/ }));
      expect(screen.getByTestId('arch-inspector-title').textContent).toBe(ARCH_NODES[0].title);

      // 点击底部跳转按钮
      fireEvent.click(screen.getByTestId('arch-navigate-button'));
      expect(onNavigate).toHaveBeenCalledWith(
        ARCH_NODES[0].targetSpace,
        ARCH_NODES[0].targetTab,
      );

      // 默认离线 mock 下应优雅降级
      await waitFor(() => {
        expect(screen.getByTestId('arch-health-status').textContent).toContain(
          '本地演示就绪',
        );
      });
    });

    it('当 /api/v1/health 返回正常 JSON 时展示在线延迟，网络异常时优雅降级且可重新探测', async () => {
      const healthyFetch = mockFetchHealthy('ok');
      render(<ArchitectureLiveMap healthEndpoint="/api/v1/health" />);

      await waitFor(() => {
        expect(screen.getByTestId('arch-health-status').textContent).toContain('后端服务在线');
      });
      expect(healthyFetch).toHaveBeenCalledWith(
        '/api/v1/health',
        expect.objectContaining({ method: 'GET' }),
      );

      // 切换为断网并点击重新探测
      const offlineFetch = mockFetchOffline();
      fireEvent.click(screen.getByTestId('arch-health-reprobe'));

      await waitFor(() => {
        expect(screen.getByTestId('arch-health-status').textContent).toContain(
          '本地演示就绪 · 可离线完整答辩',
        );
      });
      expect(offlineFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('5. 评委 12 题尖锐提问反杀弹药库（分类/搜索/空态/复制/跳转）', () => {
    it('校验 4 分类 × 3 题 = 12 题完整数据契约', () => {
      expect(QA_CATEGORIES).toEqual(['架构创新', '算法与数学', '安全与并发', '产品与工程']);
      expect(JUDGE_QA_ITEMS).toHaveLength(12);

      for (const category of QA_CATEGORIES) {
        const count = JUDGE_QA_ITEMS.filter((item) => item.category === category).length;
        expect(count).toBe(3);
      }

      for (const item of JUDGE_QA_ITEMS) {
        expect(item.quickAnswer15s.length).toBeGreaterThan(30);
        expect(item.deepDiveBullets.length).toBeGreaterThanOrEqual(3);
        expect(item.deepDiveBullets.length).toBeLessThanOrEqual(4);
        expect(item.evidenceMetrics.length).toBeGreaterThanOrEqual(2);
        expect(item.thesisRef.length).toBeGreaterThan(4);
        expect(item.targetSpace.length).toBeGreaterThan(0);
        expect(item.targetLabel.length).toBeGreaterThan(0);
      }
    });

    it('支持 4 分类筛选、实时关键词检索与高亮、空态重置、15 秒口径复制与实景自证跳转', async () => {
      const onNavigate = vi.fn();
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      render(<JudgeQaArsenal onNavigate={onNavigate} />);

      expect(screen.getByTestId('qa-match-count').textContent).toContain('12');

      // 按分类筛选：算法与数学应精确匹配 3 题
      const filterGroup = screen.getByRole('group', { name: '问答分类筛选' });
      fireEvent.click(within(filterGroup).getByRole('button', { name: /算法与数学/ }));
      expect(screen.getByTestId('qa-match-count').textContent).toContain('3');
      expect(screen.getByTestId('qa-item-qa-04-cpsat-mus')).toBeTruthy();

      // 切回全部后按关键词搜索 SSRF
      fireEvent.click(within(filterGroup).getByRole('button', { name: /全部/ }));
      const searchInput = screen.getByRole('textbox', { name: '搜索评委提问与技术关键词' });
      fireEvent.change(searchInput, { target: { value: 'SSRF' } });

      expect(screen.getByTestId('qa-match-count').textContent).toContain('1');
      const detailCard = screen.getByTestId('qa-detail-card');
      expect(detailCard.textContent).toContain('SSRF');
      expect(detailCard.querySelectorAll('mark').length).toBeGreaterThan(0);

      // 复制 15 秒口径
      fireEvent.click(screen.getByTestId('qa-copy-button'));
      await waitFor(() => {
        expect(screen.getByTestId('qa-copy-button').textContent).toContain('已复制 15 秒口径');
      });
      expect(writeTextMock).toHaveBeenCalledTimes(1);

      // 核验开题溯源行前置展示与精炼后的实景自证按钮文案
      expect(screen.getByTestId('qa-thesis-ref').textContent).toContain('开题报告');
      expect(screen.getByTestId('qa-navigate-button').textContent).toContain('实景自证 ·');

      // 点击实景自证跳转
      fireEvent.click(screen.getByTestId('qa-navigate-button'));
      expect(onNavigate).toHaveBeenCalledWith('lab', 'benchmark');

      // 输入无命中词触发空态并重置筛选
      fireEvent.change(searchInput, { target: { value: '完全不存在的随机检索词999' } });
      expect(screen.getByTestId('qa-empty-state')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '重置筛选' }));
      expect(screen.getByTestId('qa-match-count').textContent).toContain('12');
    });

    it('按 / 快捷键可聚焦检索框，且问答列表支持上下方向键切换选中题目', () => {
      render(<JudgeQaArsenal />);
      const searchInput = screen.getByRole('textbox', { name: '搜索评委提问与技术关键词' });
      expect(document.activeElement).not.toBe(searchInput);

      fireEvent.keyDown(window, { key: '/' });
      expect(document.activeElement).toBe(searchInput);

      // 问答列表支持 ArrowDown / ArrowUp 键盘切题
      const q1 = screen.getByTestId('qa-item-qa-01-not-wrapper');
      const q2 = screen.getByTestId('qa-item-qa-02-veriharness-council');
      q1.focus();
      fireEvent.keyDown(q1, { key: 'ArrowDown' });
      expect(q2.getAttribute('aria-current')).toBe('true');
      expect(document.activeElement).toBe(q2);
      expect(screen.getByTestId('qa-detail-card').textContent).toContain('VeriHarness');

      fireEvent.keyDown(q2, { key: 'ArrowUp' });
      expect(q1.getAttribute('aria-current')).toBe('true');
      expect(document.activeElement).toBe(q1);
    });
  });

  describe('6. 源码级零 Emoji 与零遗留 CSS 令牌静态红线门禁', () => {
    it('defense-stage 全部源码文件严格零 Emoji 且零遗留令牌', () => {
      const featureDir = path.dirname(fileURLToPath(import.meta.url));
      const files = fs
        .readdirSync(featureDir)
        .filter((name) => /\.(ts|tsx|css|html)$/.test(name))
        .sort();

      expect(files.length).toBeGreaterThanOrEqual(10);

      const emojiRegex = /\p{Extended_Pictographic}/gu;
      const legacyTokenRegex = /--(?:fs|gb|m3)-[a-z0-9-]+/gi;

      for (const fileName of files) {
        const content = fs.readFileSync(path.join(featureDir, fileName), 'utf8');
        const foundEmojis = content.match(emojiRegex);
        expect(foundEmojis, `文件 ${fileName} 禁止包含 Emoji`).toBeNull();

        if (!fileName.endsWith('.test.tsx')) {
          const foundLegacyTokens = content.match(legacyTokenRegex);
          expect(foundLegacyTokens, `文件 ${fileName} 禁止使用遗留令牌`).toBeNull();
        }
      }
    });
  });
});
