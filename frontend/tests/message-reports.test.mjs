import test from "node:test";
import assert from "node:assert/strict";
import { component, nodes, words } from "./support/component.mjs";

const reports = component("features/student/support/message-report.ts", {}).exports;

test("a report is sent on confirmation, keeps the reason on failure and opens a candidate dispute", async () => {
  let endpoints;
  component("store/student/support.api.ts", {
    "@/store/api/base-api": {
      baseApi: {
        injectEndpoints({ endpoints: build }) {
          endpoints = build({ mutation: (config) => config, query: (config) => config });
          return {};
        },
      },
    },
  });
  const requests = [];
  const view = component("features/student/support/report-message.tsx", {
    "./message-report": reports,
    "@/lib/api/error-message": { getApiErrorMessage: () => "Try again" },
    "@/store/student/support.api": {
      useReportMessageMutation: () => [
        (description) => ({
          unwrap: async () => {
            requests.push(endpoints.reportMessage.query(description));
            if (requests.length === 1) throw new Error("offline");
          },
        }),
        {},
      ],
    },
  });
  const source = {
    type: "employer",
    applicationId: "a1",
    messageId: "m1",
    employer: "Acme",
    body: "Pay a fee.",
  };
  const draw = () => view.render(() => view.exports.ReportMessage({ source }));
  const find = (type, label = "") =>
    nodes(draw()).find((node) => node.type === type && words(node).includes(label));
  const click = (label) => find("button", label).props.onClick();
  click("Report message");
  assert.ok(find("button", "Send report").props.disabled);
  click("Cancel");
  assert.equal(requests.length, 0);
  click("Report message");
  find("select").props.onChange({ target: { value: "Other" } });
  assert.ok(find("button", "Send report").props.disabled);
  find("textarea").props.onChange({ target: { value: "Suspicious fee" } });
  await click("Send report");
  assert.match(words(draw()), /Try again/);
  await click("Send report");
  assert.match(words(draw()), /Report sent/);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].url, "/disputes");
  assert.equal(requests[1].method, "POST");
  assert.equal(requests[1].body.kind, "OTHER");
  assert.match(
    requests[1].body.description,
    /^Employer message report\nApplication ID: a1\nMessage ID: m1/,
  );
  assert.match(requests[1].body.description, /Suspicious fee[\s\S]+Pay a fee/);
});

test("long AI replies fit the dispute limit and exclude other chat turns", () => {
  const text = reports.messageReport(
    { type: "ai", body: "Try this " + "a".repeat(2400), history: ["unrelated private question"] },
    "Other",
    "Misleading",
  );
  assert.match(
    text,
    /^AI reply report\nReason: Other\nCandidate note: Misleading\nReported text:\nTry this/,
  );
  assert.ok(text.length <= 2000);
  assert.doesNotMatch(text, /private question/);
});
