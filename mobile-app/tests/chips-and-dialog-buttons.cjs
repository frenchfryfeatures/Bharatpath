// Long chips stay inside their card, and a two-button dialog keeps each label on
// one line with both buttons the same height (2026-12-18).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const read = (relative) => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');

/** The dialog as `AppAlertRoot` would draw it for one `AppAlert.alert` call. */
function dialog(buttons) {
  const compiled = ts.transpileModule(read('components/feedback/AppAlert.tsx'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const element = (type, props, ...children) => ({ type, props: { ...props, children } });
  const react = {
    createElement: element,
    useState: () => [{ title: 'Title', buttons }, () => {}],
    useEffect: () => {},
  };
  const imports = {
    react: { __esModule: true, default: react, ...react },
    '@/components/layout/AppModal': { AppModal: 'Modal' },
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: (s) => s } },
    'phosphor-react-native': { X: 'X' },
    '@/theme/tokens': { Colors: { red: {}, surface: {} }, Radii: {} },
    '@/utils/logger': { logger: { warn: () => {} } },
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: (name) => imports[name] });
  const nodes = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    nodes.push(node);
    walk(node.props.children);
  };
  walk(exports.AppAlertRoot());
  const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  const pressables = nodes.filter((n) => n.type === 'Pressable');
  const row = nodes.find((n) => n.type === 'View' && n.props.children.flat().some((c) => c?.type === 'Pressable'));
  return { row: flat(row.props.style), buttons: pressables.map((p) => flat(p.props.style({ pressed: false }))) };
}

test('a short pair sits side by side, equal height, with room for the label', () => {
  const { row, buttons } = dialog([{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm hire' }]);
  assert.equal(row.flexDirection, 'row');
  assert.equal(row.alignItems, 'stretch', 'one button must never be taller than the other');
  for (const button of buttons) assert.ok(button.paddingHorizontal <= 12, 'half-width buttons need the text width');
});

test('a label too long for half the dialog stacks the two buttons', () => {
  const { row, buttons } = dialog([{ text: 'Cancel', style: 'cancel' }, { text: 'Leave and keep on device' }]);
  assert.equal(row.flexDirection, 'column');
  for (const button of buttons) assert.equal(button.width, '100%');
});

test('no chip on the job page can grow wider than its card', () => {
  const screen = read('screens/jobs/JobDetailScreen.tsx');
  const style = (name) => {
    const found = screen.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`));
    assert.ok(found, `${name} is a style`);
    return found[1];
  };
  for (const name of ['chip', 'skillChip', 'benefitChip', 'skillChipOutline']) {
    assert.match(style(name), /maxWidth: '100%'/, `${name} stays inside the card`);
  }
  for (const name of ['chipText', 'skillChipText', 'benefitChipText', 'skillChipOutlineText']) {
    assert.match(style(name), /flexShrink: 1/, `${name} wraps instead of overflowing`);
  }
});
