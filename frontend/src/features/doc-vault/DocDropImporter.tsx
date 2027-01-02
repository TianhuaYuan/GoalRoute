import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  FileUp,
  Layers,
  Loader2,
  Sparkles,
  Target,
} from 'lucide-react';
import { motion } from 'motion/react';
import { type ChangeEvent, type DragEvent, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { formatFriendlyError, importVaultDocument, readFileAsBase64 } from './api';
import type { DocDropImporterProps, ImportDocumentResult, PageIndexNode } from './types';

const ACCEPTED_EXTENSIONS = ['.docx', '.md', '.markdown', '.txt'] as const;
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const SAMPLE_PASTE_FILENAME = '毕业设计开题报告提纲.md';
const SAMPLE_PASTE_TEXT = `# 基于大语言模型的个人执行规划系统开题报告

## 1. 研究背景与核心问题
梳理现有待办与日历工具在长周期目标拆解、工时估算乐观偏差以及中断后重排上的不足，明确系统的核心研究目标与评价指标。

### 1.1 工时估算乐观偏差调研
收集近 30 天执行日志，对比计划时长与实际耗时差异，验证动态纠偏系数对减少排期雪崩的作用。

## 2. 系统架构与约束求解设计
设计“草稿试算—冲突定位—确认生效”三段式规划流水线，保证已完成任务不可被覆盖。

### 2.1 PageIndex 文档结构化解析
提取开题报告、课程任务书的章节层级与关键产出要求，映射为分阶段任务和复习记忆卡。

## 3. 实验评测与论文撰写
完成消融实验对比、端到端响应延迟评测以及毕业论文第 4 章撰写与答辩准备。`;

function hasSupportedExtension(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function formatDurationZh(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins} 分钟`;
  if (mins === 0) return `${hours} 小时`;
  return `${hours} 小时 ${mins} 分钟`;
}

function stripRedundantStagePrefix(title: string): string {
  const cleaned = title
    .trim()
    .replace(/^(?:阶段\s*[0-9一二三四五六七八九十]+|第\s*[0-9一二三四五六七八九十]+\s*阶段|Stage\s*\d+)\s*[：:.\-·、]?\s*/i, '')
    .trim();
  return cleaned || title.trim();
}

function collectInitialExpandedIds(nodes: PageIndexNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (list: PageIndexNode[], depth: number) => {
    for (const node of list) {
      if (depth < 2) {
        ids.add(node.id);
      }
      if (node.children.length > 0) {
        walk(node.children, depth + 1);
      }
    }
  };
  walk(nodes, 0);
  return ids;
}

interface OutlineTreeItemProps {
  node: PageIndexNode;
  depth: number;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
}

function OutlineTreeItem({ node, depth, expandedIds, onToggle }: OutlineTreeItemProps) {
  const hasChildren = node.children.length > 0;
  const isExpanded = expandedIds.has(node.id);

  return (
    <li className="min-w-0">
      <div
        className={cn(
          'group flex items-start gap-2 rounded-[8px] py-2 pr-2 transition-colors hover:bg-[var(--gr-row-hover)]',
          depth === 0 ? 'pl-1.5' : 'pl-2',
        )}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggle(node.id)}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? '收起' : '展开'}目录 ${node.title}`}
            className="mt-0.5 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--gr-ink-2)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-ink-1)]"
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        ) : (
          <span
            className="mt-2.5 ml-2 mr-2 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gr-border-strong)]"
            aria-hidden="true"
          />
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="min-w-0 break-words text-[14px] font-medium leading-[21px] text-[var(--gr-ink-1)]">
              {node.title}
            </span>
            <div className="flex shrink-0 items-center gap-2 text-[13px] tabular-nums text-[var(--gr-ink-3)]">
              <span>层级 {node.level}</span>
              {typeof node.estimatedMinutes === 'number' && node.estimatedMinutes > 0 && (
                <span>约 {node.estimatedMinutes} 分钟</span>
              )}
            </div>
          </div>

          {node.summary && (
            <p className="break-words text-[13px] leading-[1.6] text-[var(--gr-ink-2)]">
              {node.summary}
            </p>
          )}
        </div>
      </div>

      {hasChildren && isExpanded && (
        <ul
          className="ml-4 mt-0.5 space-y-0.5 border-l border-[var(--gr-border-strong)] pl-3.5"
          role="group"
        >
          {node.children.map((child) => (
            <OutlineTreeItem
              key={child.id}
              node={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

interface ParsedSourceSnapshot {
  filename: string;
  contentBase64: string | null;
  rawText: string | null;
}

export function DocDropImporter({
  goalId,
  onGoalCreated,
  onFlashcardsSaved,
  className,
}: DocDropImporterProps) {
  const tabGroupId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inputMode, setInputMode] = useState<'drop' | 'paste'>('drop');
  const [isDragging, setIsDragging] = useState(false);
  const [weeklyMinutes, setWeeklyMinutes] = useState(360);
  const [pasteFilename, setPasteFilename] = useState(SAMPLE_PASTE_FILENAME);
  const [pasteText, setPasteText] = useState('');

  const [sourceSnapshot, setSourceSnapshot] = useState<ParsedSourceSnapshot | null>(null);
  const [parsedResult, setParsedResult] = useState<ImportDocumentResult | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [rightTab, setRightTab] = useState<'stages' | 'flashcards'>('stages');

  const [parsing, setParsing] = useState(false);
  const [creatingGoal, setCreatingGoal] = useState(false);
  const [savingFlashcards, setSavingFlashcards] = useState(false);
  const [createdGoalId, setCreatedGoalId] = useState<string | null>(null);
  const [savedCardsCount, setSavedCardsCount] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const runParse = async (snapshot: ParsedSourceSnapshot) => {
    setParsing(true);
    setErrorMessage(null);
    setStatusNotice(null);
    setCreatedGoalId(null);
    setSavedCardsCount(null);

    try {
      const result = await importVaultDocument({
        filename: snapshot.filename,
        contentBase64: snapshot.contentBase64,
        rawText: snapshot.rawText,
        weeklyAvailableMinutes: weeklyMinutes,
        createGoal: false,
        saveFlashcardsGoalId: null,
      });
      setSourceSnapshot(snapshot);
      setParsedResult(result);
      setExpandedIds(collectInitialExpandedIds(result.outline));
      setRightTab('stages');
    } catch (err) {
      setErrorMessage(formatFriendlyError(err));
    } finally {
      setParsing(false);
    }
  };

  const handleSelectedFile = async (file: File) => {
    if (!hasSupportedExtension(file.name)) {
      setErrorMessage('目前支持 .docx、.md 与 .txt 格式文档，请重新选择');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMessage('文档大小超过 5 MB 上限，请精简后再导入');
      return;
    }

    let contentBase64: string;
    setParsing(true);
    setErrorMessage(null);
    try {
      contentBase64 = await readFileAsBase64(file);
    } catch (err) {
      setErrorMessage(formatFriendlyError(err));
      setParsing(false);
      return;
    }

    await runParse({
      filename: file.name,
      contentBase64,
      rawText: null,
    });
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleSelectedFile(file);
    }
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleSelectedFile(file);
    }
  };

  const handleParsePastedText = async () => {
    const trimmed = pasteText.trim();
    if (!trimmed) {
      setErrorMessage('请先粘贴文档正文或点击「填入开题提纲示例」后再试解析');
      return;
    }
    const cleanName = pasteFilename.trim() || '粘贴文档.md';
    await runParse({
      filename: cleanName,
      contentBase64: null,
      rawText: trimmed,
    });
  };

  const handleToggleOutlineNode = (nodeId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const handleCreateGoal = async () => {
    if (!sourceSnapshot || creatingGoal) return;
    setCreatingGoal(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      const result = await importVaultDocument({
        filename: sourceSnapshot.filename,
        contentBase64: sourceSnapshot.contentBase64,
        rawText: sourceSnapshot.rawText,
        weeklyAvailableMinutes: weeklyMinutes,
        createGoal: true,
        saveFlashcardsGoalId: null,
      });
      setParsedResult(result);
      const nextGoalId = result.createdGoalId ?? `goal_vault_${Date.now()}`;
      setCreatedGoalId(nextGoalId);
      setStatusNotice(`已将「${result.title}」创建为正式目标，全站看板与日程已同步刷新`);
      onGoalCreated?.(nextGoalId, result);
    } catch (err) {
      setErrorMessage(formatFriendlyError(err));
    } finally {
      setCreatingGoal(false);
    }
  };

  const handleSaveFlashcards = async () => {
    if (!sourceSnapshot || savingFlashcards) return;
    const targetGoalId = createdGoalId ?? goalId ?? 'goal_active';
    setSavingFlashcards(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      const result = await importVaultDocument({
        filename: sourceSnapshot.filename,
        contentBase64: sourceSnapshot.contentBase64,
        rawText: sourceSnapshot.rawText,
        weeklyAvailableMinutes: weeklyMinutes,
        createGoal: false,
        saveFlashcardsGoalId: targetGoalId,
      });
      const count = result.savedFlashcardsCount ?? result.flashcards.length;
      setSavedCardsCount(count);
      setStatusNotice(`已将 ${count} 张 SM-2 记忆卡存入复习库，每日间隔复习将自动排期`);
      onFlashcardsSaved?.(count, targetGoalId);
    } catch (err) {
      setErrorMessage(formatFriendlyError(err));
    } finally {
      setSavingFlashcards(false);
    }
  };

  const totalTasksCount =
    parsedResult?.stages.reduce((acc, stage) => acc + stage.tasks.length, 0) ?? 0;

  return (
    <section
      aria-label="文档秒变执行计划工作区"
      data-testid="doc-drop-importer"
      className={cn(
        'rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-shadow-card)]',
        className,
      )}
    >
      {/* 卡片头部与模式切换 */}
      <div className="flex flex-col gap-4 border-b border-[var(--gr-border)] pb-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <FileUp
              className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="text-[19px] font-semibold leading-[26px] tracking-[-0.015em] text-[var(--gr-ink-1)]">
              文档秒变执行计划与 PageIndex 目录树
            </h2>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            拖入开题报告、课程任务书或技术笔记，自动提炼层级目录、分阶段工时草案与 SM-2 记忆卡。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* 每周可用时长选择 */}
          <label className="inline-flex items-center gap-2 text-[13.5px] text-[var(--gr-ink-2)]">
            <Clock className="h-4 w-4 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
            <span>每周投入</span>
            <select
              aria-label="每周可用分钟数"
              value={weeklyMinutes}
              onChange={(event) => setWeeklyMinutes(Number(event.target.value))}
              className="h-9 cursor-pointer rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[13.5px] font-medium tabular-nums text-[var(--gr-ink-1)] focus:border-[var(--gr-accent)] focus:outline-none"
            >
              <option value={240}>240 分钟（4 小时）</option>
              <option value={360}>360 分钟（6 小时）</option>
              <option value={480}>480 分钟（8 小时）</option>
              <option value={600}>600 分钟（10 小时）</option>
            </select>
          </label>

          {/* 拖拽上传 / 粘贴文本 轻切换 */}
          <div
            className="inline-flex items-center rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            role="tablist"
            aria-label="文档输入方式"
          >
            {(
              [
                { key: 'drop', label: '本地文档拖拽' },
                { key: 'paste', label: '直接粘贴文本试解析' },
              ] as const
            ).map((tab) => {
              const active = inputMode === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setInputMode(tab.key);
                    setErrorMessage(null);
                  }}
                  className={cn(
                    'relative cursor-pointer rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors',
                    active ? 'text-[var(--gr-ink-1)]' : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={`${tabGroupId}-input-mode`}
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-[6px] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)]"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 输入区：虚线玻璃拖拽区 或 直接粘贴文本 */}
      <div className="mt-5">
        {inputMode === 'drop' ? (
          <div
            data-testid="vault-dropzone"
            role="button"
            tabIndex={0}
            aria-label="拖拽本地文档到此处或点击选择文件"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={handleDragOver}
            onDragEnter={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            style={{
              backgroundImage: isDragging
                ? 'radial-gradient(68% 64% at 50% 0%, var(--gr-accent-soft), transparent 76%)'
                : 'radial-gradient(64% 58% at 50% 0%, var(--gr-ambient-glow), transparent 72%)',
            }}
            className={cn(
              'group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[12px] border-[1.5px] border-dashed px-6 py-9 text-center backdrop-blur-md transition-all duration-200',
              isDragging
                ? 'border-[var(--gr-accent)] bg-[var(--gr-accent-soft)]'
                : 'border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] shadow-[var(--gr-specular-top)] hover:border-[var(--gr-accent-border)] hover:bg-[var(--gr-surface-hover)]',
            )}
          >
            <input
              ref={fileInputRef}
              data-testid="vault-file-input"
              type="file"
              accept=".docx,.md,.markdown,.txt"
              onChange={handleFileInputChange}
              className="sr-only"
              aria-label="选择 .docx、.md 或 .txt 本地文档"
            />

            <div
              className={cn(
                'mb-3.5 flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)] transition-colors',
                isDragging
                  ? 'text-[var(--gr-accent-text)]'
                  : 'text-[var(--gr-ink-1)] group-hover:text-[var(--gr-accent-text)]',
              )}
            >
              {parsing ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <FileUp className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
            </div>

            <p className="text-[15px] font-medium leading-[24px] text-[var(--gr-ink-1)]">
              {parsing
                ? '正在提取文档章节结构与工时草案…'
                : isDragging
                  ? '松开手即可开始结构化解析'
                  : '将 .docx 开题报告、课程任务书或 .md / .txt 拖到这里，或点击选择文件'}
            </p>
            <p className="mt-1.5 text-[13.5px] leading-[21px] text-[var(--gr-ink-2)]">
              纯本地文件流转读取，支持最大 5 MB 文档；自动识别多级标题并拆出阶段计划与复习卡
            </p>

            {/* 三枚无边框轻格式标签（>= 13px，零套娃边框） */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {(
                [
                  { ext: '.docx', label: '开题报告 / 任务书' },
                  { ext: '.md', label: 'Markdown 讲义' },
                  { ext: '.txt', label: '纯文本提纲' },
                ] as const
              ).map((fmt) => (
                <span
                  key={fmt.ext}
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--bg-surface)] px-3 py-1 text-[13px] leading-[20px] text-[var(--gr-ink-2)] shadow-[var(--gr-shadow-control)]"
                >
                  <span className="font-mono font-semibold text-[var(--gr-ink-1)]">{fmt.ext}</span>
                  <span>{fmt.label}</span>
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-[8px] bg-[var(--bg-elevated)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <label className="flex min-w-[220px] flex-1 items-center gap-2 text-[13.5px] text-[var(--gr-ink-2)]">
                <FileText className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]" strokeWidth={1.5} aria-hidden="true" />
                <span className="shrink-0">文档名称</span>
                <input
                  type="text"
                  value={pasteFilename}
                  onChange={(event) => setPasteFilename(event.target.value)}
                  placeholder="例如：课程大纲.md"
                  className="h-9 min-w-0 flex-1 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 text-[13.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] focus:border-[var(--gr-accent)] focus:outline-none"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  setPasteFilename(SAMPLE_PASTE_FILENAME);
                  setPasteText(SAMPLE_PASTE_TEXT);
                  setErrorMessage(null);
                }}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
              >
                <Sparkles className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]" strokeWidth={1.5} aria-hidden="true" />
                <span>填入开题提纲示例</span>
              </button>
            </div>

            <textarea
              aria-label="粘贴文档正文试解析"
              rows={5}
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              placeholder="在此粘贴 Markdown 大纲、课程任务要求或开题报告正文…"
              className="w-full resize-y rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14.5px] leading-[1.65] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] focus:border-[var(--gr-accent)] focus:outline-none"
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleParsePastedText()}
                disabled={parsing}
                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-4 text-[13.5px] font-medium text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
              >
                {parsing ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <FileUp className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{parsing ? '解析中…' : '解析文本结构'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 错误提示与成功回执 */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-[8px] border border-[var(--gr-rose-border)] bg-[var(--gr-rose-soft)] px-4 py-2.5 text-[13.5px] leading-[22px] text-[var(--gr-ink-1)]"
        >
          {errorMessage}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          data-testid="vault-import-status"
          className="mt-4 flex items-center gap-2 rounded-[8px] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-4 py-2.5 text-[13.5px] leading-[22px] text-[var(--gr-ink-1)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]" strokeWidth={1.5} aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* 解析结果区：左 PageIndex 目录树 / 右 分阶段计划草案与 SM-2 记忆卡 */}
      {parsedResult && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="mt-6 border-t border-[var(--gr-border)] pt-6"
          data-testid="vault-parsed-result"
        >
          {/* 文档解析概览行 */}
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-5">
            <div className="min-w-0 space-y-1">
              <h3 className="break-words text-[17px] font-semibold leading-[25px] text-[var(--gr-ink-1)]">
                {parsedResult.title}
              </h3>
              <p className="text-[13.5px] text-[var(--gr-ink-2)]">
                来源文件：{parsedResult.filename}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-[13.5px] tabular-nums text-[var(--gr-ink-2)]">
              <span>
                预计总工时{' '}
                <strong className="font-semibold text-[var(--gr-ink-1)]">
                  {formatDurationZh(parsedResult.totalEstimatedMinutes)}
                </strong>
              </span>
              <span>
                阶段拆解{' '}
                <strong className="font-semibold text-[var(--gr-ink-1)]">
                  {parsedResult.stages.length} 阶段 / {totalTasksCount} 任务
                </strong>
              </span>
              <span>
                提炼记忆卡{' '}
                <strong className="font-semibold text-[var(--gr-ink-1)]">
                  {parsedResult.flashcards.length} 张
                </strong>
              </span>
            </div>
          </div>

          {/* 双栏内容区：细线分隔，零套娃盒 */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* 左栏：PageIndex 层级目录树 */}
            <div className="min-w-0 lg:col-span-5 lg:border-r lg:border-[var(--gr-border)] lg:pr-6">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 shrink-0 text-[var(--gr-ai)]" strokeWidth={1.5} aria-hidden="true" />
                  <h4 className="text-[15px] font-semibold text-[var(--gr-ink-1)]">
                    PageIndex 层级目录树
                  </h4>
                </div>
                <span className="tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                  点击节点展开摘要
                </span>
              </div>

              {parsedResult.outline.length > 0 ? (
                <ul className="space-y-1" data-testid="pageindex-outline-tree">
                  {parsedResult.outline.map((node) => (
                    <OutlineTreeItem
                      key={node.id}
                      node={node}
                      depth={0}
                      expandedIds={expandedIds}
                      onToggle={handleToggleOutlineNode}
                    />
                  ))}
                </ul>
              ) : (
                <p className="py-4 text-[14px] text-[var(--gr-ink-2)]">
                  当前文档未检测到多级标题，已直接生成分阶段行动草案。
                </p>
              )}
            </div>

            {/* 右栏：分阶段计划草案 / SM-2 闪卡列表 */}
            <div className="min-w-0 lg:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
                  role="tablist"
                  aria-label="解析产物切换"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === 'stages'}
                    onClick={() => setRightTab('stages')}
                    className={cn(
                      'cursor-pointer rounded-[6px] px-3 py-1 text-[13px] font-medium transition-colors',
                      rightTab === 'stages'
                        ? 'bg-[var(--bg-surface)] text-[var(--gr-ink-1)] shadow-[var(--gr-shadow-control)]'
                        : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                    )}
                  >
                    分阶段计划草案（{parsedResult.stages.length}）
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === 'flashcards'}
                    onClick={() => setRightTab('flashcards')}
                    className={cn(
                      'cursor-pointer rounded-[6px] px-3 py-1 text-[13px] font-medium transition-colors',
                      rightTab === 'flashcards'
                        ? 'bg-[var(--bg-surface)] text-[var(--gr-ink-1)] shadow-[var(--gr-shadow-control)]'
                        : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                    )}
                  >
                    SM-2 记忆卡预览（{parsedResult.flashcards.length}）
                  </button>
                </div>

                <span className="tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                  按每周 {parsedResult.weeklyAvailableMinutes} 分钟排期估算
                </span>
              </div>

              {rightTab === 'stages' ? (
                <div className="divide-y divide-[var(--gr-border)]" data-testid="vault-stages-list">
                  {parsedResult.stages.length > 0 ? (
                    parsedResult.stages.map((stage, stageIdx) => (
                      <div key={stage.id} className="py-3.5 first:pt-1 last:pb-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2">
                            <span className="tabular-nums text-[13px] font-semibold text-[var(--gr-accent-text)]">
                              阶段 {stageIdx + 1}
                            </span>
                            <span className="text-[15px] font-semibold text-[var(--gr-ink-1)]">
                              {stripRedundantStagePrefix(stage.title)}
                            </span>
                          </div>
                          <span className="tabular-nums text-[13px] font-medium text-[var(--gr-ink-2)]">
                            预计 {formatDurationZh(stage.estimatedMinutes)}
                          </span>
                        </div>

                        {stage.summary && (
                          <p className="mt-1 text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                            {stage.summary}
                          </p>
                        )}

                        {stage.tasks.length > 0 && (
                          <ul className="mt-2.5 space-y-1.5 pl-4">
                            {stage.tasks.map((task) => (
                              <li
                                key={task.id}
                                className="flex items-baseline justify-between gap-3 text-[14px] leading-[1.6]"
                              >
                                <span className="min-w-0 break-words text-[var(--gr-ink-1)]">
                                  · {task.title}
                                </span>
                                <span className="shrink-0 tabular-nums text-[13px] text-[var(--gr-ink-3)]">
                                  {task.estimatedMinutes} 分钟
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="py-4 text-[14px] text-[var(--gr-ink-2)]">
                      暂未生成分阶段任务，请补充更详细的章节说明后重新解析。
                    </p>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[var(--gr-border)]" data-testid="vault-flashcards-list">
                  {parsedResult.flashcards.length > 0 ? (
                    parsedResult.flashcards.map((card, index) => (
                      <div key={card.id} className="space-y-1.5 py-3.5 first:pt-1 last:pb-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[14.5px] font-medium leading-[1.55] text-[var(--gr-ink-1)]">
                            <span className="mr-1.5 tabular-nums text-[13px] font-semibold text-[var(--gr-ai)]">
                              问 {index + 1}
                            </span>
                            {card.front}
                          </span>
                          {card.sourceSection && (
                            <span className="shrink-0 text-[13px] text-[var(--gr-ink-3)]">
                              {card.sourceSection}
                            </span>
                          )}
                        </div>
                        <p className="text-[13.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                          <span className="mr-1.5 font-medium text-[var(--gr-ink-3)]">答</span>
                          {card.back}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="py-4 text-[14px] text-[var(--gr-ink-2)]">
                      当前文档未提炼出问答记忆卡。
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 底部双行动按钮 */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gr-border)] pt-5">
            <p className="text-[13.5px] text-[var(--gr-ink-2)]">
              确认内容无误后可一键写入正式目标，或把关键概念沉淀到间隔复习队列。
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleSaveFlashcards()}
                disabled={savingFlashcards || parsedResult.flashcards.length === 0}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-4 text-[13.5px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
              >
                {savingFlashcards ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <BookOpen className="h-4 w-4 text-[var(--gr-ai)]" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>
                  {savedCardsCount !== null
                    ? `已存入 ${savedCardsCount} 张 SM-2 记忆卡`
                    : '存入 SM-2 记忆卡'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleCreateGoal()}
                disabled={creatingGoal}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--gr-cta-bg)] px-5 text-[14px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
              >
                {creatingGoal ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Target className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>
                  {createdGoalId ? '已创建正式目标（再次创建）' : '创建正式目标'}
                </span>
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </section>
  );
}
