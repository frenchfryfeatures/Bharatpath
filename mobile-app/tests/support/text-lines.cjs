/* global __dirname */
// How words break into lines on a phone, worked out from the letter widths in
// the app's own font files. Pairs of letters a font moves closer together are
// not counted, so a real line is a little shorter than the answer, never longer.
const fs = require('node:fs');
const path = require('node:path');

const fonts = new Map();
function font(name) {
  if (fonts.has(name)) return fonts.get(name);
  const file = fs.readFileSync(path.join(__dirname, '../../assets/fonts', `${name}.ttf`));
  const tables = {};
  for (let i = 0; i < file.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    tables[file.toString('latin1', at, at + 4)] = file.readUInt32BE(at + 8);
  }
  const { cmap, head, hhea, hmtx } = tables;
  const perEm = file.readUInt16BE(head + 18);
  const widths = file.readUInt16BE(hhea + 34);
  // The table from characters to letters: format 4, which every such font has.
  let map;
  for (let i = 0; i < file.readUInt16BE(cmap + 2); i++) {
    const at = cmap + file.readUInt32BE(cmap + 4 + i * 8 + 4);
    if (file.readUInt16BE(at) === 4) map = at;
  }
  const parts = file.readUInt16BE(map + 6) / 2;
  const glyph = (code) => {
    for (let i = 0; i < parts; i++) {
      if (code > file.readUInt16BE(map + 14 + i * 2)) continue;
      const start = map + 16 + parts * 2 + i * 2;
      if (code < file.readUInt16BE(start)) return 0;
      const shift = file.readUInt16BE(start + parts * 2);
      const range = start + parts * 4;
      const offset = file.readUInt16BE(range);
      if (!offset) return (code + shift) & 0xffff;
      const found = file.readUInt16BE(range + offset + (code - file.readUInt16BE(start)) * 2);
      return found ? (found + shift) & 0xffff : 0;
    }
    return 0;
  };
  const width = (letter) => {
    const id = glyph(letter.codePointAt(0));
    if (!id) throw new Error(`${name} has no "${letter}"`);
    return file.readUInt16BE(hmtx + Math.min(id, widths - 1) * 4) / perEm;
  };
  fonts.set(name, width);
  return width;
}

/** The width of some words, in the same units as the style. */
function measure(words, { fontFamily, fontSize, letterSpacing = 0 }) {
  const width = font(fontFamily);
  return [...words].reduce((sum, letter) => sum + width(letter) * fontSize + letterSpacing, 0);
}

/** The lines the words take in a box this wide. */
function lines(words, style, room) {
  const done = [''];
  for (const word of words.split(' ')) {
    const longer = done.at(-1) ? `${done.at(-1)} ${word}` : word;
    if (done.at(-1) && measure(longer, style) > room) done.push(word);
    else done[done.length - 1] = longer;
  }
  return done;
}

module.exports = { lines, measure };
