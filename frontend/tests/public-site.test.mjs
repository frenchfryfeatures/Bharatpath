// What the public website tells people, held to what the product does today
// (2026-12-22). Each rule reads the product's own setting where there is one,
// so a claim may come back when the setting changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const backend = (file) => read(`../backend/app/${file}`);

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? walk(file) : /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}
/** Pages anybody can read before signing in, and the sign-up they lead to. The design try-outs
 *  stay on the site (decided 2026-12-23), so what they say counts too. */
const PUBLIC = [
  ...walk("app/(marketing)"), ...walk("components/marketing"), ...walk("app/(portal)/signup"),
  ...walk("app/(c2)"), ...walk("app/(t2)"), ...walk("app/test01"), ...walk("app/test02"),
  ...walk("app/colorsheet02"), ...walk("components/test02"),
  "content/audiences.ts", "content/faq.ts", "features/student/onboarding/components/welcome-words.ts",
  "features/student/onboarding/components/plans-step.tsx",
];
const saying = (pattern) => PUBLIC.filter((file) => pattern.test(read(file)));

function load(file, modules = {}, globals = {}) {
  const compiled = ts.transpileModule(read(file), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const context = {
    exports: {}, URL, URLSearchParams, Response, Request, AbortSignal, console, process: { env: {} },
    require: (name) => {
      if (name in modules) return modules[name];
      throw new Error(`unexpected import ${name}`);
    },
    ...globals,
  };
  vm.runInNewContext(compiled, context);
  return context.exports;
}

test("the site claims no language a visitor cannot choose", () => {
  const offered = /LANGUAGE_CHOICE_ENABLED: boolean = true/.test(read("../mobile-app/services/storage/locale.ts"));
  if (offered) return;
  assert.deepEqual(saying(/\b(9|nine) Indian (languages|locales)\b|in your (own )?language\b|"Your language|Bengali, Kannada/i), []);
});

test("the number of resume templates is the number there are", () => {
  const built = (backend("modules/resume_builder/domain.py").match(/^ {4}Template\($/gm) ?? []).length;
  assert.equal(built, 13);
  assert.deepEqual(saying(/\b(four|five|six|ten|twelve) (professional |clean )?templates\b/i), []);
});

test("the templates and the PDF are not promised for free: they come with the membership", () => {
  assert.deepEqual(saying(/free (PDF|templates?)\b|templates[^."]*\b(completely )?free\b/i), []);
  const students = read("app/(marketing)/students/page.tsx");
  const list = (name) => students.match(new RegExp(`const ${name} = \\[([^]*?)\\];`))[1];
  assert.doesNotMatch(list("FREE_ITEMS"), /template|PDF download|download/i);
  assert.match(list("UNLOCKED_ITEMS"), /13 professional resume templates and download the PDF/);
  assert.match(read("content/faq.ts"), /The thirteen templates, the PDF, your Bharatpath Score, applying and the job-search assistant need a membership/);
});

test("how often a CV can be scored is what the plan gives", () => {
  assert.match(backend("modules/resume/service.py"), /max\(0, 10 - await repository\.credits_used/);
  assert.deepEqual(saying(/every 15 days|15-day/i), []);
  assert.match(read("content/faq.ts"), /10 score updates a month/);
});

test("a course or an interview is not said to change the readiness profile", () => {
  assert.deepEqual(saying(/strengthen(s)? your readiness|education and preparation|experience and preparation|updates your readiness profile|mock interviews done/i), []);
});

test("nobody is told their data never leaves India while AI in the US reads it", () => {
  assert.match(backend("settings.py"), /openai_base_url: str = "https:\/\/api\.openai\.com\/v1"/);
  assert.deepEqual(saying(/data stays in India|data residency/i), []);
  assert.match(read("app/(marketing)/privacy/page.tsx"), /OpenAI/);
});

test("the phone's example alerts are ones the app really sends", () => {
  // It showed "opened your profile" and "3 new roles match your skills". The
  // app tells nobody that a profile was opened.
  const sent = Object.entries(JSON.parse(backend("core/i18n/locales/en.json")))
    .filter(([key]) => key.startsWith("in_app."))
    .map(([, text]) => new RegExp(`^${text.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, ".+")}$`));
  const examples = Array.from(read("components/marketing/app-download.tsx").matchAll(/\btext: "([^"]+)"/g), ([, text]) => text);
  assert.equal(examples.length, 3);
  assert.deepEqual(examples.filter((text) => !sent.some((template) => template.test(text))), []);
});

test("membership is not said to come with prices it does not change", () => {
  assert.deepEqual(saying(/member pricing/i), []);
});

test("candidates, CVs and hires are not called verified: nobody verifies them", () => {
  assert.deepEqual(saying(/verified (CV|candidate|profile|hire|readiness)/i), []);
});

test("scoring is not advertised as free", () => {
  assert.deepEqual(saying(/free for every candidate/i), []);
});

test("the privacy page says gender is asked for, because it is", () => {
  assert.match(backend("modules/candidate/career.py"), /\("gender", "Gender", "select", True\)/);
  const page = read("app/(marketing)/privacy/page.tsx");
  assert.doesNotMatch(page, /never ask for[^.]*gender/i);
  assert.match(page, /We ask for your gender/);
});

test("everyone who signs up is shown the terms and the privacy page", () => {
  const notice = read("components/auth/sign-up-terms.tsx");
  assert.match(notice, /href="\/terms"/);
  assert.match(notice, /href="\/privacy"/);
  // Colleges sign up through the employer form's account step.
  for (const form of ["features/student/onboarding/components/account-steps.tsx", "features/employer/onboarding/components/account-step.tsx"])
    assert.match(read(form), /<SignUpTerms/, form);
});

test("a resume is not read before the box is ticked: reading it sends it to an AI company", () => {
  // It is asked for only once there is an account, and there is none without the box.
  const form = read("features/student/onboarding/components/account-steps.tsx");
  assert.doesNotMatch(form, /type="file"|resume/i);
  assert.match(read("features/student/onboarding/sign-up-rules.ts"), /if \(!form\.agreed\) return \{ field: "terms"/);
});

test("search engines are given no invented jobs", () => {
  const EXAMPLE_JOBS = [{ id: "store-supervisor-kolkata" }];
  const pages = Array.from(load("app/sitemap.ts", {
    "@/content/jobs": { EXAMPLE_JOBS }, "@/lib/site": { AUDIENCES: ["student"], SITE_URL: "https://site.test" }, "@/lib/legal/company": { LEGAL_PUBLISHED: false },
  }).default(), (entry) => entry.url);
  assert.ok(pages.includes("https://site.test/jobs"));
  assert.deepEqual(pages.filter((url) => /\/jobs\/./.test(url)), []);
  assert.match(read("app/(marketing)/jobs/[id]/page.tsx"), /robots: \{ index: false/);
});

test("the site never calls itself localhost once it is deployed", () => {
  const address = (env) => load("lib/site.ts", {}, { process: { env } }).SITE_URL;
  assert.equal(address({ NEXT_PUBLIC_SITE_URL: "https://bharatpath.test/" }), "https://bharatpath.test");
  assert.equal(address({ VERCEL_PROJECT_PRODUCTION_URL: "bharatpath.vercel.test" }), "https://bharatpath.vercel.test");
  assert.equal(address({}), "http://localhost:3000");
});

test("no page can be framed by another site, and nothing sniffs types", async () => {
  const config = load("next.config.ts").default;
  const rules = await config.headers();
  const all = Object.fromEntries(rules.find((rule) => rule.source === "/:path*").headers.map((h) => [h.key.toLowerCase(), h.value]));
  assert.equal(all["x-frame-options"], "DENY");
  assert.equal(all["x-content-type-options"], "nosniff");
  assert.equal(all["referrer-policy"], "strict-origin-when-cross-origin");
  // The site itself needs the microphone (interviews) and location (commute).
  assert.match(all["permissions-policy"], /microphone=\(self\)/);
  assert.match(all["permissions-policy"], /geolocation=\(self\)/);
  // The CV viewer shows a blob PDF, which Chrome counts as an object. Nothing
  // here limits scripts: Next writes its own into every page (2026-12-24).
  const policy = Object.fromEntries(all["content-security-policy"].split("; ").map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1)]));
  assert.deepEqual(policy, { "frame-ancestors": ["'none'"], "base-uri": ["'self'"], "object-src": ["'self'", "blob:"] });
});

const routes = {
  "app/api/public/jobs/route.ts": (route) => route.GET(new Request("https://site.test/api/public/jobs")),
  "app/api/public/external-jobs/[[...parts]]/route.ts": (route) =>
    route.GET(new Request("https://site.test/api/public/external-jobs"), { params: Promise.resolve({}) }),
  "app/api/public/external-jobs/[id]/apply-click/route.ts": (route) =>
    route.POST(new Request("https://site.test/x"), { params: Promise.resolve({ id: "0".repeat(8) + "-0000-0000-0000-" + "0".repeat(12) }) }),
};
for (const [file, call] of Object.entries(routes)) {
  test(`${file} asks the site's own API, never the test server`, async () => {
    const asked = [];
    const fetch = async (url) => { asked.push(String(url)); return Response.json({ items: [], next_cursor: null }); };
    const at = async (env) => {
      const authentication = load("lib/auth/backend-auth.ts", {}, { process: { env } });
      const shared = load("lib/api/public-jobs-api.ts", { "@/lib/auth/backend-auth": authentication }, { process: { env } });
      await call(load(file, { "@/lib/api/public-jobs-api": shared }, { process: { env }, fetch }));
      return asked.pop();
    };
    assert.match(await at({ NEXT_PUBLIC_API_URL: "https://api.site.test/api/v1" }), /^https:\/\/api\.site\.test\/api\/v1\/public\//);
    assert.doesNotMatch(await at({}), /uat/);
    assert.match(await at({ PUBLIC_JOBS_API_URL: "https://jobs.test/api/v1/" }), /^https:\/\/jobs\.test\/api\/v1\/public\//);
  });
}

// --- the job board -----------------------------------------------------------
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const company = (n) => ({ id: uuid(n), company: "Acme", title: `Role ${n}`, locations: ["Pune"], skills: [], work_mode: null,
  employment_type: null, experience_min_years: null, compensation: null, posted_at: new Date().toISOString(), posted_label: null });

async function board(fetch, onRender = () => {}) {
  const { z } = await import("zod");
  const state = [];
  let cursor = 0;
  let effect;
  const react = {
    useState(initial) { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], (next) => { state[i] = typeof next === "function" ? next(state[i]) : next; onRender(render()); }]; },
    useEffect(fn) { effect ??= fn; },
  };
  const passthrough = { externalJobSummarySchema: z.any(), externalSalaryLabel: () => "Not disclosed" };
  const { usePublicJobs: readBoard } = load("components/marketing/use-public-jobs.ts", {
    react, zod: { z }, "@/features/jobs/external-job-summary": passthrough, "@/content/jobs": { formatPay: () => "" },
  }, { fetch, AbortController, encodeURIComponent });
  function render() { cursor = 0; return readBoard({ includeExternal: true }); }
  render();
  effect();
  await new Promise((resolve) => setTimeout(resolve, 60));
  return render();
}

test("a real job from a company's site is never labelled an example", async () => {
  const result = await board(async (url) => Response.json(String(url).includes("external") ? { items: [company(1)], next_cursor: null } : { items: [], next_cursor: null }));
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].isLive, true);
});

test("the board shows its first jobs without waiting for the last page", async () => {
  let release;
  const second = new Promise((resolve) => { release = resolve; });
  const seen = [];
  const running = board(async (url) => {
    if (!String(url).includes("external")) return Response.json({ items: [], next_cursor: null });
    if (String(url).includes("cursor=")) { await second; return Response.json({ items: [company(2)], next_cursor: null }); }
    return Response.json({ items: [company(1)], next_cursor: "next" });
  }, (view) => seen.push({ jobs: view.jobs.length, loading: view.loading }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seen.at(-1), { jobs: 1, loading: false });
  release();
  assert.equal((await running).jobs.length, 2);
});

test("company listings are fetched in the largest pages the API allows", async () => {
  assert.match(backend("modules/external_jobs/router.py"), /limit: Annotated\[int, Query\(ge=1, le=50\)\] = 20/);
  const asked = [];
  const fetch = async (url) => { asked.push(new URL(url)); return Response.json({ items: [], next_cursor: null }); };
  const shared = { publicJobsApi: () => "https://api.site.test/api/v1" };
  await routes["app/api/public/external-jobs/[[...parts]]/route.ts"](load("app/api/public/external-jobs/[[...parts]]/route.ts", { "@/lib/api/public-jobs-api": shared }, { fetch }));
  assert.equal(asked[0].searchParams.get("limit"), "50");
});

const LISTING = "1f842edc-4428-4551-9f27-9093d8590d61";
/** What a browser tab and a shared link say about a company's job, for one answer from the API. */
async function listingSays(answer, id = LISTING, asked = []) {
  const page = load("app/(marketing)/jobs/external/[id]/page.tsx", {
    "react/jsx-runtime": { jsx() {}, jsxs() {} }, "@/features/jobs/external-jobs": {},
    "@/lib/api/public-jobs-api": { publicJobsApi: () => "https://api.site.test/api/v1" },
  }, { fetch: async (url) => { asked.push(String(url)); return answer(); } });
  assert.equal(typeof page.generateMetadata, "function", "the page gives no title of its own");
  return page.generateMetadata({ params: Promise.resolve({ id }) });
}

test("a shared company job says which job it is, and where to apply", async () => {
  const asked = [];
  const job = { title: "Data Engineer", company: "Acme", locations: ["Pune, Maharashtra", "India"] };
  const says = await listingSays(() => Response.json(job), LISTING, asked);
  assert.equal(says.title, "Data Engineer at Acme");
  assert.equal(says.description, "Pune, Maharashtra · India. Apply on the company's own site.");
  assert.deepEqual(asked, [`https://api.site.test/api/v1/public/external-jobs/${LISTING}`]);
  const nowhere = await listingSays(() => Response.json({ ...job, locations: [] }));
  assert.equal(nowhere.description, "Apply on the company's own site.");
});

test("a company job that cannot be read still opens with a plain title", async () => {
  for (const answer of [() => new Response("", { status: 404 }), () => new Response("busy", { status: 502 }),
    () => new Response("<html>", { status: 200 }), () => Response.json({}), () => { throw new Error("offline"); }]) {
    assert.equal((await listingSays(answer)).title, "Company job listing");
  }
  const asked = [];
  assert.equal((await listingSays(() => Response.json({}), "../../admin", asked)).title, "Company job listing");
  assert.deepEqual(asked, [], "something that is not an id was sent to the API");
});

test("a click on Apply goes from the visitor straight to the API, which counts one for each", async () => {
  // Through the site's own server every visitor has the same address, and would count as one.
  const { z } = await import("zod");
  const sent = [];
  const element = (type, props) => ({ type, props });
  const drawn = new Proxy({}, { get: () => () => null });
  const job = { id: LISTING, locations: ["Pune"], experience_min_years: null, experience_max_years: null, source_url: "https://acme.test/1" };
  const page = load("features/jobs/external-jobs.tsx", {
    "react/jsx-runtime": { jsx: element, jsxs: element }, "react": { useState: () => [false, () => {}] }, "zod": { z },
    "@tanstack/react-query": { useQuery: () => ({ data: job }) }, "lucide-react": drawn,
    "../student/jobs/student-external-detail": drawn, "../student/loading": drawn, "@/components/ui/confirm-modal": drawn,
    "@/features/student/formatters": drawn, "@/features/student/jobs/job-hero-art": drawn, "./job-details": drawn,
    "./job-description-links": drawn, "@/components/common/back-link": drawn,
    "./external-job-summary": { externalJobSummarySchema: z.object({}), externalSalaryLabel: () => null },
    "@/lib/auth/backend-auth": { backendBaseUrl: () => "https://api.site.test/api/v1" },
  }, { fetch: async (url, options) => { sent.push([url, options.method]); return new Response(null, { status: 204 }); } });
  const listing = page.ExternalJobDetail({ id: LISTING, back: "/", surface: "student_web" }).props.children;
  listing.type(listing.props).props.children[0].props.onApply();
  assert.deepEqual(sent, [[`https://api.site.test/api/v1/public/external-jobs/${LISTING}/apply-click?surface=student_web`, "POST"]]);
});

test("a page without a title of its own does not name the site twice", () => {
  // Next wraps a nested layout's `default` in the root's "%s · BharatPath"; it leaves `absolute` alone.
  assert.match(read("app/layout.tsx"), /template: "%s · BharatPath"/);
  assert.doesNotMatch(read("app/(marketing)/layout.tsx"), /default: "BharatPath/);
});

test("the stages employers read about are the ones on their board", () => {
  const { APPLICATION_STAGES } = load("features/employer/applications/drawer-data.ts");
  const later = Array.from(APPLICATION_STAGES, (stage) => stage.label).slice(2);
  assert.match(read("app/(marketing)/employers/page.tsx"), new RegExp(`from Viewed to ${later.slice(0, -1).join(", ")} and ${later.at(-1)}\\.`));
});
