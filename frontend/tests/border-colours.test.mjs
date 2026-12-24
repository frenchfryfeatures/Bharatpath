// Tailwind 4 draws `border` without a colour in the colour of the text, so an
// element that names no border colour gets a black outline (launch test,
// 2026-12-23: eight boxes and buttons looked unfinished).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function files(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? files(file) : entry.name.endsWith(".tsx") ? [file] : [];
  });
}

const bare = (name) => name.replace(/^(?:[^[\]:]+:)*!?/, "");
/** `border`, `border-b`, `border-2`, `border-[1.5px]`: a line, and no colour. */
const isLine = (name) => /^border(-[trblxy])?(-[1-9]\d*|-\[\d[^\]]*\])?$/.test(bare(name));
const css = fs.readFileSync(path.join(root, "app/globals.css"), "utf8");
/** The colours we named ourselves, such as `border-line`. */
const named = new Set(Array.from(css.matchAll(/--color-([a-z0-9-]+)\s*:/g), ([, name]) => name));
/** Classes of ours whose own rule gives the border its colour. */
const coloured = new Set(Array.from(css.matchAll(/([^{}]+)\{[^{}]*border-color\s*:/g), ([, selector]) => selector.match(/\.[\w-]+/g) ?? []).flat().map((name) => name.slice(1)));
const isColour = (name) => {
  if (coloured.has(name)) return true;
  const colour = /^border(?:-[trblxy])?-(.+)$/.exec(bare(name))?.[1].replace(/\/\d+$/, "") ?? "";
  return named.has(colour) || /^(\[(#|var|rgb|hsl|color)|\(|(transparent|current|white|black|inherit)$|[a-z]+-\d+$)/.test(colour);
};

function colourless(file) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  (function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attribute = (name) => node.attributes.properties.find((item) => ts.isJsxAttribute(item) && item.name.getText() === name)?.initializer;
      const written = attribute("className");
      const classes = written && ts.isStringLiteral(written) ? written.text.split(/\s+/) : [];
      const styled = /border/i.test(attribute("style")?.getText() ?? "");
      if (classes.some(isLine) && !classes.some(isColour) && !styled) {
        found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  })(source);
  return found;
}

test("nothing is outlined in black because its border has no colour", () => {
  const pages = ["app", "components", "features"].flatMap(files);
  assert.ok(pages.length > 100, "looked in the right place");
  assert.deepEqual(pages.flatMap(colourless), []);
});
