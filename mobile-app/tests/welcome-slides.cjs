// The moving slides on the first page (2026-12-28): five pictures with a good
// word each, on a timer, round and round. A person can hold one still, swipe
// either way, and somebody who asked for less motion is never moved along.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, screen, reactNative } = require('./support/screen.cjs');
const { lines, measure } = require('./support/text-lines.cjs');

const SLIDES = ['Build your career profile', 'Find jobs that fit you', 'Practise for the big day', 'Grow a little every day', 'Good news finds you'];

/** React Native's animations, on a clock the test moves. */
function clock() {
  const running = new Map();
  class Value {
    constructor(value) { this.value = value; }
    setValue(value) { this.stopAnimation(); this.value = value; }
    stopAnimation(done) { const was = running.get(this); running.delete(this); was?.done?.({ finished: false }); done?.(this.value); }
    interpolate() { return this; }
  }
  const timing = (value, { toValue, duration }) => ({
    start(done) { value.stopAnimation(); running.set(value, { from: value.value, toValue, duration, spent: 0, done }); if (!duration) finish(value); },
  });
  const finish = (value) => { const { toValue, done } = running.get(value); running.delete(value); value.value = toValue; done?.({ finished: true }); };
  const Animated = { Value, View: 'View', timing, add: (a) => a, modulo: (a) => a };
  const pass = (ms) => {
    for (let left = ms; left > 0; left -= 50) {
      for (const [value, each] of [...running]) {
        if (running.get(value) !== each) continue;
        each.spent += 50;
        value.value = each.from + (each.toValue - each.from) * Math.min(1, each.spent / each.duration);
        if (each.spent >= each.duration) finish(value);
      }
    }
  };
  return { Animated, pass, running };
}

async function open({ still = false, reader = false, os = 'android', width = 360, height = 800 } = {}) {
  const time = clock();
  const page = screen(() => view.WelcomeSlides({}));
  let focus;
  const native = new Proxy(reactNative, { get: (all, name) => ({
    Animated: time.Animated,
    Platform: { OS: os },
    Easing: { linear: 0, out: () => 0, cubic: 0 },
    PanResponder: { create: (handlers) => ({ panHandlers: { swipe: handlers } }) },
    AccessibilityInfo: { isScreenReaderEnabled: async () => reader, addEventListener: () => ({ remove() {} }) },
    useWindowDimensions: () => ({ width, height, scale: 2, fontScale: 1 }),
  }[name] ?? all[name]) });
  const view = load('screens/onboarding/WelcomeSlides.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': native,
    'expo-router': { useFocusEffect: (run) => { focus = run; page.react.useEffect(run, [run]); } },
    '@/hooks/useReducedMotion': { useReducedMotion: () => still },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': native }),
  });
  await page.settle();
  const slides = () => page.all().find((node) => node.props.accessibilityRole === 'adjustable').props;
  const at = () => SLIDES.findIndex((title) => slides().accessibilityLabel.startsWith(title)) + 1;
  const pass = async (ms) => { time.pass(ms); await page.settle(); };
  const swipe = async (dx, vx = 0) => { slides().swipe.onPanResponderRelease({}, { dx, vx }); await page.settle(); };
  const act = async (actionName) => { slides().onAccessibilityAction({ nativeEvent: { actionName } }); await page.settle(); };
  return { page, view, slides, at, pass, swipe, act, time, leave: () => focus };
}

test('five slides, each with a picture, a title, a sentence and a good word', async () => {
  const { page, view } = await open();
  assert.deepEqual(Array.from(view.WELCOME_SLIDES, (slide) => slide.title), SLIDES);
  const pictures = page.all().filter((node) => node.props.testID === 'slide-picture');
  assert.equal(pictures.length, 5);
  assert.equal(page.all().filter((node) => ['Image', 'FeatureArt'].includes(node.type)).length, 5);
  // The brand's purple, not the blue of the interview card on Home.
  for (const art of page.all().filter((node) => node.type === 'FeatureArt')) assert.equal(art.props.purple, true);
  for (const slide of view.WELCOME_SLIDES) {
    for (const words of [slide.title, slide.text, slide.note]) assert.ok(page.shows(words), words);
    assert.ok(slide.text.length <= 140, `${slide.title}: short enough to read before it moves`);
    assert.ok(slide.note.length <= 32, slide.note);
  }
});

