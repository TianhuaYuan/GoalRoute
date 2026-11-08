import { useEffect, useRef, useState } from 'react';
import type { OperationResult } from '../store';

/**
 * 行内改标题：任务表与看板卡片共用。
 * 普通态与编辑态是同一个盒子（同宽、同内边距、同 1px 边框），进入编辑不改变宽度与行高。
 * 点（或双击）标题进入编辑，Enter 保存、Esc 取消、失焦保存。
 * 保存失败时由 store 回滚数据，这里只退出编辑并复位草稿，不保留半截输入。
 */
export interface InlineTitleEditorProps {
  title: string;
  onSave: (nextTitle: string) => Promise<OperationResult>;
  /** 看板卡片传入 board__title，保持原卡片的字号与行高。 */
  className?: string;
}

export function InlineTitleEditor({ title, onSave, className = '' }: InlineTitleEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Enter/Esc 结束后输入框会卸载，浏览器可能补发 blur；用标记挡住二次提交。
  const closedRef = useRef(false);

  // 退出编辑后草稿回到服务端/当前标题，下一次进入编辑总是从最新值开始。
  useEffect(() => {
    if (!editing) setDraft(title);
  }, [title, editing]);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  const start = () => {
    closedRef.current = false;
    setDraft(title);
    setEditing(true);
  };

  const cancel = () => {
    closedRef.current = true;
    setDraft(title);
    setEditing(false);
  };

  const commit = async () => {
    if (busy || closedRef.current) return;
    const next = draft.trim();
    if (next === title) {
      cancel();
      return;
    }
    setBusy(true);
    await onSave(next);
    setBusy(false);
    // 无论成功还是失败都退出编辑：成功时标题由 store 的返回体更新，
    // 失败时 store 已回滚到原标题，草稿一并复位，不留半截输入值。
    closedRef.current = true;
    setDraft(title);
    setEditing(false);
  };

  if (!editing) {
    return (
      <button
        type="button"
        className={`gr-inline-title ${className}`.trim()}
        title={title}
        aria-label={`修改「${title}」的标题`}
        onClick={start}
        onDoubleClick={start}
      >
        {title}
      </button>
    );
  }

  return (
    <input
      ref={inputRef}
      type="text"
      className={`gr-inline-title gr-inline-title--input ${className}`.trim()}
      aria-label={`「${title}」的标题`}
      value={draft}
      disabled={busy}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          void commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        }
      }}
      onBlur={() => {
        if (closedRef.current || busy) return;
        void commit();
      }}
    />
  );
}
