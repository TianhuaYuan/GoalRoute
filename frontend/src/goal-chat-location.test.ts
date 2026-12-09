import { afterEach, describe, expect, it } from 'vitest';
import { clearGoalChatLocations, GOAL_CHAT_LOCATION_CHANGED, goalChatPath, rememberGoalChat } from './goal-chat-location';

afterEach(() => sessionStorage.clear());

describe('目标对话位置', () => {
  it('分别保留各目标的会话和未发送的新对话', () => {
    rememberGoalChat('g1', 's1');
    rememberGoalChat('g2', null);
    expect(goalChatPath('g1')).toBe('/goals/g1/sessions?session=s1');
    expect(goalChatPath('g2')).toBe('/goals/g2/sessions?new=1');
    expect(goalChatPath('g3')).toBe('/goals/g3/sessions');
    clearGoalChatLocations();
    expect(goalChatPath('g1')).toBe('/goals/g1/sessions');
  });
  it('会话位置变化时通知当前页面更新快捷入口', () => {
    let changes = 0;
    const listener = () => { changes += 1; };
    window.addEventListener(GOAL_CHAT_LOCATION_CHANGED, listener);
    try {
      rememberGoalChat('g1', 's1');
      rememberGoalChat('g1', 's1');
      rememberGoalChat('g1', 's2');
      expect(changes).toBe(2);
      expect(goalChatPath('g1')).toBe('/goals/g1/sessions?session=s2');
    } finally { window.removeEventListener(GOAL_CHAT_LOCATION_CHANGED, listener); }
  });
});
