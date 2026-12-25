/* global __dirname */
// Runs one source file with stand-ins for what it imports, and just enough of
// React to press a button and look at the screen again.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const jsx = (type, props) => ({ type, props });

function load(file, imports, globals = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, setTimeout, clearTimeout, setInterval, clearInterval, Date, performance, ...globals,
    require: (name) => {
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (!(name in imports)) throw new Error(`no stub for ${name} in ${file}`);
      return imports[name];
    },
  });
  return exports;
}

/** Any name, as itself: an icon or a view nobody looks inside. */
const names = new Proxy({}, { get: (_, name) => (name === '__esModule' ? false : name) });
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = async () => { for (let i = 0; i < 5; i += 1) await new Promise((done) => setImmediate(done)); };

function mount(render) {
  const cells = [];
  let cursor = 0;
  let queue = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const memo = (make, deps) => {
    const i = cursor++;
    if (!cells[i] || !same(cells[i].deps, deps)) cells[i] = { value: make(), deps };
    return cells[i].value;
  };
  const React = {
    useState(initial) {
      const i = cursor++;
      if (!(i in cells)) cells[i] = typeof initial === 'function' ? initial() : initial;
      return [cells[i], (next) => { cells[i] = typeof next === 'function' ? next(cells[i]) : next; }];
    },
    useRef(initial) { const i = cursor++; if (!(i in cells)) cells[i] = { current: initial }; return cells[i]; },
    useMemo: memo,
    useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect(run, deps) {
      const i = cursor++;
      if (!cells[i] || !same(cells[i].deps, deps)) { cells[i]?.clean?.(); cells[i] = { deps }; queue.push([i, run]); }
    },
  };
  const app = {
    React: { __esModule: true, default: React, ...React },
    out: null,
    draw() {
      cursor = 0;
      app.out = render();
      const now = queue; queue = [];
      now.forEach(([i, run]) => { cells[i].clean = run(); });
      return app.out;
    },
    async settle() { for (let i = 0; i < 3; i += 1) { await settle(); app.draw(); } },
    /** The screen closes. */
    close() { cells.forEach((cell) => cell?.clean?.()); },
  };
  return app;
}

/** Every element on the screen, with the screen's own parts opened up. */
function open(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(open);
  if (typeof node.type === 'function') return open(node.type(node.props));
  return [node, ...open(node.props?.children)];
}
const words = (node) => (node == null || typeof node === 'boolean' ? ''
  : Array.isArray(node) ? node.map(words).join('')
  : typeof node === 'object' ? words(node.props?.children) : String(node));
const textOf = (nodes) => nodes.map((node) => (node.type === 'Text' ? words(node) : '')).filter(Boolean).join('\n');

module.exports = { load, mount, names, open, plain, settle, textOf, words };