test('each good word has a thin outline of its own beside it', async () => {
  const { page, view } = await open();
  const icons = view.WELCOME_SLIDES.map((slide) => {
    const pill = page.all().filter((node) => node.type === 'View' && [node.props.children].flat().some((child) => child?.props?.children === slide.note)).at(-1);
    return pill.props.children[0];
  });
  assert.deepEqual(icons.map((icon) => icon.type), ['Sprout', 'BadgeCheck', 'Smile', 'Footprints', 'Megaphone']);
  for (const icon of icons) assert.deepEqual([icon.props.size, icon.props.strokeWidth, icon.props.weight, icon.props.fill], [16, 1.75, undefined, undefined]);
});

const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

test('every title is one line and every paragraph two, the second shorter, on any phone', async () => {
  for (const [width, height] of [[320, 568], [346, 740], [360, 592], [360, 800], [375, 667], [390, 844], [412, 915], [430, 932], [480, 1000]]) {
    const { page, view } = await open({ width, height });
    const taken = (words) => {
      const style = flat(page.all().find((node) => node.type === 'Text' && node.props.children === words).props.style);
      const beside = 2 * flat(page.all().find((node) => node.props.testID === 'slide-title').props.style).paddingHorizontal;
      const room = Math.min(style.maxWidth, width - beside);
      // A phone may draw a letter a little wider than the font says.
      return [1, 0.985, 0.965].map((share) => lines(words, style, room * share).map((line) => measure(line, style)));
    };
    for (const slide of view.WELCOME_SLIDES) {
      for (const widths of taken(slide.title)) assert.equal(widths.length, 1, `${width}: ${slide.title}`);
      for (const widths of taken(slide.text)) {
        assert.equal(widths.length, 2, `${width}: ${slide.text}`);
        assert.ok(widths[1] < widths[0] * 0.85, `${width}: the second line of "${slide.text}" is ${Math.round(100 * widths[1] / widths[0])}% of the first`);
      }
    }
  }
});

test('titles, paragraphs and good words start at the same height on every slide, in any text size', async () => {
  // Each kind is a row of its own, as tall as its tallest, so nothing jumps when
  // large text makes one title longer than another.
  const { page, view } = await open();
  const rows = [['slide-title', 'title'], ['slide-text', 'text'], ['slide-note', 'note']];
  for (const [id, part] of rows) {
    const row = page.all().find((node) => [node.props.children].flat(Infinity).filter((child) => child?.props?.testID === id).length === 5);
    assert.ok(row, id);
    assert.equal(flat(row.props.style).flexDirection, 'row');
    for (const slide of view.WELCOME_SLIDES) assert.ok(JSON.stringify(row.props.children).includes(slide[part]), slide[part]);
  }
});

test('they promise nothing the app does not do', async () => {
  const { view } = await open();
  const words = JSON.stringify(view.WELCOME_SLIDES);
  // No job, pay or score is promised, nothing is called free, and nobody is told when an employer only looks.
  assert.doesNotMatch(words, /guarantee|\bfree\b|\d+%|lakh|₹|dream job|\bviews? your|\blooks? at your|gauge/i);
  assert.match(words, /Scoring starts once you have a plan or a college seat\./);
});

test('they move by themselves, and go round and round', async () => {
  const { at, pass, view } = await open();
  const seen = [at()];
  for (let i = 0; i < 11; i++) { await pass(view.SLIDE_MS); seen.push(at()); }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2]);
});

