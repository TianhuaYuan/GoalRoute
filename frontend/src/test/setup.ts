// jsdom 缺 IntersectionObserver / ResizeObserver，framer-motion 的 useInView 与部分
// 组件在挂载时会直接读取；测试只需要「元素立即可见」的语义，这里给一个最小实现。
class ObserverStub {
  readonly root = null;
  readonly rootMargin = '0px';
  readonly thresholds: number[] = [];

  observe() {}

  unobserve() {}

  disconnect() {}

  takeRecords() {
    return [];
  }
}

if (!('IntersectionObserver' in globalThis)) {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    writable: true,
    configurable: true,
    value: ObserverStub,
  });
}

if (!('ResizeObserver' in globalThis)) {
  Object.defineProperty(globalThis, 'ResizeObserver', {
    writable: true,
    configurable: true,
    value: ObserverStub,
  });
}

// jsdom 不实现 Pointer Capture；Radix Select 的 trigger 在 pointerdown 时会读取这两个方法。
if (typeof window !== 'undefined' && !window.HTMLElement.prototype.hasPointerCapture) {
  window.HTMLElement.prototype.hasPointerCapture = () => false;
  window.HTMLElement.prototype.releasePointerCapture = () => {};
}

// Radix Select 打开时会对选中项调用 scrollIntoView；jsdom 不实现布局滚动。
if (typeof window !== 'undefined' && !window.HTMLElement.prototype.scrollIntoView) {
  window.HTMLElement.prototype.scrollIntoView = () => {};
}
