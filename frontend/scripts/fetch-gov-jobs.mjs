#!/usr/bin/env node
/**
 * Builds the government jobs bulletin.
 *
 * Reads content/gov-sources.json, fetches official recruitment pages and feeds, and writes
 * content/gov-jobs.json, which the /government-jobs/ page renders at build
 * time. Refresh the snapshot with `npm run fetch:gov`.
 *
 * A source that cannot be reached keeps its still-eligible notices and is
 * marked as failing.
 *
 * Only a notice's title, link and dates are kept. Descriptions are dropped on
 * purpose: they carry eligibility text, including age limits, and the
 * platform has no age field anywhere (invariant 5). The official notice,
 * one click away, is the place to read eligibility.
 */

import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import robotsParser from "robots-parser";

import { hasNoticeTitle, indianDate, isRecruitment, parseHtml } from "./gov-job-html.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCES = join(ROOT, "content", "gov-sources.json");
const OUT = join(ROOT, "content", "gov-jobs.json");

const MAX_PER_SOURCE = 80;
const MAX_TOTAL = 400;
const RECENT_NOTICE_DAYS = 45;
const TIMEOUT_MS = 9_000;
const MAX_BYTES = 8 * 1024 * 1024;
const CONCURRENCY = 12;
const USER_AGENT = "BharatPathBulletin/1.0";
const robotsCache = new Map();
const dateInIndia = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const CATEGORIES = [
  ["Railways", /\b(rail|railway|rrb|rrc|metro)\b/i],
  ["Defence", /\b(army|navy|air force|defen[cs]e|agniveer|coast guard|bsf|crpf|cisf|itbp|ssb|assam rifles)\b/i],
  ["Police", /\bpolice|constable|home guard\b/i],
  ["Banking", /\b(bank|ibps|sbi|rbi|nabard)\b/i],
  ["Teaching", /\b(teacher|tgt|pgt|prt|lecturer|professor|faculty|school|kvs|nvs)\b/i],
  ["Health", /\b(nurse|nursing|medical|doctor|aiims|health|pharmac|anm|gnm|staff nurse)\b/i],
  ["Engineering & PSU", /\b(engineer|psu|bhel|ongc|ntpc|gail|iocl|bel|hal|drdo|isro|apprentice)\b/i],
  ["Central services", /\b(upsc|ssc|civil services|cgl|chsl|mts)\b/i],
  ["State services", /\b(psc|state service|subordinate|patwari|panchayat|tehsil)\b/i],
];

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
};

const isoDate = (v) => {
  if (!v) return null;
  const calendarDate = typeof v === "string" && !/T\d{2}:|GMT|UTC/i.test(v) ? indianDate(v) : null;
  const d = new Date(calendarDate ? `${calendarDate}T00:00:00+05:30` : v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const pick = (obj, path) => (path ? path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj) : undefined);

function safeLink(href, base) {
  if (typeof href !== "string" || !href.trim() || href.startsWith("#")) return null;
  try {
    const u = new URL(href, base);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

function parseFeed(text) {
  if (!/<(?:rss|feed)\b/i.test(text)) throw new Error("Response is not an RSS or Atom feed");
  const items = [];
  const blocks = text.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? text.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  for (const b of blocks) {
    const atomLink = b.match(/<link[^>]*href="([^"]+)"/i)?.[1];
    items.push({
      title: tag(b, "title"),
      link: tag(b, "link") || atomLink || tag(b, "guid"),
      published: tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"),
      lastDate: null,
    });
  }
  return items;
}

function parseJson(text, source) {
  const map = source.json ?? {};
  const data = JSON.parse(text);
  const list = map.items ? pick(data, map.items) : data;
  if (!Array.isArray(list)) throw new Error(`"${map.items ?? "(root)"}" is not a list`);
  return list.map((row) => ({
    title: String(pick(row, map.title ?? "title") ?? ""),
    link: String(pick(row, map.link ?? "link") ?? ""),
    published: pick(row, map.published ?? "published"),
    lastDate: pick(row, map.lastDate ?? "lastDate") ?? null,
  })).flatMap((row) => {
    if (map.recruitmentOnly && (!isRecruitment(row.title) || /\b(?:final|tentative|updated|revised) vacanc(?:y|ies)\b/i.test(row.title))) return [];
    if (map.attachmentBase && row.link) {
      if (/[\\/]/.test(row.link) || !/\.pdf$/i.test(row.link)) return [];
      return [{ ...row, link: new URL(encodeURIComponent(row.link), map.attachmentBase).href }];
    }
    return [row];
  });
}

function request(url, accept) {
  return fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "manual",
    headers: { "user-agent": USER_AGENT, accept },
  });
}

async function boundedText(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error("Response exceeded 8 MB");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
}

async function robotsFor(origin) {
  let url = new URL("/robots.txt", origin).href;
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await request(url, "text/plain, */*");
    if (response.ok) return robotsParser(url, await boundedText(response));
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) return robotsParser(url, "");
    const next = new URL(response.headers.get("location") || url, url);
    if (response.status >= 300 && response.status < 400 && next.origin === origin && next.href !== url) {
      url = next.href;
      continue;
    }
    throw new Error(`robots.txt HTTP ${response.status}`);
  }
  throw new Error("Too many robots.txt redirects");
}

