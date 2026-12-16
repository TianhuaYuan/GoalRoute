import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LearningRoadmap } from './LearningRoadmap';
import type { RoadmapData } from './roadmapTypes';

const roadmap: RoadmapData = {
  title: '前端工程师路线',
  description: '从零到一',
  difficultyLevel: 'intermediate',
  estimatedDuration: '6 个月',
  nodes: [
    {
      id: 'n1',
      title: 'HTML 与 CSS',
      duration: '2 周',
      order: 1,
      prerequisite: '',
      subtopics: [{ title: '盒模型', description: '理解内外边距', practicalExample: '居中一个卡片' }],
    },
  ],
};

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => cleanup());

// React Flow 节点在 jsdom 中测量前是 visibility: hidden，按名称查询会落空，改用 aria-label 精确匹配
function hiddenButton(name: string): HTMLElement {
  const el = screen.queryAllByRole('button', { hidden: true }).find((b) => b.getAttribute('aria-label') === name);
  if (!el) throw new Error(`未找到节点按钮：${name}`);
  return el;
}

describe('LearningRoadmap', () => {
  it('左侧展示标题、难度、统计与学习路径，画布有起点 / 主话题 / 学习步骤节点', () => {
    render(<LearningRoadmap data={roadmap} dark={false} />);
    expect(screen.getByRole('heading', { level: 1, name: '前端工程师路线' })).toBeTruthy();
    expect(screen.getByText('进阶')).toBeTruthy();
    expect(screen.getByText('1 个主话题')).toBeTruthy();
    expect(screen.getAllByText('1 个学习步骤')).toHaveLength(2);
    expect(screen.getByText('1. HTML 与 CSS')).toBeTruthy();
    expect(screen.queryByText('前置要求：无')).toBeNull();
    expect(screen.getByLabelText('学习路线图画布')).toBeTruthy();
    expect(screen.getByText('从这里开始')).toBeTruthy();
    // 节点标题与图例各出现一次
    expect(screen.getAllByText('主话题')).toHaveLength(2);
    expect(hiddenButton('查看学习步骤「盒模型」')).toBeTruthy();
    expect(screen.getByText('点击画布中的学习步骤圆节点，查看说明与实践示例。')).toBeTruthy();
  });

  it('点击学习步骤圆节点后显示说明、实践示例并可问导师', () => {
    const onAskTutor = vi.fn();
    render(<LearningRoadmap data={roadmap} dark onAskTutor={onAskTutor} />);
    fireEvent.click(hiddenButton('查看学习步骤「盒模型」'));
    expect(screen.getByRole('article', { name: '学习步骤「盒模型」详情' })).toBeTruthy();
    expect(screen.getByText('理解内外边距')).toBeTruthy();
    expect(screen.getByText('居中一个卡片')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '问导师' }));
    expect(onAskTutor).toHaveBeenCalledWith(roadmap.nodes[0].subtopics[0]);
  });
});
