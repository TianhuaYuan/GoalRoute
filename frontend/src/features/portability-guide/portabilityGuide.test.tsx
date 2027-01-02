import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GOALROUTE_SHORTCUTS,
  ONBOARDING_TOUR_STEPS,
  ONBOARDING_TOUR_STORAGE_KEY,
  OnboardingTourOverlay,
  PortabilityApiError,
  PortabilityCenterPanel,
  ShortcutAtlasModal,
  TICKTICK_SAMPLE_CSV,
  computeSha256Hex,
  createTamperedSampleJson,
  exportPortabilityBackup,
  fetchSystemAudit,
  hasCompletedOnboardingTour,
  importCsvPortability,
  markOnboardingTourCompleted,
  parseCsvPortabilityLocal,
  resetOnboardingTour,
  resetPortabilityLocalState,
  verifyPortabilityBackup,
} from './index';

const FORBIDDEN_EMOJI_RE = /\p{Extended_Pictographic}/u;
const FORBIDDEN_JARGON_RE =
  /\b(mock|CAS|ULID|Confirm Apply|Alabaster|Obsidian)\b|离线模拟器|模拟器|演示\s*·/i;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function clearCookies(): void {
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; path=/';
  document.cookie = 'gr_csrf=; Max-Age=0; path=/';
}

function mockFallbackApi(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/auth/csrf')) {
      document.cookie = 'XSRF-TOKEN=test-xsrf-token-123; path=/';
      return new Response(null, { status: 204 });
    }
    return jsonResponse({ detail: 'Not found' }, 404);
  });
}

function makeFileWithText(content: string, name: string, type: string): File {
  const file = new File([content], name, { type });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', {
      value: async () => content,
    });
  }
  return file;
}

