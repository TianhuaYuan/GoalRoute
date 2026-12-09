import { afterEach, describe, expect, it } from 'vitest';
import { clearChatDrafts, readChatDraft, writeChatDraft } from './chat-drafts';

afterEach(() => sessionStorage.clear());

describe('chat drafts', () => {
  it('keeps drafts separate and clears only drafts on logout', () => {
    writeChatDraft('one', '第一条');
    writeChatDraft('two', '第二条');
    sessionStorage.setItem('goalroute.chat.pending.one', 'retry');
    expect(readChatDraft('one')).toBe('第一条');
    expect(readChatDraft('two')).toBe('第二条');
    clearChatDrafts();
    expect(readChatDraft('one')).toBe('');
    expect(readChatDraft('two')).toBe('');
    expect(sessionStorage.getItem('goalroute.chat.pending.one')).toBe('retry');
  });
});
