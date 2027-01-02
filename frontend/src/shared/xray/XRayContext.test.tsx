import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { XRayProvider, useXRay } from './XRayContext';
import { XRayOverlay } from './XRayOverlay';

let reducedMotionMatches = false;
const reducedMotionListeners = new Set<(event: MediaQueryListEvent) => void>();

function installMatchMediaMock() {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      get matches() {
        return query.includes('prefers-reduced-motion') ? reducedMotionMatches : false;
      },
      media: query,
      onchange: null,
      addListener: vi.fn((cb: (event: MediaQueryListEvent) => void) => {
        if (query.includes('prefers-reduced-motion')) {
          reducedMotionListeners.add(cb);
        }
      }),
      removeListener: vi.fn((cb: (event: MediaQueryListEvent) => void) => {
        reducedMotionListeners.delete(cb);
      }),
      addEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
        if (
          type === 'change' &&
          query.includes('prefers-reduced-motion') &&
          typeof cb === 'function'
        ) {
          reducedMotionListeners.add(cb as (event: MediaQueryListEvent) => void);
        }
      }),
      removeEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
        if (type === 'change' && typeof cb === 'function') {
          reducedMotionListeners.delete(cb as (event: MediaQueryListEvent) => void);
        }
      }),
      dispatchEvent: vi.fn(),
    })),
  });
}

installMatchMediaMock();

function setReducedMotion(matches: boolean) {
  reducedMotionMatches = matches;
  const event = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
  } as MediaQueryListEvent;
  for (const listener of reducedMotionListeners) {
    listener(event);
  }
}

function XRayProbe({ hasDirectorBarOpen = false }: { hasDirectorBarOpen?: boolean }) {
  const { xrayEnabled, toggleXRay, setXRayEnabled, scanNonce } = useXRay();
  return (
    <div>
      <span data-testid="xray-enabled">{String(xrayEnabled)}</span>
      <span data-testid="xray-nonce">{scanNonce}</span>
      <button type="button" onClick={toggleXRay}>
        toggle
      </button>
      <button type="button" onClick={() => setXRayEnabled(true)}>
        enable
      </button>
      <button type="button" onClick={() => setXRayEnabled(false)}>
        disable
      </button>
      <input aria-label="普通输入框" />
      <textarea aria-label="多行文本框" />
      <div contentEditable suppressContentEditableWarning aria-label="富文本编辑区">
        可编辑内容
      </div>
      <XRayOverlay
        activeGoalTitle="八周 Python 异步实战"
        taskCount={6}
        pendingProposalCount={2}
        patrolCount={1}
        hasDirectorBarOpen={hasDirectorBarOpen}
      />
    </div>
  );
}

describe('XRayContext & XRayOverlay', () => {
  beforeEach(() => {
    setReducedMotion(false);
    delete document.documentElement.dataset.xray;
  });

  afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.xray;
  });

  it('toggles via Shift+X, syncs documentElement.dataset.xray, and increments scanNonce only on off->on', () => {
    render(
      <XRayProvider>
        <XRayProbe />
      </XRayProvider>,
    );

    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');
    expect(screen.getByTestId('xray-nonce').textContent).toBe('0');
    expect(document.documentElement.dataset.xray).toBeUndefined();
    expect(screen.queryByRole('status', { name: '透视模式内核状态' })).toBeNull();

    // Shift+X turns on
    fireEvent.keyDown(window, { key: 'X', code: 'KeyX', shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('true');
    expect(screen.getByTestId('xray-nonce').textContent).toBe('1');
    expect(document.documentElement.dataset.xray).toBe('true');
    expect(screen.getByRole('status', { name: '透视模式内核状态' })).toBeTruthy();
    expect(screen.getByTestId('xray-scan-beam')).toBeTruthy();

    // Calling setXRayEnabled(true) when already enabled does not increment scanNonce
    fireEvent.click(screen.getByRole('button', { name: 'enable' }));
    expect(screen.getByTestId('xray-nonce').textContent).toBe('1');

    // Shift+X turns off
    fireEvent.keyDown(window, { key: 'X', code: 'KeyX', shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');
    expect(screen.getByTestId('xray-nonce').textContent).toBe('1');
    expect(document.documentElement.dataset.xray).toBeUndefined();

    // Re-enabling increments scanNonce to 2
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(screen.getByTestId('xray-enabled').textContent).toBe('true');
    expect(screen.getByTestId('xray-nonce').textContent).toBe('2');
    expect(document.documentElement.dataset.xray).toBe('true');
  });

  it('ignores Shift+X when modifier keys are held, inside editable fields, or during IME composition', () => {
    render(
      <XRayProvider>
        <XRayProbe />
      </XRayProvider>,
    );

    // Modifier keys ignored
    fireEvent.keyDown(window, { key: 'X', shiftKey: true, metaKey: true });
    fireEvent.keyDown(window, { key: 'X', shiftKey: true, ctrlKey: true });
    fireEvent.keyDown(window, { key: 'X', shiftKey: true, altKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');

    // Input field focused
    const input = screen.getByLabelText('普通输入框');
    input.focus();
    fireEvent.keyDown(input, { key: 'X', shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');

    // Textarea focused
    const textarea = screen.getByLabelText('多行文本框');
    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'X', shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');

    // ContentEditable focused
    const editable = screen.getByLabelText('富文本编辑区');
    fireEvent.keyDown(editable, { key: 'X', shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');

    // Blur editable fields, then test IME guard
    (document.activeElement as HTMLElement | null)?.blur?.();
    fireEvent(window, new Event('compositionstart'));
    fireEvent.keyDown(window, { key: 'X', shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');

    fireEvent(window, new Event('compositionend'));
    fireEvent.keyDown(window, { key: 'Process', keyCode: 229, shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');

    // After IME finishes, normal Shift+X works
    fireEvent.keyDown(window, { key: 'X', shiftKey: true });
    expect(screen.getByTestId('xray-enabled').textContent).toBe('true');
  });

  it('displays kernel summary, lifts when DirectorBar is open, closes via button, and respects reduced motion', () => {
    setReducedMotion(true);
    const { unmount } = render(
      <XRayProvider>
        <XRayProbe hasDirectorBarOpen />
      </XRayProvider>,
    );

    fireEvent.keyDown(window, { key: 'X', shiftKey: true });

    const bar = screen.getByRole('status', { name: '透视模式内核状态' });
    expect(bar.getAttribute('data-director-lifted')).toBe('true');
    expect(bar.textContent).toContain('透视模式');
    expect(bar.textContent).toContain('八周 Python 异步实战');
    expect(bar.textContent).toContain('约束求解 · 习惯校准 · 审计守卫');
    expect(screen.queryByTestId('xray-scan-beam')).toBeNull();

    // Clicking close button turns off X-Ray
    fireEvent.click(screen.getByRole('button', { name: '关闭透视模式' }));
    expect(screen.getByTestId('xray-enabled').textContent).toBe('false');
    expect(document.documentElement.dataset.xray).toBeUndefined();

    // Re-enable then unmount cleans up dataset.xray
    fireEvent.keyDown(window, { key: 'X', shiftKey: true });
    expect(document.documentElement.dataset.xray).toBe('true');
    unmount();
    expect(document.documentElement.dataset.xray).toBeUndefined();
  });
});