describe('Portability & Guide API · SHA-256 / CSV / CSRF / Fallback Contracts', () => {
  beforeEach(() => {
    resetPortabilityLocalState();
    clearCookies();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearCookies();
    localStorage.clear();
  });

  it('computes real FIPS 180-4 SHA-256 digests with both WebCrypto and pure-TS fallback', async () => {
    const emptyDigest = await computeSha256Hex('');
    expect(emptyDigest).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );

    const abcDigest = await computeSha256Hex('abc');
    expect(abcDigest).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );

    // Force pure TypeScript fallback by temporarily removing crypto.subtle
    const originalCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: undefined,
    });
    try {
      expect(await computeSha256Hex('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
      const cjkDigest = await computeSha256Hex('数据主权备份校验');
      expect(cjkDigest).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', {
        configurable: true,
        value: originalCrypto,
      });
    }
  });

  it('parses TickTick sample CSV accurately with 7 TODO and 1 COMPLETED tasks (regression for 未完成)', () => {
    const parsed = parseCsvPortabilityLocal({
      csvContent: TICKTICK_SAMPLE_CSV,
      filename: 'ticktick-export-sample.csv',
    });

    expect(parsed.platform).toBe('ticktick');
    expect(parsed.totalRows).toBe(8);
    expect(parsed.importableCount).toBe(8);
    expect(parsed.tasks.filter((t) => t.status === 'TODO')).toHaveLength(7);
    expect(parsed.tasks.filter((t) => t.status === 'COMPLETED')).toHaveLength(1);
    expect(parsed.fieldMappings.some((m) => m.targetField === 'title' && m.matched)).toBe(true);
    expect(parsed.fieldMappings.some((m) => m.targetField === 'dueDate' && m.matched)).toBe(true);
  });

  it('parses Notion and Todoist CSV formats with deduplication and section mapping', () => {
    const notionCsv = [
      'Name,Status,Due,Priority,Project,Tags',
      '撰写毕业论文摘要,In Progress,2026-05-20,High,毕业设计,"论文,写作"',
      '撰写毕业论文摘要,In Progress,2026-05-20,High,毕业设计,"论文,写作"',
      '整理实验代码仓库,Done,2026-05-12,Medium,毕业设计,工程',
      '核对图表格式,Incomplete,2026-05-22,Low,毕业设计,排版',
    ].join('\n');

    const notionResult = parseCsvPortabilityLocal({
      csvContent: notionCsv,
      filename: 'notion-tasks.csv',
    });
    expect(notionResult.platform).toBe('notion');
    expect(notionResult.importableCount).toBe(3);
    expect(notionResult.duplicateCount).toBe(1);
    expect(notionResult.tasks[0].status).toBe('TODO');
    expect(notionResult.tasks[1].status).toBe('COMPLETED');
    expect(notionResult.tasks[2].status).toBe('TODO');

    const todoistCsv = [
      'TYPE,CONTENT,PRIORITY,INDENT,DATE,DATE_LANG',
      'section,秋招算法准备,,,',
      'task,刷完二叉树高频题,1,1,2026-05-18,zh',
      'task,整理系统设计笔记,4,1,2026-05-19,zh',
    ].join('\n');

    const todoistResult = parseCsvPortabilityLocal({
      csvContent: todoistCsv,
      filename: 'todoist-export.csv',
    });
    expect(todoistResult.platform).toBe('todoist');
    expect(todoistResult.importableCount).toBe(2);
    expect(todoistResult.tasks[0].listName).toBe('秋招算法准备');
    expect(todoistResult.tasks[0].priority).toBe('高');
    expect(todoistResult.tasks[1].priority).toBe('低');
  });

  it('sends credentials: include + X-XSRF-TOKEN (auto-fetching /auth/csrf when missing) and dispatches goalroute:data-mutated', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        document.cookie = 'gr_csrf=csrf-from-endpoint-999; path=/';
        return new Response(null, { status: 204 });
      }
      if (url.includes('/portability/import-csv')) {
        return jsonResponse(
          {
            imported: true,
            platform: 'ticktick',
            platformLabel: '滴答清单 (TickTick)',
            goalId: 'goal_api_1',
            goalTitle: '后端实测目标',
            importedCount: 8,
            skippedCount: 0,
            importedAt: '2026-05-10T10:00:00.000Z',
            message: '已迁入 8 条任务',
          },
          200,
        );
      }
      return jsonResponse({}, 404);
    });

    const mutatedHandler = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedHandler);

    try {
      const res = await importCsvPortability({
        csvContent: TICKTICK_SAMPLE_CSV,
        filename: 'ticktick-export-sample.csv',
        dryRun: false,
        targetGoalTitle: '后端实测目标',
      });

      expect(res.source).toBe('api');
      expect(res.data.importedCount).toBe(8);

      const csrfCall = fetchSpy.mock.calls.find(([url]) => String(url).includes('/auth/csrf'));
      expect(csrfCall).toBeDefined();
      expect((csrfCall?.[1] as RequestInit)?.credentials).toBe('include');

      const postCall = fetchSpy.mock.calls.find(([url]) =>
        String(url).includes('/portability/import-csv'),
      );
      expect(postCall).toBeDefined();
      const postInit = postCall?.[1] as RequestInit;
      expect(postInit.method).toBe('POST');
      expect(postInit.credentials).toBe('include');
      expect((postInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe(
        'csrf-from-endpoint-999',
      );

      expect(mutatedHandler).toHaveBeenCalledTimes(1);
      const customEvt = mutatedHandler.mock.calls[0][0] as CustomEvent;
      expect(customEvt.detail).toMatchObject({
        source: 'portability-import-csv',
        importedCount: 8,
        platform: 'ticktick',
      });
    } finally {
      window.removeEventListener('goalroute:data-mutated', mutatedHandler);
    }
  });

  it('rethrows 401/403/409/422/500 business errors without silently falling back', async () => {
    document.cookie = 'XSRF-TOKEN=valid-token; path=/';
    for (const status of [401, 403, 409, 422, 500]) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        jsonResponse({ error: { code: `ERR_${status}`, message: `Error ${status}` } }, status),
      );
      await expect(
        importCsvPortability({
          csvContent: TICKTICK_SAMPLE_CSV,
          dryRun: true,
        }),
      ).rejects.toMatchObject({
        name: 'PortabilityApiError',
        status,
      });
    }
    expect(new PortabilityApiError(403, 'FORBIDDEN', 'Denied').status).toBe(403);
  });

  it('exports real SHA-256 backup and distinguishes verified, tampered, and invalid_format snapshots', async () => {
    mockFallbackApi();

    const exported = await exportPortabilityBackup();
    expect(exported.source).toBe('local');
    expect(exported.data.filename).toMatch(/^goalroute-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(exported.data.sha256).toMatch(/^[a-f0-9]{64}$/);

    const validCheck = await verifyPortabilityBackup({
      rawJson: exported.data.rawJson,
      filename: exported.data.filename,
    });
    expect(validCheck.data.valid).toBe(true);
    expect(validCheck.data.status).toBe('verified');
    expect(validCheck.data.declaredSha256).toBe(validCheck.data.computedSha256);

    const tamperedJson = createTamperedSampleJson(exported.data.rawJson);
    const tamperedCheck = await verifyPortabilityBackup({
      rawJson: tamperedJson,
      filename: 'tampered.json',
    });
    expect(tamperedCheck.data.valid).toBe(false);
    expect(tamperedCheck.data.status).toBe('tampered');
    expect(tamperedCheck.data.declaredSha256).not.toBe(tamperedCheck.data.computedSha256);

    const invalidCheck = await verifyPortabilityBackup({
      rawJson: '{ broken json',
      filename: 'broken.json',
    });
    expect(invalidCheck.data.valid).toBe(false);
    expect(invalidCheck.data.status).toBe('invalid_format');
  });

  it('returns 6 system health audit checks and dynamically updates score across import/backup/verify', async () => {
    mockFallbackApi();

    const initial = await fetchSystemAudit();
    expect(initial.data.checks).toHaveLength(6);
    expect(initial.data.score).toBe(88);

    await importCsvPortability({
      csvContent: TICKTICK_SAMPLE_CSV,
      dryRun: false,
    });
    const afterImport = await fetchSystemAudit();
    expect(afterImport.data.score).toBe(92);

    const backup = await exportPortabilityBackup();
    const afterBackup = await fetchSystemAudit();
    expect(afterBackup.data.score).toBe(96);

    await verifyPortabilityBackup({ rawJson: backup.data.rawJson });
    const afterVerified = await fetchSystemAudit();
    expect(afterVerified.data.score).toBe(100);

    await verifyPortabilityBackup({
      rawJson: createTamperedSampleJson(backup.data.rawJson),
    });
    const afterTampered = await fetchSystemAudit();
    expect(afterTampered.data.score).toBe(88);
  });
});

