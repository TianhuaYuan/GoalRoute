import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  FileCheck2,
  FileJson,
  FileSpreadsheet,
  FileUp,
  Fingerprint,
  Keyboard,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  TICKTICK_SAMPLE_CSV,
  TICKTICK_SAMPLE_FILENAME,
  createTamperedSampleJson,
  exportPortabilityBackup,
  fetchSystemAudit,
  formatPortabilityError,
  importCsvPortability,
  triggerBackupFileDownload,
  verifyPortabilityBackup,
} from './api';
import './portabilityGuide.css';
import type {
  AuditCheckStatus,
  BackupExportResult,
  BackupVerifyResult,
  CsvImportCommitResult,
  CsvImportDryRunResult,
  ImportedTaskPriority,
  PortabilityCenterPanelProps,
  SystemAuditResult,
} from './types';

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return '刚刚';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '刚刚';
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  const ss = String(parsed.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function priorityPillClass(priority: ImportedTaskPriority): string {
  if (priority === '高') return 'gr-pg-pill gr-pg-pill--rose';
  if (priority === '中') return 'gr-pg-pill gr-pg-pill--amber';
  return 'gr-pg-pill gr-pg-pill--neutral';
}

function gradeMeta(grade: SystemAuditResult['grade']): {
  label: string;
  pillClass: string;
  ringStroke: string;
} {
  if (grade === 'excellent') {
    return {
      label: '状态优秀',
      pillClass: 'gr-pg-pill gr-pg-pill--emerald',
      ringStroke: 'var(--gr-emerald)',
    };
  }
  if (grade === 'good') {
    return {
      label: '运行稳健',
      pillClass: 'gr-pg-pill gr-pg-pill--cyan',
      ringStroke: 'var(--gr-cyan)',
    };
  }
  return {
    label: '建议关注',
    pillClass: 'gr-pg-pill gr-pg-pill--amber',
    ringStroke: 'var(--gr-amber)',
  };
}

function AuditStatusIcon({ status }: { status: AuditCheckStatus }) {
  if (status === 'pass') {
    return (
      <CheckCircle2
        size={16}
        strokeWidth={1.5}
        className="gr-pg-audit-status-icon gr-pg-audit-status-icon--pass"
        aria-hidden="true"
      />
    );
  }
  if (status === 'warn') {
    return (
      <AlertTriangle
        size={16}
        strokeWidth={1.5}
        className="gr-pg-audit-status-icon gr-pg-audit-status-icon--warn"
        aria-hidden="true"
      />
    );
  }
  return (
    <XCircle
      size={16}
      strokeWidth={1.5}
      className="gr-pg-audit-status-icon gr-pg-audit-status-icon--fail"
      aria-hidden="true"
    />
  );
}

const RING_RADIUS = 46;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const DIAL_TICKS = Array.from({ length: 12 }, (_, idx) => idx * 30);

const BACKUP_MANIFEST_ITEMS = [
  { label: '目标与里程碑', desc: '全部目标结构与达成进度' },
  { label: '任务与排期清单', desc: '含已迁入与历史完成事项' },
  { label: '专注执行记录', desc: '时长统计与节律分布数据' },
  { label: '复盘与个人记忆', desc: '复盘卡片、偏好与经验' },
] as const;

const SOVEREIGNTY_PLEDGES = [
  {
    id: 'open-format',
    title: '开放 JSON 格式 · 零平台锁定',
    desc: '纯文本 UTF-8 结构化归档，无需专有客户端即可随时阅读、检索或迁移至其他工具。',
  },
  {
    id: 'sha256-proof',
    title: '64 位 SHA-256 完整性指纹',
    desc: '导出时自动对数据主体做规范化摘要计算，文件哪怕改动一个标点也能立即识别。',
  },
  {
    id: 'offline-verify',
    title: '本地离线验真 · 长期留存安心',
    desc: '随时将历史备份拖入核验区，无需上传云端即可现场比对指纹是否完整无损。',
  },
] as const;

export function PortabilityCenterPanel({
  className,
  onDataMutated,
  onReplayOnboarding,
  onOpenShortcuts,
}: PortabilityCenterPanelProps) {
  const goalInputId = useId();
  const csvInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Module 1: CSV Migration State
  const [csvDragActive, setCsvDragActive] = useState(false);
  const [csvContent, setCsvContent] = useState<string>('');
  const [csvFilename, setCsvFilename] = useState<string>('');
  const [dryRunResult, setDryRunResult] = useState<CsvImportDryRunResult | null>(
    null,
  );
  const [targetGoalTitle, setTargetGoalTitle] = useState<string>('');
  const [parsingCsv, setParsingCsv] = useState(false);
  const [committingCsv, setCommittingCsv] = useState(false);
  const [commitResult, setCommitResult] = useState<CsvImportCommitResult | null>(
    null,
  );
  const [committedCurrentDraft, setCommittedCurrentDraft] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);

  // Module 2: Backup Export & Tamper Verification State
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupResult, setBackupResult] = useState<BackupExportResult | null>(
    null,
  );
  const [backupError, setBackupError] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  const [verifyDragActive, setVerifyDragActive] = useState(false);
  const [verifyingBackup, setVerifyingBackup] = useState(false);
  const [verifyResult, setVerifyResult] = useState<BackupVerifyResult | null>(
    null,
  );
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Module 3: System Health Audit State
  const [auditResult, setAuditResult] = useState<SystemAuditResult | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const runSystemAudit = useCallback(async () => {
    setLoadingAudit(true);
    setAuditError(null);
    try {
      const response = await fetchSystemAudit();
      setAuditResult(response.data);
    } catch (error) {
      setAuditError(formatPortabilityError(error));
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    void runSystemAudit();
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [runSystemAudit]);

  /* ==================== CSV Migration Handlers ==================== */

  const runCsvDryRun = useCallback(
    async (
      rawCsv: string,
      filename: string,
      platformHint?: 'ticktick' | 'notion' | 'todoist' | 'generic',
    ) => {
      setParsingCsv(true);
      setCsvError(null);
      setCommitResult(null);
      setCommittedCurrentDraft(false);
      try {
        const response = await importCsvPortability({
          csvContent: rawCsv,
          filename,
          platformHint,
          dryRun: true,
        });
        setCsvContent(rawCsv);
        setCsvFilename(filename);
        setDryRunResult(response.data);
        setTargetGoalTitle(response.data.suggestedGoalTitle);
      } catch (error) {
        setCsvError(formatPortabilityError(error));
      } finally {
        setParsingCsv(false);
      }
    },
    [],
  );

  const handleLoadTickTickSample = useCallback(() => {
    void runCsvDryRun(
      TICKTICK_SAMPLE_CSV,
      TICKTICK_SAMPLE_FILENAME,
      'ticktick',
    );
  }, [runCsvDryRun]);

  const handleCsvFileSelected = useCallback(
    async (file: File) => {
      setCsvError(null);
      try {
        const text = await file.text();
        await runCsvDryRun(text, file.name);
      } catch {
        setCsvError('无法读取该 CSV 文件，请确认文件编码为 UTF-8 且未被占用。');
      }
    },
    [runCsvDryRun],
  );

  const handleCsvInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) {
        void handleCsvFileSelected(file);
      }
      event.target.value = '';
    },
    [handleCsvFileSelected],
  );

  const handleCsvDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setCsvDragActive(true);
  }, []);

  const handleCsvDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setCsvDragActive(false);
  }, []);

  const handleCsvDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setCsvDragActive(false);
      const file = event.dataTransfer.files?.[0];
      if (file) {
        void handleCsvFileSelected(file);
      }
    },
    [handleCsvFileSelected],
  );

  const handleCommitImport = useCallback(async () => {
    if (!csvContent || !dryRunResult || dryRunResult.importableCount === 0) {
      return;
    }
    setCommittingCsv(true);
    setCsvError(null);
    try {
      const response = await importCsvPortability({
        csvContent,
        filename: csvFilename || dryRunResult.filename,
        platformHint: dryRunResult.platform,
        dryRun: false,
        targetGoalTitle: targetGoalTitle.trim() || dryRunResult.suggestedGoalTitle,
      });
      setCommitResult(response.data);
      setCommittedCurrentDraft(true);
      onDataMutated?.({
        importedCount: response.data.importedCount,
        platform: response.data.platform,
      });
      void runSystemAudit();
    } catch (error) {
      setCsvError(formatPortabilityError(error));
    } finally {
      setCommittingCsv(false);
    }
  }, [
    csvContent,
    csvFilename,
    dryRunResult,
    onDataMutated,
    runSystemAudit,
    targetGoalTitle,
  ]);

  const handleResetCsvPreview = useCallback(() => {
    setCsvContent('');
    setCsvFilename('');
    setDryRunResult(null);
    setTargetGoalTitle('');
    setCommitResult(null);
    setCommittedCurrentDraft(false);
    setCsvError(null);
  }, []);

  /* ==================== Backup Export & Verification Handlers ==================== */

  const handleExportBackup = useCallback(async () => {
    setExportingBackup(true);
    setBackupError(null);
    try {
      const response = await exportPortabilityBackup();
      setBackupResult(response.data);
      triggerBackupFileDownload(response.data);
      void runSystemAudit();
    } catch (error) {
      setBackupError(formatPortabilityError(error));
    } finally {
      setExportingBackup(false);
    }
  }, [runSystemAudit]);

  const handleCopySha256 = useCallback(async () => {
    if (!backupResult?.sha256) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(backupResult.sha256);
      }
      setCopiedHash(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedHash(false);
      }, 2200);
    } catch {
      setCopiedHash(false);
    }
  }, [backupResult]);

  const runVerifyBackup = useCallback(
    async (rawJson: string, filename: string) => {
      setVerifyingBackup(true);
      setVerifyError(null);
      try {
        const response = await verifyPortabilityBackup({ rawJson, filename });
        setVerifyResult(response.data);
        void runSystemAudit();
      } catch (error) {
        setVerifyError(formatPortabilityError(error));
      } finally {
        setVerifyingBackup(false);
      }
    },
    [runSystemAudit],
  );

  const handleVerifyCurrentSnapshot = useCallback(() => {
    if (!backupResult) return;
    void runVerifyBackup(backupResult.rawJson, backupResult.filename);
  }, [backupResult, runVerifyBackup]);

  const handleVerifyTamperedSample = useCallback(() => {
    if (!backupResult) return;
    const tamperedJson = createTamperedSampleJson(backupResult.rawJson);
    const tamperedName = backupResult.filename.replace(
      /\.json$/i,
      '-edited.json',
    );
    void runVerifyBackup(tamperedJson, tamperedName);
  }, [backupResult, runVerifyBackup]);

  const handleBackupFileSelected = useCallback(
    async (file: File) => {
      setVerifyError(null);
      try {
        const text = await file.text();
        await runVerifyBackup(text, file.name);
      } catch {
        setVerifyError('无法读取该备份文件，请确认文件未损坏。');
      }
    },
    [runVerifyBackup],
  );

  const handleBackupInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) {
        void handleBackupFileSelected(file);
      }
      event.target.value = '';
    },
    [handleBackupFileSelected],
  );

  const handleVerifyDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setVerifyDragActive(true);
  }, []);

  const handleVerifyDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setVerifyDragActive(false);
  }, []);

  const handleVerifyDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setVerifyDragActive(false);
      const file = event.dataTransfer.files?.[0];
      if (file) {
        void handleBackupFileSelected(file);
      }
    },
    [handleBackupFileSelected],
  );

  /* ==================== Audit Gauge Metrics ==================== */

  const scoreValue = auditResult?.score ?? 0;
  const clampedScore = Math.max(0, Math.min(100, scoreValue));
  const strokeDashoffset =
    RING_CIRCUMFERENCE * (1 - clampedScore / 100);
  const activeGrade = auditResult
    ? gradeMeta(auditResult.grade)
    : gradeMeta('good');
  const passCount = auditResult
    ? auditResult.checks.filter((item) => item.status === 'pass').length
    : 0;

  return (
    <section
      className={`gr-pg-root${className ? ` ${className}` : ''}`}
      aria-labelledby="gr-pg-main-heading"
    >
      {/* Panel Header */}
      <header className="gr-pg-header">
        <div className="gr-pg-header-copy">
          <h1 id="gr-pg-main-heading" className="gr-pg-title">
            数据迁移与主权中心
          </h1>
          <p className="gr-pg-lead">
            把旧工具里的任务无损搬进来，随时导出带 SHA-256 指纹的全量快照，并持续掌握系统健康状态。
          </p>
        </div>

        {(onOpenShortcuts || onReplayOnboarding) && (
          <div className="gr-pg-header-actions">
            {onOpenShortcuts && (
              <button
                type="button"
                className="gr-pg-btn gr-pg-btn--secondary"
                onClick={onOpenShortcuts}
              >
                <Keyboard size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>查看快捷键图谱</span>
                <kbd className="gr-pg-kbd">?</kbd>
              </button>
            )}
            {onReplayOnboarding && (
              <button
                type="button"
                className="gr-pg-btn gr-pg-btn--secondary"
                onClick={onReplayOnboarding}
              >
                <Compass size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>重放 60 秒导览</span>
              </button>
            )}
          </div>
        )}
      </header>

      {/* Card 1: Old-Tool 1-Step CSV Migration */}
      <article
        className="gr-pg-card"
        data-testid="portability-migration-card"
        aria-labelledby="gr-pg-migration-heading"
      >
        <div className="gr-pg-card-head">
          <div className="gr-pg-card-head-top">
            <div className="gr-pg-card-title-row">
              <span className="gr-pg-icon-badge gr-pg-icon-badge--accent">
                <FileSpreadsheet size={16} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <h2 id="gr-pg-migration-heading" className="gr-pg-card-title">
                老工具 1 步搬家
              </h2>
            </div>

            <div
              className="gr-pg-card-head-extra gr-pg-platform-strip"
              aria-label="支持迁移的平台"
            >
              <span className="gr-pg-platform-tag">滴答清单</span>
              <span className="gr-pg-platform-tag">Notion</span>
              <span className="gr-pg-platform-tag">Todoist</span>
            </div>
          </div>

          <p className="gr-pg-card-desc">
            直接拖入从滴答清单、Notion 或 Todoist 导出的 CSV 表格，系统会自动识别字段、去重并展示待迁入清单，由你确认后再写入。
          </p>
        </div>

        <div
          className={`gr-pg-dropzone${csvDragActive ? ' gr-pg-dropzone--active' : ''}`}
          data-testid="csv-import-dropzone"
          onDragEnter={handleCsvDragOver}
          onDragOver={handleCsvDragOver}
          onDragLeave={handleCsvDragLeave}
          onDrop={handleCsvDrop}
        >
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="gr-pg-sr-only"
            aria-label="选择要迁入的 CSV 任务文件"
            onChange={handleCsvInputChange}
          />
          <div className="gr-pg-dropzone-row">
            <div className="gr-pg-dropzone-copy">
              <FileUp
                size={16}
                strokeWidth={1.5}
                className="gr-pg-dropzone-icon"
                aria-hidden="true"
              />
              <div>
                <p className="gr-pg-dropzone-title">
                  {csvDragActive
                    ? '松开鼠标即可解析此 CSV 表格'
                    : '拖拽 .csv 文件到此区域，或从本地选取文件'}
                </p>
                <p className="gr-pg-dropzone-hint">
                  先解析预览、绝不直接覆盖；也可载入内置的 8 条真实中文任务样本体验完整迁入流程。
                </p>
              </div>
            </div>

            <div className="gr-pg-dropzone-actions">
              <button
                type="button"
                className="gr-pg-btn gr-pg-btn--secondary"
                disabled={parsingCsv || committingCsv}
                onClick={() => csvInputRef.current?.click()}
              >
                <Upload size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>选择 CSV 文件</span>
              </button>
              <button
                type="button"
                className={`gr-pg-btn ${
                  dryRunResult ? 'gr-pg-btn--secondary' : 'gr-pg-btn--primary'
                }`}
                disabled={parsingCsv || committingCsv}
                onClick={handleLoadTickTickSample}
              >
                <FileSpreadsheet size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  {parsingCsv
                    ? '正在解析字段...'
                    : '一键载入滴答清单真实示例 CSV'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {csvError && (
          <div className="gr-pg-notice gr-pg-notice--rose" role="alert">
            <ShieldAlert
              size={16}
              strokeWidth={1.5}
              className="gr-pg-notice-icon"
              aria-hidden="true"
            />
            <div className="gr-pg-notice-body">
              <p className="gr-pg-notice-title">迁入处理未能完成</p>
              <p className="gr-pg-notice-text">{csvError}</p>
            </div>
          </div>
        )}

        {commitResult && (
          <div
            className="gr-pg-notice gr-pg-notice--emerald"
            role="status"
            aria-live="polite"
            data-testid="csv-commit-success"
          >
            <CheckCircle2
              size={16}
              strokeWidth={1.5}
              className="gr-pg-notice-icon"
              aria-hidden="true"
            />
            <div className="gr-pg-notice-body">
              <p className="gr-pg-notice-title">
                迁入完成 · {commitResult.importedCount} 条任务已写入 GoalRoute
              </p>
              <p className="gr-pg-notice-text">
                {commitResult.message}（来源：{commitResult.platformLabel}，时间{' '}
                <span className="gr-pg-nums">
                  {formatTimeShort(commitResult.importedAt)}
                </span>
                ）
              </p>
            </div>
          </div>
        )}

        {dryRunResult && (
          <div
            className="gr-pg-preview-section"
            data-testid="csv-dryrun-preview"
          >
            <div className="gr-pg-preview-summary">
              <div className="gr-pg-preview-meta">
                <span className="gr-pg-pill gr-pg-pill--emerald">
                  <CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>已识别：{dryRunResult.platformLabel}</span>
                </span>
                <span className="gr-pg-pill gr-pg-pill--cyan gr-pg-nums">
                  匹配度 {Math.round(dryRunResult.confidence * 100)}%
                </span>
                <span className="gr-pg-meta-text gr-pg-nums">
                  文件 <span className="gr-pg-mono">{dryRunResult.filename}</span> · 共{' '}
                  {dryRunResult.totalRows} 行，可迁入 {dryRunResult.importableCount} 项
                  {dryRunResult.skippedCount > 0
                    ? `，已忽略 ${dryRunResult.skippedCount} 项`
                    : ''}
                </span>
              </div>

              <button
                type="button"
                className="gr-pg-btn gr-pg-btn--ghost gr-pg-btn--compact"
                onClick={handleResetCsvPreview}
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>清空预览</span>
              </button>
            </div>

            {dryRunResult.warnings.length > 0 && (
              <div className="gr-pg-notice gr-pg-notice--amber" role="status">
                <AlertTriangle
                  size={16}
                  strokeWidth={1.5}
                  className="gr-pg-notice-icon"
                  aria-hidden="true"
                />
                <div className="gr-pg-notice-body">
                  <p className="gr-pg-notice-title">解析提示</p>
                  <p className="gr-pg-notice-text">
                    {dryRunResult.warnings.join(' ')}
                  </p>
                </div>
              </div>
            )}

            {dryRunResult.fieldMappings.length > 0 && (
              <div>
                <h3 className="gr-pg-subhead">字段自动映射</h3>
                <div
                  className="gr-pg-mapping-list"
                  style={{ marginTop: 10 }}
                  aria-label="CSV 字段映射清单"
                >
                  {dryRunResult.fieldMappings.map((mapping) => (
                    <span
                      key={`${mapping.sourceColumn}-${mapping.targetField}`}
                      className={`gr-pg-mapping-chip${
                        mapping.matched ? '' : ' gr-pg-mapping-chip--unmapped'
                      }`}
                    >
                      <span>{mapping.sourceColumn}</span>
                      <ArrowRight
                        size={16}
                        strokeWidth={1.5}
                        className="gr-pg-mapping-arrow"
                        aria-hidden="true"
                      />
                      <span className="gr-pg-mapping-target">
                        {mapping.targetLabel}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {dryRunResult.tasks.length > 0 && (
              <div className="gr-pg-table-wrap">
                <table className="gr-pg-table">
                  <thead>
                    <tr>
                      <th scope="col">待迁入任务</th>
                      <th scope="col">所属清单</th>
                      <th scope="col">截止日期</th>
                      <th scope="col">优先级</th>
                      <th scope="col">预计耗时</th>
                      <th scope="col">状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dryRunResult.tasks.map((task) => (
                      <tr key={task.id}>
                        <td className="gr-pg-task-cell">
                          <span className="gr-pg-task-title">{task.title}</span>
                          {task.tags.length > 0 && (
                            <div className="gr-pg-task-tags">
                              {task.tags.map((tag) => (
                                <span key={tag} className="gr-pg-task-tag">
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="gr-pg-cell-nowrap gr-pg-cell-muted">
                          {task.listName}
                        </td>
                        <td className="gr-pg-cell-nowrap gr-pg-nums gr-pg-cell-muted">
                          {task.dueDate ?? '未设定'}
                        </td>
                        <td className="gr-pg-cell-nowrap">
                          <span className={priorityPillClass(task.priority)}>
                            {task.priority}优先
                          </span>
                        </td>
                        <td className="gr-pg-cell-nowrap gr-pg-nums gr-pg-cell-muted">
                          {task.plannedMinutes} 分钟
                        </td>
                        <td className="gr-pg-cell-nowrap">
                          <span
                            className={
                              task.status === 'COMPLETED'
                                ? 'gr-pg-pill gr-pg-pill--emerald'
                                : 'gr-pg-pill gr-pg-pill--neutral'
                            }
                          >
                            {task.status === 'COMPLETED' ? '已完成' : '待开始'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="gr-pg-commit-bar">
              <div className="gr-pg-field">
                <label htmlFor={goalInputId} className="gr-pg-label">
                  归入目标名称
                </label>
                <input
                  id={goalInputId}
                  type="text"
                  className="gr-pg-input"
                  value={targetGoalTitle}
                  onChange={(event) => {
                    setTargetGoalTitle(event.target.value);
                    if (committedCurrentDraft) {
                      setCommittedCurrentDraft(false);
                    }
                  }}
                  placeholder="输入目标名称，方便后续在计划页统一追踪"
                />
              </div>

              <button
                type="button"
                className={`gr-pg-btn ${
                  committedCurrentDraft
                    ? 'gr-pg-btn--secondary'
                    : 'gr-pg-btn--primary'
                }`}
                disabled={
                  committingCsv ||
                  committedCurrentDraft ||
                  dryRunResult.importableCount === 0
                }
                onClick={handleCommitImport}
              >
                {committedCurrentDraft ? (
                  <Check size={16} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>
                  {committingCsv
                    ? '正在安全迁入...'
                    : committedCurrentDraft
                      ? '已完成本次迁入'
                      : '确认迁入我的 GoalRoute'}
                </span>
              </button>
            </div>
          </div>
        )}
      </article>

      {/* Lower Grid: Backup Sovereignty (Left) + System Health Radar (Right) */}
      <div className="gr-pg-lower-grid">
        {/* Card 2: Data Sovereignty Backup & Tamper Verification */}
        <article
          className="gr-pg-card"
          data-testid="portability-backup-card"
          aria-labelledby="gr-pg-backup-heading"
        >
          <div className="gr-pg-card-head">
            <div className="gr-pg-card-head-top">
              <div className="gr-pg-card-title-row">
                <span className="gr-pg-icon-badge gr-pg-icon-badge--emerald">
                  <ShieldCheck size={16} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <h2 id="gr-pg-backup-heading" className="gr-pg-card-title">
                  数据主权备份与防篡改校验
                </h2>
              </div>
              <div className="gr-pg-card-head-extra">
                <span className="gr-pg-platform-tag gr-pg-mono">JSON · SHA-256</span>
              </div>
            </div>
            <p className="gr-pg-card-desc">
              你的目标、任务、专注记录与复盘记忆完全归你所有。随时下载标准 JSON 全量备份，并通过真实 SHA-256 指纹核验文件是否被改动。
            </p>
          </div>

          <div className="gr-pg-backup-actions">
            <button
              type="button"
              className="gr-pg-btn gr-pg-btn--primary"
              disabled={exportingBackup}
              onClick={handleExportBackup}
            >
              <Download size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>
                {exportingBackup
                  ? '正在生成 SHA-256 快照...'
                  : '一键下载全量备份快照'}
              </span>
            </button>

            {backupResult && (
              <>
                <button
                  type="button"
                  className="gr-pg-btn gr-pg-btn--secondary"
                  disabled={verifyingBackup}
                  onClick={handleVerifyCurrentSnapshot}
                >
                  <FileCheck2 size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>立即复验此备份</span>
                </button>
                <button
                  type="button"
                  className="gr-pg-btn gr-pg-btn--subtle"
                  disabled={verifyingBackup}
                  onClick={handleVerifyTamperedSample}
                >
                  <ShieldAlert size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>体验防篡改校验</span>
                </button>
              </>
            )}
          </div>

          {backupError && (
            <div className="gr-pg-notice gr-pg-notice--rose" role="alert">
              <ShieldAlert
                size={16}
                strokeWidth={1.5}
                className="gr-pg-notice-icon"
                aria-hidden="true"
              />
              <div className="gr-pg-notice-body">
                <p className="gr-pg-notice-title">备份导出失败</p>
                <p className="gr-pg-notice-text">{backupError}</p>
              </div>
            </div>
          )}

          {!backupResult && (
            <div className="gr-pg-manifest-panel">
              <div className="gr-pg-manifest-head">
                <h3 className="gr-pg-subhead">备份快照包含的个人资产</h3>
                <span className="gr-pg-audit-meta gr-pg-mono">
                  goalroute-backup-YYYY-MM-DD.json
                </span>
              </div>
              <div className="gr-pg-manifest-grid">
                {BACKUP_MANIFEST_ITEMS.map((item) => (
                  <div key={item.label} className="gr-pg-manifest-item">
                    <CheckCircle2
                      size={16}
                      strokeWidth={1.5}
                      className="gr-pg-manifest-item-icon"
                      aria-hidden="true"
                    />
                    <div>
                      <span className="gr-pg-manifest-item-strong">
                        {item.label}
                      </span>
                      <span>：{item.desc}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {backupResult && (
            <div
              className="gr-pg-snapshot-panel"
              data-testid="backup-export-summary"
            >
              <div className="gr-pg-snapshot-head">
                <span className="gr-pg-filename">{backupResult.filename}</span>
                <span className="gr-pg-audit-meta gr-pg-nums">
                  {formatByteSize(backupResult.byteSize)} · 导出于{' '}
                  {formatTimeShort(backupResult.exportedAt)}
                </span>
              </div>

              <div>
                <div className="gr-pg-hash-header">
                  <span className="gr-pg-hash-label">
                    SHA-256 完整性指纹（64 位）
                  </span>
                  <button
                    type="button"
                    className="gr-pg-btn gr-pg-btn--ghost gr-pg-btn--compact"
                    onClick={handleCopySha256}
                  >
                    {copiedHash ? (
                      <Check size={16} strokeWidth={1.5} aria-hidden="true" />
                    ) : (
                      <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
                    )}
                    <span>{copiedHash ? '已复制指纹' : '复制指纹'}</span>
                  </button>
                </div>
                <code
                  className="gr-pg-hash-code"
                  data-testid="backup-sha256-value"
                  style={{ marginTop: 6 }}
                >
                  {backupResult.sha256}
                </code>
              </div>

              <div
                className="gr-pg-stats-grid"
                aria-label="本次快照包含的资产统计"
              >
                <div className="gr-pg-stat-cell">
                  <span className="gr-pg-stat-value">
                    {backupResult.stats.goals}
                  </span>
                  <span className="gr-pg-stat-label">目标</span>
                </div>
                <div className="gr-pg-stat-cell">
                  <span className="gr-pg-stat-value">
                    {backupResult.stats.tasks}
                  </span>
                  <span className="gr-pg-stat-label">任务</span>
                </div>
                <div className="gr-pg-stat-cell">
                  <span className="gr-pg-stat-value">
                    {backupResult.stats.executionLogs}
                  </span>
                  <span className="gr-pg-stat-label">专注记录</span>
                </div>
                <div className="gr-pg-stat-cell">
                  <span className="gr-pg-stat-value">
                    {backupResult.stats.reviewCards}
                  </span>
                  <span className="gr-pg-stat-label">复盘卡</span>
                </div>
                <div className="gr-pg-stat-cell">
                  <span className="gr-pg-stat-value">
                    {backupResult.stats.memoryNodes}
                  </span>
                  <span className="gr-pg-stat-label">记忆节点</span>
                </div>
              </div>
            </div>
          )}

          <hr className="gr-pg-divider" />

          <div className="gr-pg-verify-section">
            <h3 className="gr-pg-subhead">防篡改完整性核验</h3>

            <div
              className={`gr-pg-dropzone gr-pg-dropzone--compact${
                verifyDragActive ? ' gr-pg-dropzone--active' : ''
              }`}
              data-testid="backup-verify-dropzone"
              onDragEnter={handleVerifyDragOver}
              onDragOver={handleVerifyDragOver}
              onDragLeave={handleVerifyDragLeave}
              onDrop={handleVerifyDrop}
            >
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                className="gr-pg-sr-only"
                aria-label="上传 JSON 备份快照文件进行防篡改校验"
                onChange={handleBackupInputChange}
              />
              <div className="gr-pg-dropzone-row">
                <div className="gr-pg-dropzone-copy">
                  <ShieldCheck
                    size={16}
                    strokeWidth={1.5}
                    className="gr-pg-dropzone-icon"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="gr-pg-dropzone-title">
                      {verifyDragActive
                        ? '松开鼠标立即核验备份指纹'
                        : '拖回任意 .json 备份文件，现场重算 SHA-256 指纹'}
                    </p>
                    <p className="gr-pg-dropzone-hint">
                      即使只改动了备份里的一个标点符号，也会立即触发篡改警报。
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  className="gr-pg-btn gr-pg-btn--secondary"
                  disabled={verifyingBackup}
                  onClick={() => backupInputRef.current?.click()}
                >
                  <Upload size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {verifyingBackup ? '正在核验...' : '选择备份文件校验'}
                  </span>
                </button>
              </div>
            </div>

            {verifyError && (
              <div className="gr-pg-notice gr-pg-notice--rose" role="alert">
                <ShieldAlert
                  size={16}
                  strokeWidth={1.5}
                  className="gr-pg-notice-icon"
                  aria-hidden="true"
                />
                <div className="gr-pg-notice-body">
                  <p className="gr-pg-notice-title">核验未能完成</p>
                  <p className="gr-pg-notice-text">{verifyError}</p>
                </div>
              </div>
            )}

            {verifyResult && (
              <div
                className={`gr-pg-verify-result gr-pg-verify-result--${verifyResult.status}`}
                role="status"
                aria-live="polite"
                data-testid="backup-verify-result"
              >
                <div className="gr-pg-verify-head">
                  {verifyResult.status === 'verified' ? (
                    <span className="gr-pg-pill gr-pg-pill--emerald">
                      <ShieldCheck
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>完整性验证通过</span>
                    </span>
                  ) : verifyResult.status === 'tampered' ? (
                    <span className="gr-pg-pill gr-pg-pill--rose">
                      <ShieldAlert
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>检测到篡改</span>
                    </span>
                  ) : (
                    <span className="gr-pg-pill gr-pg-pill--amber">
                      <AlertTriangle
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>文件格式无法识别</span>
                    </span>
                  )}

                  <span className="gr-pg-filename">{verifyResult.filename}</span>
                </div>

                <p className="gr-pg-verify-detail">{verifyResult.detail}</p>

                {(verifyResult.declaredSha256 ||
                  verifyResult.computedSha256) && (
                  <div className="gr-pg-hash-compare">
                    <div className="gr-pg-hash-row">
                      <span className="gr-pg-hash-row-label">
                        文件声明指纹
                      </span>
                      <code className="gr-pg-hash-row-value">
                        {verifyResult.declaredSha256 ?? '未提供'}
                      </code>
                    </div>
                    <div className="gr-pg-hash-row">
                      <span className="gr-pg-hash-row-label">
                        实时重算指纹
                      </span>
                      <code
                        className={`gr-pg-hash-row-value ${
                          verifyResult.status === 'verified'
                            ? 'gr-pg-hash-row-value--match'
                            : 'gr-pg-hash-row-value--mismatch'
                        }`}
                      >
                        {verifyResult.computedSha256 ?? '无法计算'}
                      </code>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!verifyResult && (
              <ul className="gr-pg-pledge-list" aria-label="数据主权与离线零锁定保障">
                {SOVEREIGNTY_PLEDGES.map((pledge, index) => (
                  <li key={pledge.id} className="gr-pg-pledge-item">
                    {index === 0 ? (
                      <FileJson
                        size={16}
                        strokeWidth={1.5}
                        className="gr-pg-pledge-icon"
                        aria-hidden="true"
                      />
                    ) : index === 1 ? (
                      <Fingerprint
                        size={16}
                        strokeWidth={1.5}
                        className="gr-pg-pledge-icon"
                        aria-hidden="true"
                      />
                    ) : (
                      <Lock
                        size={16}
                        strokeWidth={1.5}
                        className="gr-pg-pledge-icon"
                        aria-hidden="true"
                      />
                    )}
                    <div className="gr-pg-pledge-copy">
                      <span className="gr-pg-pledge-title">{pledge.title}</span>
                      <p className="gr-pg-pledge-desc">{pledge.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </article>

        {/* Card 3: System Health Radar */}
        <article
          className="gr-pg-card"
          data-testid="portability-audit-card"
          aria-labelledby="gr-pg-audit-heading"
        >
          <div className="gr-pg-card-head">
            <div className="gr-pg-card-head-top">
              <div className="gr-pg-card-title-row">
                <span className="gr-pg-icon-badge gr-pg-icon-badge--ai">
                  <Activity size={16} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <h2 id="gr-pg-audit-heading" className="gr-pg-card-title">
                  系统自检健康雷达
                </h2>
              </div>

              <div className="gr-pg-card-head-extra">
                <button
                  type="button"
                  className="gr-pg-btn gr-pg-btn--secondary gr-pg-btn--compact"
                  disabled={loadingAudit}
                  onClick={() => void runSystemAudit()}
                >
                  <RefreshCw
                    size={16}
                    strokeWidth={1.5}
                    className={loadingAudit ? 'gr-pg-spin' : undefined}
                    aria-hidden="true"
                  />
                  <span>{loadingAudit ? '体检中...' : '重新体检'}</span>
                </button>
              </div>
            </div>

            <p className="gr-pg-card-desc">
              从备份留存、迁移结构、专注容量与清单整洁度 6 个维度持续体检，用直观建议帮你保持清爽节奏。
            </p>
          </div>

          {auditError && (
            <div className="gr-pg-notice gr-pg-notice--rose" role="alert">
              <ShieldAlert
                size={16}
                strokeWidth={1.5}
                className="gr-pg-notice-icon"
                aria-hidden="true"
              />
              <div className="gr-pg-notice-body">
                <p className="gr-pg-notice-title">健康体检暂时不可用</p>
                <p className="gr-pg-notice-text">{auditError}</p>
              </div>
            </div>
          )}

          {auditResult && (
            <>
              <div className="gr-pg-audit-hero">
                <div
                  className="gr-pg-ring-wrap"
                  role="img"
                  aria-label={`系统自检健康得分 ${auditResult.score} 分，满分 100 分`}
                >
                  <svg
                    className="gr-pg-ring-svg"
                    viewBox="0 0 136 136"
                    aria-hidden="true"
                  >
                    <g>
                      {DIAL_TICKS.map((deg) => {
                        const isCardinal = deg % 90 === 0;
                        return (
                          <line
                            key={deg}
                            x1="68"
                            y1={isCardinal ? '3.5' : '5'}
                            x2="68"
                            y2={isCardinal ? '10' : '9'}
                            stroke="var(--gr-ink-3)"
                            strokeOpacity={isCardinal ? '0.72' : '0.42'}
                            strokeWidth={isCardinal ? '1.75' : '1.25'}
                            strokeLinecap="round"
                            transform={`rotate(${deg} 68 68)`}
                          />
                        );
                      })}
                    </g>
                    <circle
                      cx="68"
                      cy="68"
                      r={RING_RADIUS}
                      fill="none"
                      stroke="var(--gr-border-strong)"
                      strokeWidth="7.5"
                    />
                    <circle
                      className="gr-pg-ring-arc"
                      cx="68"
                      cy="68"
                      r={RING_RADIUS}
                      fill="none"
                      stroke={activeGrade.ringStroke}
                      strokeWidth="7.5"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={strokeDashoffset}
                      transform="rotate(-90 68 68)"
                    />
                  </svg>
                  <div className="gr-pg-ring-center">
                    <span
                      className="gr-pg-ring-score"
                      data-testid="audit-health-score"
                    >
                      {auditResult.score}
                    </span>
                    <span className="gr-pg-ring-unit">/ 100 分</span>
                  </div>
                </div>

                <div className="gr-pg-audit-summary-box">
                  <div className="gr-pg-audit-summary-top">
                    <span className={activeGrade.pillClass}>
                      {activeGrade.label}
                    </span>
                    <span className="gr-pg-audit-meta">
                      已通过 {passCount} / {auditResult.checks.length} 项
                    </span>
                  </div>
                  <p className="gr-pg-card-desc">{auditResult.summary}</p>
                  <span className="gr-pg-audit-meta">
                    最近体检：{formatTimeShort(auditResult.auditedAt)}
                  </span>
                </div>
              </div>

              <ul
                className="gr-pg-audit-list"
                data-testid="system-audit-checks"
              >
                {auditResult.checks.map((check) => (
                  <li key={check.id} className="gr-pg-audit-item">
                    <AuditStatusIcon status={check.status} />
                    <div className="gr-pg-audit-content">
                      <div className="gr-pg-audit-row">
                        <span className="gr-pg-audit-item-title">
                          {check.title}
                        </span>
                        <span
                          className={`gr-pg-audit-item-metric gr-pg-audit-item-metric--${check.status}`}
                        >
                          {check.metric}
                        </span>
                      </div>
                      <p className="gr-pg-audit-item-detail">{check.detail}</p>
                      {check.recommendation && (
                        <p className="gr-pg-audit-rec">
                          {check.recommendation}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </article>
      </div>
    </section>
  );
}
