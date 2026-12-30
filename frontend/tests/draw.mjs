// Draws one component file without a browser, for tests that check what a
// screen says and does. Anything not given in `modules` is a named stand-in, so
// the test can find `<Modal>` by its name. Layout is checked in a real browser.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

export function drawer(file, { modules = {}, globals = {}, real = [] } = {}) {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[i].value, (next) => { slots[i].value = typeof next === "function" ? next(slots[i].value) : next; }];
    },
    useRef(initial) { const i = cursor++; return (slots[i] ??= { current: initial }); },
    useEffect(run, deps) {
      const i = cursor++;
      const before = slots[i];
      if (!before || !deps || deps.some((d, n) => d !== before.deps?.[n])) {
        effects.push(() => { before?.stop?.(); slots[i].stop = run(); });
      }
      slots[i] = { ...before, deps };
    },
    useLayoutEffect(run, deps) { react.useEffect(run, deps); },
    useMemo(make, deps) {
      const i = cursor++;
      const before = slots[i];
      if (before && deps && deps.every((d, n) => d === before.deps[n])) return before.value;
      slots[i] = { value: make(), deps };
      return slots[i].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useId() { return `id${cursor++}`; },
  };
  // A small component in the same file is drawn in place; one from another file
  // is a stand-in, and is tested by drawing that file.
  const jsx = (type, props, key) =>
    typeof type === "function" ? type(props ?? {}) : { type, key, props: props ?? {} };
  const load = (source) => {
    const compiled = ts.transpileModule(fs.readFileSync(source, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const exports = {};
    vm.runInNewContext(compiled, {
      exports,
      require: (name) => {
        if (name === "react") return react;
        if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "fragment" };
        if (modules[name]) return modules[name];
        if (name.startsWith(".")) {
          const base = path.resolve(path.dirname(source), name);
          const found = [`${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f));
          if (found && (found.endsWith(".ts") || real.includes(path.basename(found)))) return load(found);
        }
        if (name.startsWith("@/") && real.includes(name)) return load(path.resolve(import.meta.dirname, "..", `${name.slice(2)}.ts`));
        return new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : String(key)) });
      },
      setTimeout: (fn) => { fn(); return 1; },
      clearTimeout() {},
      console, URL, Intl, Date, Promise, JSON,
      ...globals,
    });
    return exports;
  };
  const exports = load(new URL(file, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replaceAll("%20", " "));

  return {
    exports,
    tree: null,
    draw(name, props = {}) {
      this.name = name; this.props = props;
      cursor = 0;
      this.tree = exports[name](props);
      const run = effects; effects = [];
      run.forEach((effect) => effect());
      return this.tree;
    },
    again(props = this.props) { return this.draw(this.name, props); },
    async settle() { for (let i = 0; i < 20; i++) await Promise.resolve(); return this.again(); },
  };
}

export function all(node, matches, found = []) {
  if (!node || typeof node !== "object") return found;
  if (Array.isArray(node)) { node.forEach((child) => all(child, matches, found)); return found; }
  if (matches(node)) found.push(node);
  all(node.props?.children, matches, found);
  return found;
}

export function textOf(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return node && typeof node === "object" ? textOf(node.props?.children) : "";
}

export const named = (tree, type) => all(tree, (node) => node.type === type);
export const button = (tree, words) =>
  all(tree, (node) => (node.type === "button" || node.type === "Button") && textOf(node).includes(words))[0];
