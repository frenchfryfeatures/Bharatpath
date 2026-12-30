// Runs one component's own code with React's state and effects done by hand.
// Children are not rendered: an element is { type, props }, and anything a test
// does not supply is its own name, so `node.type === "CheckoutDialog"` works.
// Paths are from the frontend folder.
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

export const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** The component's own code, with React's state and effects done by hand. */
export function component(path, modules, globals = {}) {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[i].value, (next) => { slots[i].value = typeof next === "function" ? next(slots[i].value) : next; }];
    },
    useEffect(fn, deps) {
      const i = cursor++;
      const before = slots[i]?.deps;
      if (!before || !deps || deps.some((value, n) => !Object.is(value, before[n]))) {
        slots[i] = { deps: deps ?? [] };
        effects.push(fn);
      }
    },
    useLayoutEffect(fn, deps) { react.useEffect(fn, deps); },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(fn) { cursor++; return fn; },
    useEffectEvent(fn) { cursor++; return fn; },
    useMemo(fn) { cursor++; return fn(); },
    useId() { cursor++; return "id"; },
    useSyncExternalStore(subscribe, now) { cursor++; return now(); },
    createContext: (value) => ({ Provider: "Provider", value }),
    useContext: (context) => context.value,
  };
  const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
  const compiled = ts.transpileModule(fs.readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const context = {
    exports: {}, URL, URLSearchParams, process: { env: {} }, console,
    window: { location: { origin: "https://site.test" }, addEventListener() {}, removeEventListener() {} },
    ...globals,
    require(name) {
      if (name === "react") return react;
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "fragment" };
      if (name in modules) return modules[name];
      return new Proxy({}, { get: (_, key) => key === "__esModule" ? true : String(key) });
    },
  };
  vm.runInNewContext(compiled, context);
  return {
    exports: context.exports,
    /** Something the file keeps to itself, by name. */
    inside: (name) => context[name],
    /** `onStop` is given each effect's own clean-up, for a test that ends one. */
    render(fn, onStop) { cursor = 0; effects = []; const tree = fn(); effects.forEach((run) => { const stop = run(); if (stop) onStop?.(stop); }); return tree; },
  };
}
/** Components written in the same file are drawn too; the rest stay named. */
export function drawn(tree) {
  if (Array.isArray(tree)) return tree.map(drawn);
  if (!tree || typeof tree !== "object") return tree;
  if (typeof tree.type === "function") return drawn(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: drawn(tree.props?.children) } };
}
export function nodes(tree) {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}
/** Every word in a tree, for checking what a person would read. */
export function words(tree) {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree !== "object") return String(tree);
  return Array.isArray(tree) ? tree.map(words).join(" ") : words(tree.props?.children);
}
