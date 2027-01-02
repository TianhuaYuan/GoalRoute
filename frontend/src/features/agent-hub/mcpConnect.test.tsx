import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { resetAgentHubDemoState } from './api';
import { McpConnectPanel } from './McpConnectPanel';
import {
  callExternalMcpServerTool,
  createExternalMcpServer,
  createPersonalAccessToken,
  deleteExternalMcpServer,
  discoverExternalMcpServer,
  resetOpenMcpDemoState,
  resolveLiveMcpEndpoint,
  revokePersonalAccessToken,
  testMobileQuickCapture,
  updateExternalMcpServer,
} from './openMcpApi';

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

function stubClipboard() {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', {
    writable: true,
    configurable: true,
    value: { writeText },
  });
  return writeText;
}

function clearCookies() {
  document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

describe('openMcpApi: P1-10 endpoint resolution, CSRF headers & goalroute:data-mutated sync', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    resetOpenMcpDemoState();
    resetAgentHubDemoState();
    clearCookies();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    vi.unstubAllGlobals();
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it('always resolves live MCP endpoint from window.location.origin and preserves custom ports (P1-10)', () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: new URL('http://localhost:8080/hub/mcp'),
    });
    expect(resolveLiveMcpEndpoint()).toBe('http://localhost:8080/mcp');
    expect(resolveLiveMcpEndpoint('/.well-known/agent.json')).toBe(
      'http://localhost:8080/.well-known/agent.json',
    );
    expect(resolveLiveMcpEndpoint('http://localhost/mcp')).toBe(
      'http://localhost:8080/mcp',
    );

    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: new URL('http://127.0.0.1:5176/agent-hub'),
    });
    expect(resolveLiveMcpEndpoint()).toBe('http://127.0.0.1:5176/mcp');
    expect(
      resolveLiveMcpEndpoint('/api/v1/integrations/mobile/quick-capture'),
    ).toBe('http://127.0.0.1:5176/api/v1/integrations/mobile/quick-capture');
  });

  it('reads gr_csrf (and falls back to XSRF-TOKEN), bootstraps /auth/csrf when missing, and sends credentials + X-XSRF-TOKEN', async () => {
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    const fetchMock = vi
      .fn()
      .mockImplementation((input: string, init?: RequestInit) => {
        if (input.endsWith('/auth/csrf')) {
          document.cookie = 'gr_csrf=csrf-bootstrapped-999; path=/';
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true }), { status: 200 }),
          );
        }
        if (input.endsWith('/integrations/tokens') && init?.method === 'POST') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                tokenId: 'pat_live_1',
                name: 'Live Cursor',
                scope: 'mcp',
                tokenPrefix: 'gr_pat_test123',
                plainToken: ['gr_pat', 'test_sample_123456'].join('_'),
                lastUsedAt: null,
                createdAt: '2027-01-02T10:00:00Z',
              }),
              { status: 201, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (
          input.endsWith('/integrations/tokens/pat_live_1') &&
          init?.method === 'DELETE'
        ) {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (
          input.endsWith('/integrations/mobile/quick-capture') &&
          init?.method === 'POST'
        ) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                captured: true,
                recordId: 'tel_live_mob_1',
                summary: '已写入实时收件箱',
                parsedTasks: [{ title: '补全单测', plannedMinutes: 30 }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      });
    vi.stubGlobal('fetch', fetchMock);

    // 1. Missing cookie -> auto GET /api/v1/auth/csrf -> POST with gr_csrf
    const created = await createPersonalAccessToken({
      name: 'Live Cursor',
      scope: 'mcp',
    });
    const expectedSamplePat = ['gr_pat', 'test_sample_123456'].join('_');
    expect(created.source).toBe('api');
    expect(created.data.plainToken).toBe(expectedSamplePat);

    expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/v1/auth/csrf');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('include');

    const createInit = fetchMock.mock.calls[1]?.[1];
    expect(createInit?.credentials).toBe('include');
    expect((createInit?.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe(
      'csrf-bootstrapped-999',
    );

    // 2. Fallback to XSRF-TOKEN cookie when gr_csrf is absent
    clearCookies();
    document.cookie = 'XSRF-TOKEN=xsrf-fallback-456; path=/';
    await revokePersonalAccessToken('pat_live_1');
    const revokeInit = fetchMock.mock.calls[2]?.[1];
    expect(revokeInit?.credentials).toBe('include');
    expect((revokeInit?.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe(
      'xsrf-fallback-456',
    );

    // 3. Mobile quick-capture sends Authorization: Bearer gr_pat_... alongside credentials + CSRF
    const captureRes = await testMobileQuickCapture({
      text: '今晚 30 分钟补全单测',
      source: 'ios_shortcut',
      plainToken: expectedSamplePat,
    });
    expect(captureRes.source).toBe('api');
    expect(captureRes.data.recordId).toBe('tel_live_mob_1');
    const captureInit = fetchMock.mock.calls[3]?.[1];
    const captureHeaders = captureInit?.headers as Record<string, string>;
    expect(captureInit?.credentials).toBe('include');
    expect(captureHeaders.Authorization).toBe(`Bearer ${expectedSamplePat}`);
    expect(captureHeaders['X-XSRF-TOKEN']).toBe('xsrf-fallback-456');

    expect(mutatedListener).toHaveBeenCalledTimes(3);
    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });

  it('dispatches goalroute:data-mutated for every external MCP mutation in demo fallback mode', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 404 })),
    );
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    const created = await createExternalMcpServer({
      name: 'GitHub 仓库助手',
      endpointUrl: 'https://mcp.github.example/mcp',
    });
    expect(created.source).toBe('demo');

    const updated = await updateExternalMcpServer(created.data.serverId, {
      enabled: false,
    });
    expect(updated.data.enabled).toBe(false);

    const discovered = await discoverExternalMcpServer(created.data.serverId);
    expect(discovered.data.status).toBe('CONNECTED');
    expect(discovered.data.tools.length).toBeGreaterThanOrEqual(2);

    const called = await callExternalMcpServerTool(
      created.data.serverId,
      discovered.data.tools[0].name,
      { repo: 'goalroute/app' },
    );
    expect(called.data.ok).toBe(true);

    await deleteExternalMcpServer(created.data.serverId);

    expect(mutatedListener).toHaveBeenCalledTimes(5);
    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });
});

