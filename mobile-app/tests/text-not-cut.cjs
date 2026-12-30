/* global __dirname */
// Two large lines of type that lost part of themselves (2026-12-23).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const number = (rule, name) => Number(rule.match(new RegExp(`${name}[:=]\\s?\\{?([\\d.]+)`))[1]);

// The picture people post. One line is cut at its own height, and at 46 for
// 42-point type the "p" and "g" of "Developing" lost their tails. The typeface
// needs 7/6 of its size.
test('the band on the shared card keeps its tails', () => {
  const source = read('screens/onboarding/ShareResultScreen.tsx');
  for (const style of ['bigScoreText', 'revealedBandText']) {
    const rule = source.split(`  ${style}: {`)[1].split('}')[0];
    const [size, line] = [number(rule, 'fontSize'), number(rule, 'lineHeight')];
    assert.ok(line >= (size * 7) / 6, `${style}: ${line} for ${size}`);
  }
});

// The number and band stand at the foot of the card, over the picture the website has.
test('the shared card keeps its number at the bottom, over the same picture as the website', () => {
  const source = read('screens/onboarding/ShareResultScreen.tsx');
  const rule = source.split('  exactScoreContainer: {')[1].split('}')[0];
  assert.match(rule, /justifyContent: 'flex-end'/);
  assert.match(source, /<CardArt \/>/);
  const app = read('components/cards/cardArtXml.ts').match(/`(<svg[\s\S]+<\/svg>)`/)[1];
  const website = read('../frontend/public/images/bharatpath-card.svg');
  assert.equal(app, website.replace(/\r\n/g, '\n').trim());
});

// The home banner shrinks to fit. "Your next opportunity" is 196 wide at full
// size, and a 360-wide phone, the commonest in India, has 154 for it. Any less
// room to shrink and it reads "Your next opportunity...".
test('the home banner is read whole on a narrow phone', () => {
  const source = read('screens/home/HomeScreen.tsx');
  const title = source.split('style={styles.heroTitle}')[1].split("starts here.")[0];
  const smallest = number(title, 'minimumFontScale');
  assert.ok(196.1 * smallest <= 154, `at ${smallest} it still needs ${(196.1 * smallest).toFixed(0)}`);
});

// Android can measure a label narrower than it draws it. A label only as wide
// as its own words then loses the last one, and "A number" read "A".
test('every password rule fills its row, so its last word stays', () => {
  const signUp = read('screens/auth/SignUpScreen.tsx');
  const rows = signUp.slice(signUp.indexOf('{requirements.map('), signUp.indexOf('Must be at least 8 characters'));
  assert.match(rows, /<Text[^>]*style=\{\[styles\.inputHint, \{[^}]*\bflex: 1\b[^}]*\}\]\}>\{label\}/);
  const change = read('screens/profile/ChangePasswordModal.tsx').split('  checkLabel: {')[1].split('}')[0];
  assert.match(change, /\bflex: 1\b/);
});

// The rules open under the password as soon as it is typed. The screen made
// room for the field alone, and on a short phone the last rule was under the
// keyboard.
test('the whole password box is brought above the keyboard as it opens', () => {
  const ts = require('typescript');
  const vm = require('node:vm');
  const tree = ts.createSourceFile('s.tsx', read('screens/auth/SignUpScreen.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const code = [];
  (function walk(node) {
    if (ts.isVariableDeclaration(node) && ['onFieldLayout', 'scrollToField'].includes(node.name.getText(tree))) {
      const name = node.name.getText(tree);
      code.push(`const ${name} = ${node.initializer.getText(tree)}; exports.${name} = ${name};`);
    }
    ts.forEachChild(node, walk);
  })(tree);
  const at = [];
  const viewHeight = { current: Infinity };
  const context = {
    exports: {}, viewHeight, fieldOffsets: { current: {} }, formYRef: { current: 300 }, activeFieldKey: { current: null },
    scrollRef: { current: { scrollTo: ({ y }) => at.push(y) } }, setTimeout: (run) => run(),
  };
  vm.runInNewContext(ts.transpileModule(code.join('\n'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context);
  const { onFieldLayout, scrollToField } = context.exports;
  const drawn = (height) => onFieldLayout('password', { nativeEvent: { layout: { y: 400, height } } });

  // A 640-high phone keeps about 250 of the form above its keyboard.
  viewHeight.current = 250;
  drawn(120);
  scrollToField('password');
  assert.equal(at.at(-1), 630, 'the field alone sits near the top, as before');
  drawn(216);
  assert.ok(at.at(-1) + 250 >= 300 + 400 + 216, `the last rule ends at 916, the screen at ${at.at(-1) + 250}`);
  assert.ok(at.at(-1) <= 700, 'and the password itself is still on the screen');

  // On a taller phone it all fits where it was.
  viewHeight.current = 420;
  scrollToField('password');
  assert.equal(at.at(-1), 630);
});