async function getPage(initialUrl) {
  let url = new URL(initialUrl);
  for (let redirects = 0; redirects < 6; redirects++) {
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Expected a public HTTPS source");
    if (!robotsCache.has(url.origin)) robotsCache.set(url.origin, robotsFor(url.origin));
    const rules = await robotsCache.get(url.origin);
    // robots-parser scopes rules to the URL it was given, even when robots.txt redirects.
    if (rules.isAllowed(url.href, USER_AGENT) === false) throw new Error("Recruitment page disallowed by robots.txt");
    const response = await request(url, "text/html, application/json, application/rss+xml, application/atom+xml, text/xml");
    if (response.ok) return { body: await boundedText(response), url: url.href };
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) throw new Error(`HTTP ${response.status}`);
    url = new URL(location, url);
  }
  throw new Error("Too many recruitment page redirects");
}

function eligible(notice, now) {
  if (!hasNoticeTitle(notice.title)) return false;
  const today = dateInIndia.format(now);
  const published = notice.publishedAt && dateInIndia.format(new Date(notice.publishedAt));
  const deadline = notice.lastDate && dateInIndia.format(new Date(notice.lastDate));
  if (published && published > today) return false;
  if (deadline) return deadline >= today && (!published || deadline >= published);
  return Boolean(published && published >= dateInIndia.format(now - RECENT_NOTICE_DAYS * 86_400_000));
}

function noticeKey(notice) {
  if (notice.sourcePage) return `${notice.link}\n${notice.title}`;
  return notice.link;
}

async function fetchSource(source, now) {
  const page = await getPage(source.feed ?? source.homepage);
  const raw = source.format === "html" ? parseHtml(page.body, source)
    : source.format === "json" ? parseJson(page.body, source)
    : parseFeed(page.body);
  if (source.format === "html" && !raw.length) throw new Error("No vacancy rows recognised");
  for (let number = 2; source.format === "json" && number <= (source.json?.pages ?? 1); number++) {
    const url = new URL(page.url);
    url.searchParams.set("page", String(number));
    const response = await getPage(url);
    raw.push(...parseJson(response.body, source));
  }

  return raw.flatMap((row) => {
    const link = row.sourcePage ? page.url : safeLink(row.link, page.url);
    const title = (source.format === "html" ? row.title : decode(String(row.title ?? ""))).slice(0, 240);
    if (!link || !title) return [];
    const count = String(row.vacancies ?? "").replace(/,/g, "").trim();
    const notice = {
      title,
      link,
      sourceId: source.id,
      sourceName: source.name,
      state: source.state || "All India",
      category: source.category || CATEGORIES.find(([, re]) => re.test(title))?.[0] || "Other",
      publishedAt: isoDate(row.published),
      lastDate: isoDate(row.lastDate),
      ...(/^[1-9]\d{0,6}$/.test(count) ? { vacancies: Number(count) } : {}),
      ...(row.sourcePage ? { sourcePage: true } : {}),
    };
    return eligible(notice, now)
      ? [{ id: createHash("sha256").update(noticeKey(notice)).digest("hex").slice(0, 16), ...notice }]
      : [];
  }).slice(0, MAX_PER_SOURCE);
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

async function main() {
  const { sources } = JSON.parse(await readFile(SOURCES, "utf8"));
  if (!Array.isArray(sources)) throw new Error("Invalid government recruitment source list");
  const previous = await readJson(OUT, { notices: [] });
  const now = Date.now();
  const results = new Array(sources.length);
  const byHost = new Map();

  sources.forEach((source, index) => {
    const meta = { id: source.id, name: source.name, homepage: source.homepage ?? source.feed, state: source.state || "All India" };
    if (source.format === "directory") {
      results[index] = { meta: { ...meta, ok: false, count: 0, directory: true }, notices: [] };
      return;
    }
    const host = new URL(source.feed ?? source.homepage).hostname;
    const queue = byHost.get(host) ?? [];
    queue.push({ source, index, meta });
    byHost.set(host, queue);
  });
  const queues = Array.from(byHost.values());
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queues.length) }, async () => {
    for (let queue; (queue = queues.shift());) {
      for (const { source, index, meta } of queue) {
        try {
          const notices = await fetchSource(source, now);
          results[index] = { meta: { ...meta, ok: true, count: notices.length }, notices };
        } catch (error) {
          const kept = (previous.notices ?? []).filter((notice) => notice.sourceId === source.id && eligible(notice, now));
          const message = error.cause?.code || error.message;
          console.warn(`gov-jobs: ${source.id}: ${message}; kept ${kept.length} earlier notices`);
          results[index] = { meta: { ...meta, ok: false, count: kept.length, error: String(message).slice(0, 160) }, notices: kept };
        }
      }
    }
  }));
  const seen = new Set();
  const notices = results
    .flatMap((r) => r.notices)
    .filter((notice) => {
      const key = noticeKey(notice);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Number(Boolean(b.lastDate)) - Number(Boolean(a.lastDate))
      || (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "")
      || (a.lastDate ?? "").localeCompare(b.lastDate ?? ""))
    .slice(0, MAX_TOTAL);
  const counts = new Map();
  for (const notice of notices) counts.set(notice.sourceId, (counts.get(notice.sourceId) ?? 0) + 1);
  const metadata = results.map(({ meta }) => ({ ...meta, count: counts.get(meta.id) ?? 0 }));
  const temp = `${OUT}.${process.pid}.tmp`;
  try {
    await writeFile(temp, JSON.stringify({ fetchedAt: new Date().toISOString(), sources: metadata, notices }, null, 2) + "\n");
    await rename(temp, OUT);
  } finally {
    await rm(temp, { force: true });
  }
  console.log(`gov-jobs: ${notices.length} notices from ${counts.size} sources; ${metadata.filter((source) => source.ok).length}/${metadata.filter((source) => !source.directory).length} feeds read`);
}

main().catch((err) => {
  console.warn(`gov-jobs: ${err.message}`);
  process.exitCode = 1;
});
