/**
 * Minimal host for running ONE function component with real React hooks semantics
 * in the node test environment (no renderer package is installed for mobile).
 *
 * It installs a dispatcher for the duration of each render call, so the component
 * and every custom hook it uses run unmodified. Child components are returned as
 * elements, not rendered; tests drive them through their props.
 *
 * Supports useState/useRef/useMemo/useCallback/useEffect/useContext (default
 * value). Anything else throws, rather than silently misbehaving.
 */
import * as React from 'react';

const internals = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;

type Slot = { value?: any; set?: (v: any) => void; deps?: any[]; cleanup?: void | (() => void) };

const changed = (a?: any[], b?: any[]) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]));

export class HookHost<P> {
  tree: any;
  private slots: Slot[] = [];
  private cursor = 0;
  private dirty = false;
  private effects: Array<() => void> = [];

  constructor(private component: (props: P) => any, private props: P) {
    this.flush(true);
  }

  private next(init: () => Slot): Slot {
    const i = this.cursor++;
    if (!this.slots[i]) this.slots[i] = init();
    return this.slots[i];
  }

  private dispatcher = {
    useState: (initial: any) => {
      const s = this.next(() => {
        const slot: Slot = { value: typeof initial === 'function' ? initial() : initial };
        slot.set = (v) => {
          const value = typeof v === 'function' ? v(slot.value) : v;
          if (Object.is(value, slot.value)) return;
          slot.value = value;
          this.dirty = true;
        };
        return slot;
      });
      return [s.value, s.set];
    },
    useRef: (initial: any) => this.next(() => ({ value: { current: initial } })).value,
    useMemo: (make: () => any, deps?: any[]) => {
      const s = this.next(() => ({}));
      if (changed(s.deps, deps)) { s.value = make(); s.deps = deps; }
      return s.value;
    },
    useCallback: (fn: any, deps?: any[]) => this.dispatcher.useMemo(() => fn, deps),
    useEffect: (run: () => void | (() => void), deps?: any[]) => {
      const s = this.next(() => ({}));
      if (!changed(s.deps, deps)) return;
      s.deps = deps;
      this.effects.push(() => { if (s.cleanup) s.cleanup(); s.cleanup = run(); });
    },
    useContext: (ctx: any) => ctx._currentValue,
  } as any;

  flush(force = false) {
    let rounds = 0;
    this.dirty = this.dirty || force;
    while (this.dirty) {
      if (++rounds > 50) throw new Error('too many re-renders');
      this.dirty = false;
      this.cursor = 0;
      const previous = internals.ReactCurrentDispatcher.current;
      internals.ReactCurrentDispatcher.current = this.dispatcher;
      try { this.tree = this.component(this.props); } finally { internals.ReactCurrentDispatcher.current = previous; }
      this.effects.splice(0).forEach((e) => e());
    }
  }

  /** New props, as from a parent that rendered again. */
  update(over: Partial<P>) {
    this.props = { ...this.props, ...over };
    this.flush(true);
  }

  /** Let pending promises settle, re-rendering as state changes arrive. */
  async settle() {
    for (let i = 0; i < 20; i++) { await Promise.resolve(); this.flush(); }
  }

  unmount() {
    this.slots.forEach((s) => { if (s.cleanup) s.cleanup(); });
  }
}

/** Every element in a returned tree, depth first. */
export function elements(node: any, out: any[] = []): any[] {
  if (Array.isArray(node)) node.forEach((c) => elements(c, out));
  else if (node && typeof node === 'object' && node.props) {
    out.push(node);
    elements(node.props.children, out);
  }
  return out;
}

export function textOf(node: any): string {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object') return textOf(node.props?.children);
  return node === null || node === undefined || typeof node === 'boolean' ? '' : String(node);
}
