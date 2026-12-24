/**
 * The resume renderer: one internal HTTP service, called only by the API.
 *
 *   POST /render   {template, view, style, picture}  -> application/pdf
 *   GET  /health                                     -> {"ok": true, upstream}
 *   GET  /fonts/*  the font mirror the renderer reads itself
 *
 * - **Listens on the private network only** (127.0.0.1, or the compose
 *   network). It has no authentication because nothing outside can reach it.
 * - **No network egress.** Every font comes from `FONT_MIRROR_DIR`, served
 *   by this process to itself; any other fetch is refused. That keeps a
 *   candidate's text from ever leaving the host (N2) and keeps a PDF from
 *   depending on a CDN.
 * - **Stateless.** No database, no storage: the API owns the draft, decides
 *   what may be printed, and stores what comes back.
 * - Nothing it receives is logged: the body is a person's CV.
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join, normalize, resolve, sep } from "node:path";
import { getWebFontSource } from "@reactive-resume/fonts";
import { fontMirrorPath } from "@reactive-resume/fonts/sources";
import { createResumePdfFile } from "@reactive-resume/pdf/server";
import catalogue from "../catalogue.json" with { type: "json" };
import { type RenderInput, toResumeData } from "./adapter";

const PORT = Number(process.env.PORT ?? 8300);
const HOST = process.env.HOST ?? "127.0.0.1";
const FONT_DIR = resolve(process.env.FONT_MIRROR_DIR ?? join(process.cwd(), "fonts"));
const MAX_BODY = 4 * 1024 * 1024;
/** Renders at once. A render is CPU-bound and the host is small: queue, don't starve. */
const MAX_CONCURRENT = Number(process.env.RENDER_CONCURRENCY ?? 2);
const OFFLINE = process.env.RENDERER_OFFLINE !== "0";

const UPSTREAM = (() => {
	for (const path of [join(process.cwd(), "vendor", "UPSTREAM.json"), join(process.cwd(), "UPSTREAM.json")]) {
		if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as { commit: string };
	}
	return { commit: "unknown" };
})();

const SELF = `http://127.0.0.1:${PORT}`;
process.env.FONT_MIRROR_URL = `${SELF}/fonts`;

if (OFFLINE) {
	const realFetch = globalThis.fetch;
	globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
		const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
		// data: is the photo the API sent, decoded in memory; nothing leaves the host.
		if (url.protocol !== "data:" && url.origin !== SELF) return Promise.reject(new Error(`renderer is offline: refused ${url.host}`));
		return realFetch(input, init);
	}) as typeof fetch;
}

let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(work: () => Promise<T>): Promise<T> {
	if (running >= MAX_CONCURRENT) await new Promise<void>((go) => waiting.push(go));
	running += 1;
	try {
		return await work();
	} finally {
		running -= 1;
		waiting.shift()?.();
	}
}

function readBody(req: IncomingMessage): Promise<string> {
	return new Promise((ok, fail) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on("data", (chunk: Buffer) => {
			size += chunk.length;
			if (size > MAX_BODY) {
				fail(new HttpError(413, "body_too_large"));
				req.destroy();
			} else chunks.push(chunk);
		});
		req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
		req.on("error", fail);
	});
}

class HttpError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
	) {
		super(code);
	}
}

function json(res: ServerResponse, status: number, body: unknown) {
	res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
	res.end(JSON.stringify(body));
}

const PICTURE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;

function checked(raw: unknown): RenderInput {
	const input = raw as Partial<RenderInput> | null;
	if (!input || typeof input !== "object") throw new HttpError(400, "invalid_body");
	if (typeof input.template !== "string" || !input.view || typeof input.view !== "object")
		throw new HttpError(400, "invalid_body");
	if (!input.style || typeof input.style.font !== "string" || typeof input.style.accent !== "string")
		throw new HttpError(400, "invalid_style");
	if (input.picture != null && (typeof input.picture !== "string" || !PICTURE.test(input.picture)))
		throw new HttpError(400, "invalid_picture");
	return { template: input.template, view: input.view, style: input.style, picture: input.picture ?? null };
}

async function render(req: IncomingMessage, res: ServerResponse) {
	let parsed: unknown;
	try {
		parsed = JSON.parse(await readBody(req));
	} catch (error) {
		if (error instanceof HttpError) throw error;
		throw new HttpError(400, "invalid_json");
	}
	const input = checked(parsed);
	const data = toResumeData(input);
	const file = await slot(async () => {
		// The API stops waiting after 20 seconds, and nobody would read this one.
		if (res.destroyed) throw new HttpError(499, "caller_left");
		return createResumePdfFile({ data, filename: "resume.pdf", template: data.metadata.template });
	});
	const bytes = Buffer.from(await file.arrayBuffer());
	res.writeHead(200, {
		"content-type": "application/pdf",
		"content-length": bytes.length,
		"cache-control": "no-store",
	});
	res.end(bytes);
}

/** The folder Google keeps each font we offer in: "Open Sans" is `opensans`. */
const OFFERED = new Set(catalogue.fonts.map((family) => family.toLowerCase().replaceAll(" ", "")));
const NOTO_SANS = resolve(FONT_DIR, fontMirrorPath(getWebFontSource("Noto Sans") ?? ""));

function serveFont(path: string, res: ServerResponse) {
	const relative = normalize(decodeURIComponent(path.slice("/fonts/".length)));
	let file = resolve(FONT_DIR, relative);
	if (!file.startsWith(FONT_DIR + sep)) return json(res, 404, { code: "font_not_mirrored" });
	if (!existsSync(file) || !statSync(file).isFile()) {
		// A font we offer has to be here. Any other is a fallback asked for because one character might need it
		// (even ®), and going without a fallback fails the whole resume, so Noto Sans answers for it.
		if (OFFERED.has(relative.split(sep).at(-3) ?? "")) return json(res, 404, { code: "font_not_mirrored" });
		file = NOTO_SANS;
	}
	res.writeHead(200, { "content-type": "application/octet-stream", "content-length": statSync(file).size });
	createReadStream(file).pipe(res);
}

const server = createServer((req, res) => {
	const path = new URL(req.url ?? "/", SELF).pathname;
	const handle = async () => {
		if (req.method === "GET" && path === "/health") return json(res, 200, { ok: true, upstream: UPSTREAM.commit });
		if (req.method === "GET" && path.startsWith("/fonts/")) return serveFont(path, res);
		if (req.method === "POST" && path === "/render") return render(req, res);
		return json(res, 404, { code: "not_found" });
	};
	handle().catch((error: unknown) => {
		if (error instanceof HttpError) return json(res, error.status, { code: error.code });
		// The message can quote the CV; only the type is logged.
		console.error("render_failed", error instanceof Error ? error.name : typeof error);
		if (!res.headersSent) json(res, 500, { code: "render_failed" });
	});
});

server.listen(PORT, HOST, () => {
	console.log(`resume-renderer on ${HOST}:${PORT}, fonts ${FONT_DIR}, offline=${OFFLINE}, upstream ${UPSTREAM.commit.slice(0, 12)}`);
});
