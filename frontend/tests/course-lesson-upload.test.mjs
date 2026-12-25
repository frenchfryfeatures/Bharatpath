// Staff adding a lesson with a video file (2026-12-23). The lesson is created
// first and its video sent after. When the connection dropped, staff read
// "Failed to fetch", and saving again added the same lesson a second time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick, words } from "./support/component.mjs";

const lengths = component("features/admin/courses/lesson-length.ts", {}).exports;

test("a video that fails part-way says why, and saving again keeps the one lesson", async () => {
  const calls = [];
  let connected = false;
  const mutation = (name, answer) => () => [
    (request) => ({ unwrap: async () => { calls.push([name, request]); return answer; } }),
    { isLoading: false },
  ];
  const page = component("features/admin/courses/course-editors.tsx", {
    "./lesson-length": lengths,
    "../shared/form": { FormField: "FormField", inputClass: () => "", a11y: () => ({}) },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "@/store/admin": { showAdminFeedback: (text) => text },
    "@/store/api/admin-api": {
      useCreateAdminCourseLessonMutation: mutation("create", { id: "lesson-1" }),
      useUpdateAdminCourseLessonMutation: mutation("update", {}),
      useIssueAdminLessonUploadMutation: mutation("upload", { url: "http://store.invalid", method: "PUT", accepted_types: ["video/mp4"], max_bytes: 1000 }),
      useConfirmAdminLessonUploadMutation: mutation("confirm", {}),
    },
  }, { fetch: async () => { if (!connected) throw new TypeError("Failed to fetch"); return { ok: true }; } });
  let closed = false;
  let tree;
  const draw = () => { tree = page.render(() => page.exports.LessonEditor({ moduleId: "m1", lesson: null, onClose: () => { closed = true; }, onError: assert.fail })); };
  const fill = (id, target) => { nodes(tree).find((node) => node.props.id === id && node.props.onChange).props.onChange({ target }); draw(); };
  const save = async () => { nodes(tree).find((node) => node.type === "form").props.onSubmit({ preventDefault() {} }); await tick(); draw(); };

  draw();
  fill("lesson-title", { value: "Reading a payslip" });
  nodes(tree).find((node) => node.type === "button" && /Upload video/.test(words(node))).props.onClick();
  draw();
  fill("lesson-file", { files: [{ type: "video/mp4", size: 10 }] });
  fill("lesson-minutes", { value: "2" });

  await save();
  const said = words(nodes(tree).find((node) => node.props.role === "alert"));
  assert.match(said, /video.*check your connection and try again/i);
  assert.doesNotMatch(said, /fetch/i);
  assert.equal(closed, false);

  connected = true;
  await save();
  assert.equal(calls.filter(([name]) => name === "create").length, 1, "one lesson, not two");
  assert.deepEqual(calls.filter(([name]) => name === "upload").map(([, id]) => id), ["lesson-1", "lesson-1"]);
  assert.equal(closed, true);
});
