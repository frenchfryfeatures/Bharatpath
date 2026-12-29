// Draws a component to real HTML, with every file it imports loaded for real
// except the ones a test gives. For pages whose promise is what a person reads.
// Paths are from the frontend folder.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

export function loader(modules = {}, globals = {}) {
  const loaded = new Map();
  const load = (file) => {
    if (loaded.has(file)) return loaded.get(file);
    const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    const exports = {};
    loaded.set(file, exports);
    vm.runInThisContext(`(function (exports, require, ${Object.keys(globals).join(", ")}) {${outputText}\n})`, { filename: file })(
      exports,
      (name) => {
        if (name in modules) return modules[name];
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : name.startsWith(".") ? path.resolve(path.dirname(file), name) : null;
        const found = base && [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((each) => fs.existsSync(each));
        return found ? load(found) : require(name);
      },
      ...Object.values(globals),
    );
    return exports;
  };
  return (file) => load(path.join(root, file));
}

export const html = (component, props) => renderToStaticMarkup(createElement(component, props));
/** What a person reads, a line for each piece of text. */
export const lines = (markup) => markup.replace(/<[^>]*>/g, "\n").replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replaceAll("&quot;", '"')
  .split("\n").map((line) => line.trim()).filter(Boolean);
