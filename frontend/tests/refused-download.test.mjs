// A resume that could not be downloaded says why. The refusal was read as a
// file, so its reason was lost and the page could only say that something went
// wrong (2026-12-24).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchBaseQuery } from "@reduxjs/toolkit/query";
import { component } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const injected = { baseApi: { injectEndpoints: ({ endpoints }) => ({ endpoints: endpoints({ query: (made) => made, mutation: (made) => made }) }) } };
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/problem+json" } });
const RENDERER_DOWN = { status: 503, code: "resume_renderer_unavailable", title: "Resume renderer unavailable" };

/** Runs one download against a server that answers each address as told. */
async function download(file, store, name, respond) {
  const { endpoints } = component(file, { "@/store/api/base-api": injected }).exports[store];
  const real = fetchBaseQuery({ baseUrl: "http://api.test", fetchFn: async (request) => respond(new URL(request.url).pathname) });
  return endpoints[name].queryFn("v1", {}, {}, (what) => real(what, { signal: new AbortController().signal, getState() {} }, {}));
}

for (const [what, file, store, name] of [
  ["a resume being built", "store/student/resume-builder.api.ts", "studentResumeBuilderApi", "downloadBuilder"],
  ["a saved resume", "store/student/resume.api.ts", "studentResumeApi", "renderResumeDocument"],
]) {
  test(`${what} that could not be drawn says so, and that nothing is lost`, async () => {
    const { error } = await download(file, store, name, (path) =>
      path.endsWith("/document") ? answer(404, { status: 404, code: "resume_upload_not_found" }) : answer(503, RENDERER_DOWN));
    assert.match(messages.getApiErrorMessage(error), /could not prepare your resume.*details are saved/i);
  });
}
