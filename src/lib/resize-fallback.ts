type Host = Pick<typeof window, 'ResizeObserver' | 'requestAnimationFrame' | 'cancelAnimationFrame'>;

/**
 * Web views sometimes expose a silent observer. Check after layout had a chance
 * to run, not on a wall-clock deadline that can expire during a slow first paint.
 */
export function installResizeFallback(host: Host, root: Element) {
  class FrameObserver implements ResizeObserver {
    private readonly targets = new Map<Element, DOMRectReadOnly | null>();
    private frame: number | null = null;
    constructor(private readonly notify: ResizeObserverCallback) {}

    observe(target: Element) {
      // R3F can't create its canvas until the *initial* size is delivered.
      // Recording today's dimensions here would require a later resize.
      if (!this.targets.has(target)) this.targets.set(target, null);
      this.schedule();
    }

    unobserve(target: Element) {
      this.targets.delete(target);
      if (!this.targets.size) this.disconnect();
    }

    disconnect() {
      this.targets.clear();
      if (this.frame !== null) host.cancelAnimationFrame(this.frame);
      this.frame = null;
    }

    private schedule() {
      if (this.frame === null && this.targets.size) this.frame = host.requestAnimationFrame(this.measure);
    }

    private measure = () => {
      this.frame = null;
      const entries: ResizeObserverEntry[] = [];
      for (const [target, last] of this.targets) {
        const bounds = target.getBoundingClientRect();
        if (last && last.width === bounds.width && last.height === bounds.height) continue;
        this.targets.set(target, bounds);
        // The app and react-use-measure use only target and contentRect.
        entries.push({ target, contentRect: bounds } as ResizeObserverEntry);
      }
      this.schedule();
      if (entries.length) this.notify(entries, this);
    };
  }

  const Native = host.ResizeObserver;
  if (typeof Native !== 'function') {
    host.ResizeObserver = FrameObserver;
    return;
  }
  let delivered = false;
  const probe = new Native(() => { delivered = true; });
  probe.observe(root);
  host.requestAnimationFrame(() => host.requestAnimationFrame(() => {
    probe.disconnect();
    if (!delivered && host.ResizeObserver === Native) host.ResizeObserver = FrameObserver;
  }));
}