describe('PortabilityCenterPanel · Migration, Backup Verification & Health Radar UI', () => {
  beforeEach(() => {
    resetPortabilityLocalState();
    clearCookies();
    document.cookie = 'XSRF-TOKEN=panel-csrf-token; path=/';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mockFallbackApi();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearCookies();
  });

  it('loads TickTick sample CSV, renders 7 待开始 + 1 已完成, commits with CSRF & data-mutated event, and locks duplicate submit', async () => {
    const onDataMutated = vi.fn();
    const onOpenShortcuts = vi.fn();
    const onReplayOnboarding = vi.fn();
    const windowEvents: CustomEvent[] = [];
    const listener = (e: Event) => windowEvents.push(e as CustomEvent);
    window.addEventListener('goalroute:data-mutated', listener);

    try {
      render(
        <PortabilityCenterPanel
          onDataMutated={onDataMutated}
          onOpenShortcuts={onOpenShortcuts}
          onReplayOnboarding={onReplayOnboarding}
        />,
      );

      // Initial system audit renders 6 checks and 88 score
      await waitFor(() => {
        expect(screen.getByTestId('audit-health-score').textContent?.trim()).toBe('88');
      });
      const checksList = screen.getByTestId('system-audit-checks');
      expect(within(checksList).getAllByRole('listitem')).toHaveLength(6);

      // Header shortcut & tour quick entries work
      fireEvent.click(screen.getByRole('button', { name: /查看快捷键图谱/ }));
      expect(onOpenShortcuts).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: /重放 60 秒导览/ }));
      expect(onReplayOnboarding).toHaveBeenCalledTimes(1);

      // Load TickTick sample CSV (dryRun)
      fireEvent.click(
        screen.getByRole('button', { name: /一键载入滴答清单真实示例 CSV/ }),
      );

      const preview = await screen.findByTestId('csv-dryrun-preview');
      expect(within(preview).getByText(/已识别：滴答清单 \(TickTick\)/)).toBeTruthy();
      expect(within(preview).getAllByText('待开始')).toHaveLength(7);
      expect(within(preview).getAllByText('已完成')).toHaveLength(1);

      // Commit import
      const commitBtn = screen.getByRole('button', {
        name: /确认迁入我的 GoalRoute/,
      });
      fireEvent.click(commitBtn);

      await screen.findByTestId('csv-commit-success');
      expect(onDataMutated).toHaveBeenCalledWith({
        importedCount: 8,
        platform: 'ticktick',
      });
      expect(windowEvents).toHaveLength(1);
      expect(windowEvents[0].detail).toMatchObject({
        source: 'portability-import-csv',
        importedCount: 8,
        platform: 'ticktick',
      });

      // Duplicate submit protection locks button until user edits goal name
      const lockedBtn = screen.getByRole('button', { name: /已完成本次迁入/ });
      expect((lockedBtn as HTMLButtonElement).disabled).toBe(true);

      const goalInput = screen.getByLabelText('归入目标名称');
      fireEvent.change(goalInput, { target: { value: '自定义迁入目标' } });
      const unlockedBtn = screen.getByRole('button', {
        name: /确认迁入我的 GoalRoute/,
      });
      expect((unlockedBtn as HTMLButtonElement).disabled).toBe(false);
    } finally {
      window.removeEventListener('goalroute:data-mutated', listener);
    }
  });

  it('supports custom Notion and Todoist CSV file upload and drag-and-drop parsing', async () => {
    render(<PortabilityCenterPanel />);
    await screen.findByTestId('system-audit-checks');

    const notionCsv = [
      'Name,Status,Due,Priority,Project',
      '完成 Notion 任务导入测试,Not Started,2026-06-01,High,产品打磨',
    ].join('\n');
    const notionFile = makeFileWithText(notionCsv, 'notion-plan.csv', 'text/csv');

    const fileInput = screen.getByLabelText('选择要迁入的 CSV 任务文件');
    fireEvent.change(fileInput, { target: { files: [notionFile] } });

    const preview = await screen.findByTestId('csv-dryrun-preview');
    expect(within(preview).getByText(/已识别：Notion 数据库/)).toBeTruthy();
    expect(within(preview).getByText('完成 Notion 任务导入测试')).toBeTruthy();

    // Drag and drop Todoist CSV onto dropzone
    const todoistCsv = [
      'TYPE,CONTENT,PRIORITY,DATE',
      'task,验证 Todoist 拖拽解析,1,2026-06-03',
    ].join('\n');
    const todoistFile = makeFileWithText(todoistCsv, 'todoist.csv', 'text/csv');
    const dropzone = screen.getByTestId('csv-import-dropzone');
    fireEvent.dragOver(dropzone, { dataTransfer: { files: [todoistFile] } });
    fireEvent.drop(dropzone, { dataTransfer: { files: [todoistFile] } });

    await waitFor(() => {
      expect(screen.getByText(/已识别：Todoist 清单/)).toBeTruthy();
      expect(screen.getByText('验证 Todoist 拖拽解析')).toBeTruthy();
    });
  });

  it('exports backup with real 64-char SHA-256, copies fingerprint, verifies intact and tampered snapshots, and refreshes audit', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(<PortabilityCenterPanel />);
    await screen.findByTestId('system-audit-checks');

    // Export backup
    fireEvent.click(screen.getByRole('button', { name: /一键下载全量备份快照/ }));
    const summary = await screen.findByTestId('backup-export-summary');
    const hashValue = within(summary).getByTestId('backup-sha256-value').textContent?.trim() ?? '';
    expect(hashValue).toMatch(/^[a-f0-9]{64}$/);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled();

    // Copy SHA-256
    fireEvent.click(within(summary).getByRole('button', { name: /复制指纹/ }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(hashValue);
      expect(within(summary).getByText('已复制指纹')).toBeTruthy();
    });

    // Verify valid snapshot
    fireEvent.click(screen.getByRole('button', { name: /立即复验此备份/ }));
    const verifyBox = await screen.findByTestId('backup-verify-result');
    expect(within(verifyBox).getByText('完整性验证通过')).toBeTruthy();

    // Verify tampered snapshot
    fireEvent.click(screen.getByRole('button', { name: /体验防篡改校验/ }));
    await waitFor(() => {
      expect(within(screen.getByTestId('backup-verify-result')).getByText('检测到篡改')).toBeTruthy();
    });

    // Refresh health audit manually
    fireEvent.click(screen.getByRole('button', { name: /重新体检/ }));
    await waitFor(() => {
      expect(screen.getByTestId('system-audit-checks')).toBeTruthy();
    });

    // Drop an invalid JSON file onto backup verification dropzone
    const badFile = makeFileWithText('{ not valid json', 'corrupt.json', 'application/json');
    const verifyDropzone = screen.getByTestId('backup-verify-dropzone');
    fireEvent.drop(verifyDropzone, { dataTransfer: { files: [badFile] } });
    await waitFor(() => {
      expect(
        within(screen.getByTestId('backup-verify-result')).getByText('文件格式无法识别'),
      ).toBeTruthy();
    });
  });
});

