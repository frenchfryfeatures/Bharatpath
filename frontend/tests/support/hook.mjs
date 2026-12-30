// Runs a hook, or one component's own code, with React's state, effects and
// memory done by hand and every file it imports loaded for real except the
// ones a test gives. An effect runs only when what it reads changed, and its
// clean-up runs, as in the browser. Paths are from the frontend folder.
import { createRequire } from "node:module";
import { loader } from "./html.mjs";

const real = createRequire(import.meta.url)("react");

export const settled = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };

/** `run(files)` gives what is called on each `render()`. */
export function hook(run, modules = {}, globals = {}) {
  const slots = [];
  let cursor = 0;
  let waiting = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const kept = (deps, make) => { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: make() }; return slots[i].value; };
  const react = {
    ...real,
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      const slot = slots[i];
      slot.set ??= (next) => { slot.value = typeof next === "function" ? next(slot.value) : next; };
      return [slot.value, slot.set];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback: (fn, deps) => kept(deps, () => fn),
    useMemo: (make, deps) => kept(deps, make),
    useEffectEvent: (fn) => { const i = cursor++; slots[i] ??= { call: (...args) => slots[i].fn(...args) }; slots[i].fn = fn; return slots[i].call; },
    useSyncExternalStore: (_subscribe, now) => now(),
    useId() { return `id${cursor++}`; },
    useEffect(fn, deps) {
      const i = cursor++;
      if (same(slots[i]?.deps, deps)) return;
      const before = slots[i];
      slots[i] = { deps };
      waiting.push(() => { before?.stop?.(); slots[i].stop = fn(); });
    },
  };
  const load = loader({ react, ...modules }, globals);
  const called = run(load);
  return {
    load,
    render(...args) {
      cursor = 0;
      waiting = [];
      const result = called(...args);
      waiting.forEach((effect) => effect());
      return result;
    },
    leave() { slots.forEach((slot) => slot.stop?.()); },
  };
}