describe('McpConnectPanel: Open MCP + PAT + External Server + iPhone Shortcut Console', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    resetOpenMcpDemoState();
    resetAgentHubDemoState();
    stubMatchMedia(true);
    vi.clearAllMocks();
    delete document.documentElement.dataset.xray;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: new URL('http://127.0.0.1:5176/agent-hub'),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 404 })),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.xray;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it('shows live port-preserving endpoint, never renders <YOUR_TOKEN>, auto-fills 4 AI clients upon PAT issue, and revokes PAT', async () => {
    const writeText = stubClipboard();
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    render(<McpConnectPanel goalId="goal_python_8w" />);

    expect(
      await screen.findByText('双向开放 MCP、个人令牌与手机速记控制台'),
    ).toBeTruthy();

    // P1-10: port 5176 is preserved in live canonical MCP endpoint
    expect(screen.getByTestId('canonical-mcp-endpoint').textContent).toBe(
      'http://127.0.0.1:5176/mcp',
    );

    // Zero <YOUR_TOKEN> or banned jargon before issuing token
    const bodyTextBefore = document.body.textContent ?? '';
    expect(bodyTextBefore).not.toContain('<YOUR_TOKEN>');
    expect(bodyTextBefore).not.toContain('<YOUR_GOALROUTE_MCP_TOKEN>');
    expect(bodyTextBefore).not.toContain('先审后写');
    expect(bodyTextBefore).not.toContain('实时接口');
    expect(bodyTextBefore).not.toContain('上次巡检');
    expect(bodyTextBefore).not.toContain('Confirm Apply');
    expect(bodyTextBefore).not.toContain('离线高保真');

    // Issue a PAT via the form
    fireEvent.change(screen.getByLabelText('令牌名称'), {
      target: { value: '我的答辩主力 Cursor' },
    });
    fireEvent.click(screen.getByRole('button', { name: /签发专属令牌/ }));

    const issuedBanner = await screen.findByTestId('pat-plain-token-banner');
    const tokenMatch = issuedBanner.textContent?.match(/gr_pat_[a-z0-9_-]{12,}/i);
    expect(tokenMatch).toBeTruthy();
    const plainToken = tokenMatch?.[0] ?? '';
    expect(mutatedListener).toHaveBeenCalledTimes(1);

    // Verify all 4 AI client configs auto-fill the real gr_pat_... token & live port URL
    const clients = ['Cursor', 'Claude Desktop', 'Cherry Studio', 'OpenClaw'];
    for (const clientLabel of clients) {
      fireEvent.click(screen.getByRole('tab', { name: clientLabel }));
      const codeBlock = screen.getByTestId('mcp-client-config-code').textContent ?? '';
      expect(codeBlock).toContain(plainToken);
      expect(codeBlock).toContain('http://127.0.0.1:5176/mcp');
      expect(codeBlock).not.toContain('<YOUR_TOKEN>');
    }

    // Copy active client config
    fireEvent.click(screen.getByRole('button', { name: /一键复制配置/ }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(writeText.mock.calls[0]?.[0]).toContain(plainToken);

    // Revoke the newly issued token -> clears banner & removes row
    fireEvent.click(
      screen.getByRole('button', { name: '吊销令牌：我的答辩主力 Cursor' }),
    );
    await waitFor(() => {
      expect(screen.queryByTestId('pat-plain-token-banner')).toBeNull();
      expect(screen.queryByText('我的答辩主力 Cursor')).toBeNull();
    });
    expect(mutatedListener).toHaveBeenCalledTimes(2);
    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });

  it('adds an external MCP server, validates URL, discovers tools, and runs online JSON tool invocation', async () => {
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    render(<McpConnectPanel goalId="goal_python_8w" />);
    await screen.findByText('自由外部 MCP 服务管理');

    // Valid external server
    fireEvent.change(screen.getByLabelText('外部 MCP 服务名称'), {
      target: { value: '我的 Obsidian 笔记检索' },
    });
    fireEvent.change(screen.getByLabelText('外部 MCP 服务地址'), {
      target: { value: 'https://mcp.notes.example/mcp' },
    });
    fireEvent.change(screen.getByLabelText('可选访问令牌'), {
      target: { value: 'Bearer demo-secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加服务' }));

    expect(await screen.findByText('我的 Obsidian 笔记检索')).toBeTruthy();
    expect(screen.getByText('https://mcp.notes.example/mcp')).toBeTruthy();

    // Click 「发现工具」 on the newly added server
    const serverList = screen.getByLabelText('已添加的外部 MCP 服务列表');
    const newServerItem = within(serverList)
      .getByText('我的 Obsidian 笔记检索')
      .closest('article') as HTMLElement;
    expect(newServerItem).toBeTruthy();

    fireEvent.click(within(newServerItem).getByRole('button', { name: /发现工具/ }));
    const toolBtn = await within(newServerItem).findByRole('button', { name: /query_context|search_notes/ });
    fireEvent.click(toolBtn);

    const argsTextarea = await within(newServerItem).findByLabelText(/JSON 参数/);
    fireEvent.change(argsTextarea, {
      target: { value: JSON.stringify({ keyword: 'CP-SAT 调度', limit: 2 }) },
    });
    fireEvent.click(within(newServerItem).getByRole('button', { name: '在线试调' }));

    expect(await within(newServerItem).findByText('试调返回成功')).toBeTruthy();
    expect(newServerItem.textContent).toContain('CP-SAT 调度');

    fireEvent.click(
      screen.getByRole('button', { name: '删除服务：我的 Obsidian 笔记检索' }),
    );
    await waitFor(() => {
      expect(screen.queryByText('我的 Obsidian 笔记检索')).toBeNull();
    });

    expect(mutatedListener.mock.calls.length).toBeGreaterThanOrEqual(3);
    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });

  it('supports iPhone Shortcut quick-capture one-click token fill & online simulation test, plus native collapsible tools & X-Ray', async () => {
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    render(<McpConnectPanel goalId="goal_python_8w" />);
    await screen.findByText('iPhone 快捷指令手机速记');

    expect(screen.getByTestId('mobile-quick-capture-url').textContent).toContain(
      'http://127.0.0.1:5176/api/v1/integrations/mobile/quick-capture',
    );

    // Quick-issue mobile shortcut PAT without any <YOUR_TOKEN>
    fireEvent.click(
      screen.getByRole('button', { name: /签发手机速记令牌/ }),
    );
    expect(await screen.findByTestId('pat-plain-token-banner')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('手机速记测试内容'), {
      target: {
        value: '今晚抽出 25 分钟复习异步协程，顺便明天整理论文图表',
      },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /在线模拟手机速记/ }),
    );

    const captureBox = await screen.findByTestId('mobile-quick-capture-result');
    expect(within(captureBox).getByText('已送入待确认收件箱')).toBeTruthy();
    expect(captureBox.textContent).toContain('25 分钟');
    expect(captureBox.textContent).toContain('复习异步协程');

    const capList = screen.getByRole('list', {
      name: 'GoalRoute 开放能力列表',
    });
    expect(within(capList).getAllByRole('listitem')).toHaveLength(5);

    // X-Ray protocol reveal
    expect(screen.queryByTestId('mcp-xray-panel')).toBeNull();
    document.documentElement.dataset.xray = 'true';
    const xrayPanel = await screen.findByTestId('mcp-xray-panel');
    expect(xrayPanel.textContent).toContain('JSON-RPC 2.0');

    expect(mutatedListener.mock.calls.length).toBeGreaterThanOrEqual(2);
    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });
});
