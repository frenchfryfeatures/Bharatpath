// Puts Google's face finder where the browser can load it from our own site
// (public/face-detection/<version>/, not committed). A video interview's live
// checks run in the browser, so nothing about a student's picture goes to
// anyone for them, not even a request for the finder itself.
//
// `npm run dev` and `npm run build` run this first.
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";

const FILES = [
  "face_mesh.js",
  "face_mesh.binarypb",
  "face_mesh_solution_packed_assets.data",
  "face_mesh_solution_packed_assets_loader.js",
  "face_mesh_solution_simd_wasm_bin.data",
  "face_mesh_solution_simd_wasm_bin.js",
  "face_mesh_solution_simd_wasm_bin.wasm",
  "face_mesh_solution_wasm_bin.js",
  "face_mesh_solution_wasm_bin.wasm",
];

const from = new URL("../node_modules/@mediapipe/face_mesh/", import.meta.url);
const { version } = JSON.parse(await readFile(new URL("package.json", from), "utf8"));
const to = new URL(`../public/face-detection/${version}/`, import.meta.url);

const size = (file) => stat(file).then((info) => info.size, () => -1);

await mkdir(to, { recursive: true });
for (const file of FILES) {
  const [source, copy] = [new URL(file, from), new URL(file, to)];
  if ((await size(source)) !== (await size(copy))) await copyFile(source, copy);
}
