import { expect } from 'vitest';

const BEATS = ['situation', 'action', 'result'] as const;

/** 断言每一段空态/失败态都写出现状、可执行动作、结果。 */
export function expectThreeBeats(root: ParentNode) {
  const boxes = [...root.querySelectorAll('[data-narrative="three-beat"]')];
  expect(boxes.length).toBeGreaterThan(0);
  for (const box of boxes) {
    for (const beat of BEATS) {
      const text = box.querySelector(`[data-beat="${beat}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      expect(text, beat).not.toBe('');
    }
  }
}
