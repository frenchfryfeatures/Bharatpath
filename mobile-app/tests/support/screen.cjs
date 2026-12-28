/* global __dirname */
// Runs one real screen of the app in a test: enough of React for state, refs
// and effects, and stand-ins for everything the test does not look at.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');
function load(relative, dependencies = {}) {
  const filename = path.join(root, relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.require = (name) => (name in dependencies ? dependencies[name] : standIn);
  loaded._compile(compiled, filename);
  return loaded.exports;
}
/** What the test does not look at: a component is its own name, a function does nothing. */
const standIn = new Proxy({}, {
  get: (_, name) => (name === '__esModule' ? true : /^[A-Z]/.test(String(name)) ? name : () => undefined),
});

// A build people install.
global.__DEV__ = false;
// Scrolling to a field is the phone's job.
global.requestAnimationFrame = () => 0;
global.cancelAnimationFrame = () => {};

/** Enough of React to run one screen: state, refs, and effects that watch their inputs. */
function screen(draw) {
  const places = new Map(); // Each component keeps its own state, by its place on the page.
  let cells;
  let at = 0;
  let changed = false;
  const queued = [];
  const cell = (make) => { const i = at++; if (!(i in cells)) cells[i] = make(); return cells[i]; };
  const same = (now, before) => Boolean(now && before && now.every((value, i) => Object.is(value, before[i])));
  const remember = (make, inputs) => {
    const held = cell(() => ({}));
    if (!same(inputs, held.inputs)) Object.assign(held, { value: make(), inputs });
    return held.value;
  };
  const react = {
    memo: (component) => component,
    useState(initial) {
      const held = cell(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      held.set ??= (next) => {
        const value = typeof next === 'function' ? next(held.value) : next;
        if (!Object.is(value, held.value)) { held.value = value; changed = true; }
      };
      return [held.value, held.set];
    },
    createContext: (value) => ({ value, Provider: 'Provider' }),
    useContext: (context) => context.value,
    useRef: (initial) => cell(() => ({ current: initial })),
    useMemo: remember,
    useCallback: (fn, inputs) => remember(() => fn, inputs),
    useEffect(run, inputs) {
      const held = cell(() => ({}));
      if (same(inputs, held.inputs)) return;
      held.inputs = inputs;
      queued.push(() => { held.stop?.(); const stop = run(); held.stop = typeof stop === 'function' ? stop : undefined; });
    },
  };
  react.default = react;
  react.__esModule = true;
  const element = (type, props, key) => ({ type, key, props: props ?? {} });
  const jsx = { jsx: element, jsxs: element, Fragment: 'Fragment' };
  let tree;
  const present = new Set();
  // A component no longer on the page is cleaned up after, and forgets.
  const forget = () => places.forEach((held, place) => {
    if (present.has(place)) return;
    held.forEach((each) => each?.stop?.());
    places.delete(place);
  });
  const drawn = (node, place) => {
    if (Array.isArray(node)) return node.map((child, i) => drawn(child, `${place}.${child?.key ?? i}`));
    if (!node || typeof node !== 'object' || !node.props) return node;
    if (typeof node.type !== 'function') return { ...node, props: { ...node.props, children: drawn(node.props.children, place) } };
    const here = `${place}/${node.type.name}`;
    present.add(here);
    if (!places.has(here)) places.set(here, []);
    cells = places.get(here);
    at = 0;
    return drawn(node.type(node.props), here);
  };
  const settle = async () => {
    for (let turn = 0; turn < 40; turn++) {
      changed = false;
      present.clear();
      tree = drawn({ type: draw, props: {} }, '');
      forget();
      queued.splice(0).forEach((run) => run());
      await new Promise((resolve) => setImmediate(resolve));
      if (!changed && !queued.length) return;
    }
    throw new Error('the screen never settled');
  };
  const under = (node) => (Array.isArray(node) ? node.flatMap((child) => under(child))
    : node && typeof node === 'object' && node.props ? [node, ...under(node.props.children)] : []);
  const words = (node) => (Array.isArray(node) ? node.map(words).join('')
    : node && typeof node === 'object' && node.props ? words(node.props.children) : ['string', 'number'].includes(typeof node) ? String(node) : '');
  const press = async (label) => {
    const button = under(tree).find((node) => node.props.onPress && ['Pressable', 'Text'].includes(node.type) && words(node).includes(label));
    assert.ok(button, `there is a "${label}" button`);
    button.props.onPress();
    await settle();
  };
  const shows = (text) => under(tree).some((node) => node.type === 'Text' && words(node).includes(text));
  const text = () => under(tree).filter((node) => node.type === 'Text').map(words).join(' ');
  return { react, jsx, settle, press, shows, text, textOf: words, all: () => under(tree) };
}

/** React Native's own names, with the few a screen calls at once. */
const reactNative = new Proxy({}, {
  get: (_, name) => ({
    StyleSheet: { create: (styles) => styles, hairlineWidth: 1 },
    Platform: { OS: 'android', select: (choices) => choices.android ?? choices.default },
    Keyboard: { addListener: () => ({ remove() {} }) },
    BackHandler: { addEventListener: () => ({ remove() {} }) },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    useWindowDimensions: () => ({ width: 360, height: 780, fontScale: 1 }),
    Animated: { View: 'View', Text: 'Text', Value: class { setValue() {} interpolate() { return this; } }, timing: () => ({ start() {} }), sequence: () => ({}), loop: () => ({ start() {}, stop() {} }) },
    Easing: { out: () => 0, inOut: () => 0, cubic: 0, ease: 0 },
  }[name] ?? name),
});

module.exports = { load, screen, reactNative };