test('the bars on top say which one this is', async () => {
  const { page, pass, view } = await open();
  const full = () => page.all().filter((node) => /^slide-bar/.test(node.props.testID ?? '')).map((node) => node.props.testID.split(':')[1]);
  assert.deepEqual(full(), ['now', 'next', 'next', 'next', 'next']);
  await pass(view.SLIDE_MS * 2);
  assert.deepEqual(full(), ['done', 'done', 'now', 'next', 'next']);
  await pass(view.SLIDE_MS * 3);
  assert.deepEqual(full(), ['now', 'next', 'next', 'next', 'next']);
});

test('the timer is shown by one bar that stays on the page', async () => {
  // React Native stops an animation when the last thing showing it goes away, so a
  // timer drawn inside the bar of its own slide stopped for good after the first one.
  const { page, pass, view } = await open();
  const inside = (node) => [node?.props?.children].flat(Infinity).flatMap((child) => (child?.props ? [child, ...inside(child)] : []));
  const lefts = [];
  for (let i = 0; i < 6; i++) {
    const timer = page.all().filter((node) => node.props.testID === 'slide-timer');
    assert.equal(timer.length, 1);
    for (const bar of page.all().filter((node) => /^slide-bar/.test(node.props.testID ?? ''))) assert.ok(!inside(bar).includes(timer[0]));
    lefts.push(Object.assign({}, ...[timer[0].props.style].flat(Infinity)).left);
    await pass(view.SLIDE_MS);
  }
  assert.equal(new Set(lefts).size, 5, 'it goes to each bar');
  assert.equal(lefts[5], lefts[0]);
});

test('the pale circle is behind the drawing', async () => {
  const { page } = await open();
  for (const picture of page.all().filter((node) => node.props.testID === 'slide-picture')) {
    const [circle, drawing] = picture.props.children;
    assert.equal(circle.props.children, undefined);
    // A drawing on its own is painted under anything with a position; in a View it is not.
    assert.equal(drawing.type, 'View');
  }
});

test('a finger on the slide holds it, and it carries on from there', async () => {
  const { slides, at, pass, view, page } = await open();
  await pass(view.SLIDE_MS - 1000);
  slides().onTouchStart(); await page.settle();
  await pass(view.SLIDE_MS * 4);
  assert.equal(at(), 1, 'held');
  slides().onTouchEnd(); await page.settle();
  await pass(500);
  assert.equal(at(), 1, 'the second that was left is still there');
  await pass(600);
  assert.equal(at(), 2);
});

test('a swipe goes on or back, past either end, and a small one goes nowhere', async () => {
  const { at, swipe, pass, view } = await open();
  await swipe(120);
  assert.equal(at(), 5, 'back from the first is the last');
  await swipe(-120);
  assert.equal(at(), 1);
  await swipe(-20);
  assert.equal(at(), 1);
  await swipe(-20, -0.8);
  assert.equal(at(), 2, 'a quick flick counts');
  await pass(view.SLIDE_MS);
  assert.equal(at(), 3, 'and the timer starts again');
});

test('somebody who asked for less motion, or uses a screen reader, moves them alone', async () => {
  for (const setting of [{ still: true }, { reader: true }]) {
    const { at, pass, act, view, slides } = await open(setting);
    await pass(view.SLIDE_MS * 3);
    assert.equal(at(), 1, JSON.stringify(setting));
    await act('increment');
    assert.equal(at(), 2);
    assert.equal(slides().accessibilityValue.text, 'Slide 2 of 5');
    await act('decrement');
    await act('decrement');
    assert.equal(at(), 5);
  }
});

test('a browser, which always says a screen reader is on, still moves', async () => {
  const { at, pass, view } = await open({ reader: true, os: 'web' });
  await pass(view.SLIDE_MS);
  assert.equal(at(), 2);
});

test('the timer stops while another page is on top', async () => {
  const { leave, time } = await open();
  const stop = leave()();
  assert.ok(time.running.size > 0);
  stop();
  assert.equal(time.running.size, 0);
});