describe('ShortcutAtlasModal · Global ? Hotkey, Input/IME Guards, Filter & Esc', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens on global ? key, renders all 10 required shortcuts, filters by query, and closes on Esc', async () => {
    const onTrigger = vi.fn();
    render(<ShortcutAtlasModal onTriggerShortcut={onTrigger} />);

    expect(screen.queryByRole('dialog')).toBeNull();

    // Press '?' on document body
    fireEvent.keyDown(window, { key: '?' });
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeTruthy();

    // Verify all required shortcuts are rendered
    expect(GOALROUTE_SHORTCUTS.length).toBeGreaterThanOrEqual(9);
    for (const label of [
      '全局指挥',
      '个人副驾',
      '查看排期依据透视',
      '3 分钟毕业答辩演播台',
      '个人助手',
      '计划与执行',
      '记忆与技能',
      '多端连接',
      '快捷键总览',
    ]) {
      expect(within(dialog).getByText(label)).toBeTruthy();
    }

    // Filter by Chinese keyword
    const searchInput = within(dialog).getByLabelText('筛选快捷键');
    fireEvent.change(searchInput, { target: { value: '副驾' } });
    expect(within(dialog).getByText('匹配 1 项')).toBeTruthy();
    expect(within(dialog).getByText('个人副驾')).toBeTruthy();
    expect(within(dialog).queryByText('多端连接')).toBeNull();

    // Filter with no results -> clear
    fireEvent.change(searchInput, { target: { value: '不存在的功能' } });
    expect(within(dialog).getByText(/未找到与/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '查看全部快捷键' }));
    expect(within(dialog).getByText('共 10 项')).toBeTruthy();

    // Esc closes dialog
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('blocks global ? inside input, textarea, select, contentEditable, role="textbox", and during IME composition', () => {
    render(
      <div>
        <input aria-label="test-input" />
        <textarea aria-label="test-textarea" />
        <select aria-label="test-select">
          <option value="a">A</option>
        </select>
        <div contentEditable suppressContentEditableWarning data-testid="test-ce">
          editable
        </div>
        <div role="textbox" tabIndex={0} data-testid="test-textbox">
          box
        </div>
        <ShortcutAtlasModal />
      </div>,
    );

    const targets = [
      screen.getByLabelText('test-input'),
      screen.getByLabelText('test-textarea'),
      screen.getByLabelText('test-select'),
      screen.getByTestId('test-ce'),
      screen.getByTestId('test-textbox'),
    ];

    for (const el of targets) {
      el.focus();
      fireEvent.keyDown(el, { key: '?' });
      expect(screen.queryByRole('dialog')).toBeNull();
    }

    // Blur editable elements and verify IME composition guard blocks '?'
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: '?', isComposing: true });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.keyDown(window, { key: '?', keyCode: 229 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('supports controlled open / onOpenChange mode and shortcut row click callback', () => {
    const onOpenChange = vi.fn();
    const onTrigger = vi.fn();
    render(
      <ShortcutAtlasModal
        open={true}
        onOpenChange={onOpenChange}
        onTriggerShortcut={onTrigger}
      />,
    );

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /查看排期依据透视/ }));
    expect(onTrigger).toHaveBeenCalledWith('schedule-xray');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('OnboardingTourOverlay · 4-Step Flow, Keyboard Navigation & localStorage Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('steps through all 4 cards with ArrowRight/ArrowLeft and persists completion in localStorage', async () => {
    const onComplete = vi.fn();
    const onOpenChange = vi.fn();
    expect(ONBOARDING_TOUR_STEPS).toHaveLength(4);
    expect(hasCompletedOnboardingTour()).toBe(false);

    render(
      <OnboardingTourOverlay
        autoStart={true}
        onComplete={onComplete}
        onOpenChange={onOpenChange}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('1 / 4')).toBeTruthy();
    expect(within(dialog).getByText(ONBOARDING_TOUR_STEPS[0].title)).toBeTruthy();

    // IME guarded ArrowRight should NOT advance
    fireEvent.keyDown(window, { key: 'ArrowRight', isComposing: true });
    expect(within(dialog).getByText('1 / 4')).toBeTruthy();

    // Step 1 -> 2 -> 3 -> 4 -> back to 3 -> 4 -> complete
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('2 / 4')).toBeTruthy();
    expect(within(dialog).getByText(ONBOARDING_TOUR_STEPS[1].title)).toBeTruthy();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('3 / 4')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(within(dialog).getByText('2 / 4')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText('4 / 4')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /开始使用 GoalRoute/ })).toBeTruthy();

    // Final ArrowRight completes and persists
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(hasCompletedOnboardingTour()).toBe(true);
    const saved = JSON.parse(localStorage.getItem(ONBOARDING_TOUR_STORAGE_KEY) || '{}');
    expect(saved.status).toBe('completed');
  });

  it('skips on Esc, remembers skipped state, and replays cleanly from Step 1 after reset', async () => {
    const onSkip = vi.fn();
    const { rerender } = render(
      <OnboardingTourOverlay open={true} onSkip={onSkip} onOpenChange={() => {}} />,
    );

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 4')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(hasCompletedOnboardingTour()).toBe(true);
    const saved = JSON.parse(localStorage.getItem(ONBOARDING_TOUR_STORAGE_KEY) || '{}');
    expect(saved.status).toBe('skipped');

    // Re-opening after closing resets back to Step 1
    rerender(<OnboardingTourOverlay open={false} onSkip={onSkip} onOpenChange={() => {}} />);
    resetOnboardingTour();
    expect(hasCompletedOnboardingTour()).toBe(false);
    markOnboardingTourCompleted(ONBOARDING_TOUR_STORAGE_KEY, 'completed');
    expect(hasCompletedOnboardingTour()).toBe(true);

    rerender(<OnboardingTourOverlay open={true} onSkip={onSkip} onOpenChange={() => {}} />);
    expect(screen.getByText('1 / 4')).toBeTruthy();
  });

  it('triggers onJumpSpace when clicking quick space link', () => {
    const onJumpSpace = vi.fn();
    render(
      <OnboardingTourOverlay
        open={true}
        onOpenChange={() => {}}
        onJumpSpace={onJumpSpace}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /前往个人助手/ }));
    expect(onJumpSpace).toHaveBeenCalledWith('assistant');
  });
});

