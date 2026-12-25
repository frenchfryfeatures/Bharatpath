import assert from "node:assert/strict";
import test from "node:test";
import { all, button, drawer, named, textOf } from "./draw.mjs";

const row = {
  id: "i1", job_title: "Accounts trainee", employer_name: "Meera Textiles", state: "SUBMITTED",
  offered_kind: "VIDEO", kind: "VIDEO", invited_at: "2026-12-20T08:00:00Z", expires_at: "2026-12-27T08:00:00Z",
  started_at: "2026-12-21T08:00:00Z", submitted_at: "2026-12-21T08:20:00Z", answered: 6,
  recordings_delete_after: "2027-06-22T00:00:00Z", recordings_deleted_at: null,
};
function staffList(props) {
  const calls = { recordings: [] };
  const page = drawer("../features/admin/users/components/employer-interviews.tsx", {
    real: ["@/features/employer/ai-interviews/rules"],
    modules: {
      "@/store/api/admin-api": {
        useGetAdminAiInterviewRecordingsQuery: (asked, options) => { calls.recordings.push([asked, options]); return { data: undefined, isError: false, refetch() {} }; },
      },
    },
  });
  page.draw("EmployerInterviews", { candidateId: "u1", interviews: [row], canWatch: true, ...props });
  return { page, calls };
}

test("staff see which employers interviewed the candidate, and nothing is opened by looking", () => {
  const { page, calls } = staffList({});
  assert.match(textOf(page.tree), /Accounts trainee/);
  assert.match(textOf(page.tree), /Meera Textiles/);
  assert.match(textOf(page.tree), /6 of 6 questions answered/);
  assert.equal(calls.recordings.length, 0, "each opening is written down, so only a press opens one");
});

test("staff who may watch open one interview's answers", () => {
  const { page, calls } = staffList({});
  button(page.tree, "Watch the answers").props.onClick();
  page.again();
  assert.deepEqual({ ...calls.recordings[0][0] }, { id: "u1", interviewId: "i1" });
  assert.equal(calls.recordings[0][1].refetchOnFocus, false);
  assert.equal(named(page.tree, "RecordingsWindow").length, 1);
});

test("the button is only for staff who may watch, and only while there is something to play", () => {
  assert.equal(button(staffList({ canWatch: false }).page.tree, "Watch"), undefined);
  assert.equal(button(staffList({ interviews: [{ ...row, state: "INVITED", submitted_at: null, answered: 0 }] }).page.tree, "Watch"), undefined);
  const gone = staffList({ interviews: [{ ...row, recordings_deleted_at: "2027-06-22T00:00:00Z" }] }).page;
  assert.equal(button(gone.tree, "Watch"), undefined);
  assert.match(textOf(gone.tree), /Recordings deleted/);
});

test("an application named in the address opens once the list is in", () => {
  const opened = [];
  let param = "a1";
  const page = drawer("../features/employer/applications/hooks/use-open-from-address.ts", {
    modules: { "next/navigation": { useSearchParams: () => ({ get: (key) => (key === "application" ? param : null) }) } },
  });
  const draw = (ready) => page.draw("useOpenFromAddress", { ready, open: (id) => opened.push(id) });
  draw(false);
  assert.deepEqual(opened, [], "the first page of the list would replace it");
  draw(true); draw(true);
  assert.deepEqual(opened, ["a1"], "once, so closing it stays closed");
  param = null; draw(true);
  param = "a1"; draw(true);
  assert.deepEqual(opened, ["a1", "a1"], "the same message opens it again");
});

// --- a recording that will not play ------------------------------------------------------
function player() {
  let asked = 0;
  const page = drawer("../features/employer/ai-interviews/answer-player.tsx");
  const draw = (url = "https://x/1") => page.draw("AnswerPlayer", { recording: { url, mime: "video/webm", duration_ms: 1000 }, label: "Answer to question 1", onStale: () => { asked++; } });
  draw();
  return { page, draw, asked: () => asked, media: () => all(page.tree, (node) => node.type === "video")[0] };
}

test("a link that has run out is replaced once, and a broken recording says so", () => {
  const p = player();
  p.media().props.onError();
  assert.equal(p.asked(), 1);
  p.draw("https://x/2");
  p.media().props.onError();
  assert.equal(p.asked(), 1, "each new set of links is written down as an opening");
  p.draw("https://x/2");
  assert.match(textOf(p.page.tree), /could not be played/);
});

test("a recording that played may ask again when its link runs out", () => {
  const p = player();
  p.media().props.onError();
  p.draw("https://x/2");
  p.media().props.onLoadedMetadata();
  p.media().props.onError();
  assert.equal(p.asked(), 2);
});
