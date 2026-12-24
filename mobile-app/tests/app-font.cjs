/* global __dirname */
// React Native draws a text that names no font in the phone's own, so 212 texts
// (the score page, Track, the interview, resume history) stood beside General
// Sans in Roboto or San Francisco (launch test, 2026-12-23).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const { load } = require('./support/screen.cjs');

const ROOT = path.resolve(__dirname, '..');

/** The style a text ends up with, inside another text or on its own. */
function drawn(style, inside = false) {
  const flatten = (given) => (Array.isArray(given) ? Object.assign({}, ...given.map(flatten)) : given || undefined);
  const element = (type, props) => ({ type, props });
  const { Text } = load('components/AppText.tsx', {
    react: { createContext: () => ({ Provider: 'Provider' }), useContext: () => inside },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { StyleSheet: { flatten }, Text: 'NativeText' },
  });
  const tree = Text({ style, children: 'words' });
  const text = tree.type === 'NativeText' ? tree : tree.props.children;
  assert.equal(text.props.children, 'words');
  return flatten(text.props.style) ?? {};
}

test('a text that names no font is drawn in the app\'s own, by its weight', () => {
  const family = (fontWeight) => drawn({ fontSize: 14, fontWeight }).fontFamily;
  assert.equal(drawn(undefined).fontFamily, 'GeneralSans-Regular');
  assert.equal(family('400'), 'GeneralSans-Regular');
  assert.equal(family('normal'), 'GeneralSans-Regular');
  assert.equal(family('500'), 'GeneralSans-Medium');
  assert.equal(family('600'), 'GeneralSans-Semibold');
  assert.equal(family('700'), 'GeneralSans-Bold');
  assert.equal(family('800'), 'GeneralSans-Bold');
  assert.equal(family('bold'), 'GeneralSans-Bold');
});

test('a bold font is not made bold a second time', () => {
  assert.equal(drawn({ fontWeight: '700' }).fontWeight, 'normal');
});

test('a text that names its font keeps it', () => {
  assert.deepEqual(drawn([{ fontFamily: 'SpaceMono-Bold' }, { fontSize: 40 }]), { fontFamily: 'SpaceMono-Bold', fontSize: 40 });
});

test('words inside a sentence share its font, unless they are given a weight', () => {
  assert.equal(drawn({ color: '#FF8A26' }, true).fontFamily, undefined);
  assert.equal(drawn({ fontWeight: '700' }, true).fontFamily, 'GeneralSans-Bold');
});

test('no text in the app is left to the phone\'s own font', () => {
  // Nobody reads these: the boxes behind the code squares, and a flag.
  const NOT_READ = ['hiddenInput', 'flagEmoji'];
  const found = [];
  const walk = (folder) => fs.readdirSync(folder, { withFileTypes: true }).forEach((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return walk(file);
    if (!file.endsWith('.tsx') || entry.name === 'AppText.tsx') return;
    const code = fs.readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const isText = (node) => ts.isJsxElement(node) && /^(Animated\.)?Text$/.test(node.openingElement.tagName.getText());
    const ours = /import \{ Text \} from '@\/components\/AppText'/.test(code);
    const styles = {};
    const gather = (node) => {
      if (ts.isCallExpression(node) && /StyleSheet\.create$/.test(node.expression.getText()) && ts.isObjectLiteralExpression(node.arguments[0])) {
        for (const one of node.arguments[0].properties) if (ts.isPropertyAssignment(one)) styles[one.name.getText()] = one.initializer.getText();
      }
      ts.forEachChild(node, gather);
    };
    gather(source);
    const visit = (node) => {
      ts.forEachChild(node, visit);
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const name = node.tagName.getText();
      if (!/^(Text|TextInput|Animated\.Text)$/.test(name) || (ours && name === 'Text')) return;
      for (let above = node.parent.parent; above; above = above.parent) if (isText(above) && above.openingElement !== node) return;
      const given = node.attributes.properties.find((one) => one.name?.getText() === 'style')?.getText() ?? '';
      const named = [...given.matchAll(/\b\w*[sS](?:tyles)?\.(\w+)/g)].map((match) => match[1]);
      if (named.some((style) => NOT_READ.includes(style))) return;
      if (/fontFamily|Typography\./.test(given + named.map((style) => styles[style] ?? '').join(' '))) return;
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      found.push(`${path.relative(ROOT, file).replaceAll('\\', '/')}:${line + 1}`);
    };
    visit(source);
  });
  ['app', 'components', 'screens'].forEach((folder) => walk(path.join(ROOT, folder)));
  assert.deepEqual(found, []);
});