describe('Visual Redlines & Accessibility (Zero Emoji, Zero Dev Jargon, axe-core Zero Serious Violations)', () => {
  beforeEach(() => {
    resetPortabilityLocalState();
    clearCookies();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mockFallbackApi();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('contains zero Emoji and zero forbidden developer jargon across all 3 components and all 4 tour steps', async () => {
    const { container: panelContainer } = render(
      <PortabilityCenterPanel onOpenShortcuts={() => {}} onReplayOnboarding={() => {}} />,
    );
    await screen.findByTestId('system-audit-checks');
    fireEvent.click(screen.getByRole('button', { name: /一键载入滴答清单真实示例 CSV/ }));
    await screen.findByTestId('csv-dryrun-preview');
    fireEvent.click(screen.getByRole('button', { name: /一键下载全量备份快照/ }));
    await screen.findByTestId('backup-export-summary');
    fireEvent.click(screen.getByRole('button', { name: /体验防篡改校验/ }));
    await screen.findByTestId('backup-verify-result');

    const panelText = panelContainer.textContent ?? '';
    expect(FORBIDDEN_EMOJI_RE.test(panelText)).toBe(false);
    expect(FORBIDDEN_JARGON_RE.test(panelText)).toBe(false);
    cleanup();

    const { container: shortcutContainer } = render(<ShortcutAtlasModal open={true} />);
    const shortcutText = shortcutContainer.textContent ?? '';
    expect(FORBIDDEN_EMOJI_RE.test(shortcutText)).toBe(false);
    expect(FORBIDDEN_JARGON_RE.test(shortcutText)).toBe(false);
    cleanup();

    const { container: tourContainer } = render(
      <OnboardingTourOverlay open={true} onJumpSpace={() => {}} />,
    );
    for (let step = 0; step < 4; step += 1) {
      const tourText = tourContainer.textContent ?? '';
      expect(FORBIDDEN_EMOJI_RE.test(tourText)).toBe(false);
      expect(FORBIDDEN_JARGON_RE.test(tourText)).toBe(false);
      if (step < 3) {
        fireEvent.keyDown(window, { key: 'ArrowRight' });
      }
    }
  });

  it('passes axe-core accessibility audit with zero critical or serious violations across all 3 components', async () => {
    const axeOptions = {
      rules: {
        // jsdom does not compute visual canvas contrast; real Chromium contrast >= 4.5:1 is verified separately
        'color-contrast': { enabled: false },
      },
    };

    const { container: panelContainer } = render(
      <main>
        <PortabilityCenterPanel onOpenShortcuts={() => {}} onReplayOnboarding={() => {}} />
      </main>,
    );
    await screen.findByTestId('system-audit-checks');
    fireEvent.click(screen.getByRole('button', { name: /一键载入滴答清单真实示例 CSV/ }));
    await screen.findByTestId('csv-dryrun-preview');
    const panelResults = await axe.run(panelContainer, axeOptions);
    const panelSevere = panelResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(panelSevere).toEqual([]);
    cleanup();

    const { container: shortcutContainer } = render(
      <ShortcutAtlasModal open={true} onTriggerShortcut={() => {}} />,
    );
    const shortcutResults = await axe.run(shortcutContainer, axeOptions);
    const shortcutSevere = shortcutResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(shortcutSevere).toEqual([]);
    cleanup();

    const { container: tourContainer } = render(
      <OnboardingTourOverlay open={true} onJumpSpace={() => {}} />,
    );
    const tourResults = await axe.run(tourContainer, axeOptions);
    const tourSevere = tourResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(tourSevere).toEqual([]);
  });
});
