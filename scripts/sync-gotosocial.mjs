#!/usr/bin/env node
// Mirrors content/snippets to GoToSocial.
//
//   node scripts/sync-gotosocial.mjs <base> <head>   create/edit/delete snippets changed between commits
//   node scripts/sync-gotosocial.mjs --all           reconcile missing, edited, duplicate, and orphaned posts
//
// Requires GTS_TOKEN; set DRY_RUN=true to only print the planned changes.
// GoToSocial is the only state: a mirrored post is recognised by the snippet link that ends it.
import { execFileSync } from "node:child_process";
import { openAsBlob } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

const ROOT = "content/snippets";
const SITE = "https://abhi.now";
const INSTANCE = process.env.GTS_URL || "https://social.abhi.now";
const TOKEN = process.env.GTS_TOKEN;
const DRY_RUN = process.env.DRY_RUN === "true";
// Ignore snippets published before this workflow was deployed (2026-12-09T11:19:21Z).
const SINCE = Number(process.env.GTS_SINCE) || 1796815161;
const SNIPPET_ID = /^\d{10}$/;
const MEDIA_TYPES = {
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
	".gif": "image/gif",
};
const MARKER = new RegExp(
	`\\(Snippet <a [^>]*href="${SITE.replaceAll(".", "\\.")}/snippets(?:/[a-z0-9-]+)?#(\\d{10})"[^>]*>#\\1</a> cross-posted from the (?:&quot;|"|&#34;|“)<a [^>]*href="${SITE.replaceAll(".", "\\.")}/snippets/[a-z0-9-]+"[^>]*>(?:(?!</a>)[\\s\\S])*</a>(?:&quot;|"|&#34;|”) collection\\.\\)(?:</p>)?\\s*$`
);

function parseScalar(value) {
	if (value.startsWith('"')) return JSON.parse(value);
	if (value.startsWith("'")) return value.slice(1, -1).replaceAll("''", "'");
	return value.trim();
}

function parseSnippet(source) {
	const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	const data = {};
	for (const line of frontmatter?.[1].split(/\r?\n/) ?? []) {
		const field = line.match(/^(\w+):\s*(.*)$/);
		if (!field) throw new Error(`Unsupported snippet frontmatter: ${line}`);
		data[field[1]] = parseScalar(field[2]);
	}
	return { data, body: source.slice(frontmatter?.[0].length ?? 0).trim() };
}

async function readSnippets() {
	const snippets = new Map();
	for (const folder of await readdir(ROOT, { withFileTypes: true })) {
		if (!folder.isDirectory()) continue;
		const dir = join(ROOT, folder.name);
		const collection = JSON.parse(await readFile(join(dir, "_collection.json"), "utf8"));
		for (const file of await readdir(dir)) {
			const id = basename(file, ".md");
			if (extname(file) !== ".md" || !SNIPPET_ID.test(id) || Number(id) < SINCE) continue;
			const { data, body } = parseSnippet(await readFile(join(dir, file), "utf8"));
			snippets.set(id, { id, dir, collection, data, body });
		}
	}
	return snippets;
}

function git(...args) {
	return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

function changedIds(base, head, snippets) {
	const ids = new Set();
	const paths = git("diff", "--name-only", "--no-renames", base, head, "--", ROOT).split("\n");
	for (const path of paths) {
		const id = basename(path, extname(path));
		if (SNIPPET_ID.test(id)) {
			ids.add(id);
		} else if (basename(path) === "_collection.json") {
			// Renamed collections change every post's footer link.
			let before;
			try {
				before = JSON.parse(git("show", `${base}:${path}`));
			} catch {
				continue;
			}
			for (const snippet of snippets.values()) {
				if (
					snippet.dir === dirname(path) &&
					(snippet.collection.name !== before.name ||
						snippet.collection.permalink !== before.permalink)
				) {
					ids.add(snippet.id);
				}
			}
		}
	}
	return ids;
}

async function request(method, path, body) {
	const response = await fetch(new URL(path, INSTANCE), {
		method,
		headers: {
			Authorization: `Bearer ${TOKEN}`,
			...(body && !(body instanceof FormData) && { "Content-Type": "application/json" }),
		},
		body: body instanceof FormData ? body : body && JSON.stringify(body),
	});
	if (!response.ok) {
		throw new Error(`${method} ${path} failed: ${response.status} ${await response.text()}`);
	}
	const data = response.status === 204 ? null : await response.json();
	return { status: response.status, data };
}

async function api(method, path, body) {
	return (await request(method, path, body)).data;
}

async function mirroredStatuses() {
	const account = await api("GET", "/api/v1/accounts/verify_credentials");
	const statuses = new Map();
	for (let maxId; ; ) {
		const query = new URLSearchParams({
			limit: "40",
			exclude_reblogs: "true",
			exclude_replies: "true",
		});
		if (maxId) query.set("max_id", maxId);
		const page = await api("GET", `/api/v1/accounts/${account.id}/statuses?${query}`);
		if (page.length === 0) return statuses;
		for (const status of page) {
			const id = status.content.match(MARKER)?.[1];
			if (id) statuses.set(id, [...(statuses.get(id) ?? []), status]);
		}
		maxId = page.at(-1).id;
	}
}

function convertEmDashes(markdown) {
	// Skip fenced code blocks, inline code spans, and URLs.
	const skip = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`+[^`]*?`+|https?:\/\/[^\s)]+)/g;
	return markdown
		.split(skip)
		.map((part, index) => (index % 2 === 1 ? part : part.replace(/(?<!-)--(?!-)/g, "—")))
		.join("");
}

function statusText({ id, collection, body }) {
	// GoToSocial may sanitise raw HTML away; CommonMark hard breaks survive.
	const text = convertEmDashes(body).replace(/<br\s*\/?>[ \t]*\n?/gi, (match, offset, source) =>
		offset + match.length === source.length ? "" : "\\\n"
	);
	const snippetUrl = `${SITE}/snippets#${id}`;
	const collectionUrl = `${SITE}/snippets/${collection.permalink}`;
	const footer = `(Snippet [#${id}](${snippetUrl}) cross-posted from the "[${collection.name}](${collectionUrl})" collection.)`;
	return `${text}\n\n${footer}`.trim();
}

async function waitForMedia(id) {
	for (let attempt = 0; attempt < 30; attempt++) {
		await new Promise((resolve) => setTimeout(resolve, 1000));
		const { status, data } = await request("GET", `/api/v1/media/${id}`);
		if (status === 200 && data?.url) return;
	}
	throw new Error(`Timed out waiting for media ${id} to finish processing`);
}

async function uploadImage({ dir, data }) {
	const imagePath = join(dir, data.image);
	const type = MEDIA_TYPES[extname(imagePath).toLowerCase()];
	const form = new FormData();
	form.set("file", await openAsBlob(imagePath, type ? { type } : undefined), basename(imagePath));
	form.set("description", data.imageAlt);
	const { status, data: media } = await request("POST", "/api/v2/media", form);
	if (status === 202 || !media.url) await waitForMedia(media.id);
	return media.id;
}

function splitExisting(existing = []) {
	// mirroredStatuses() returns newest-first; keep the oldest original post.
	const current = existing.at(-1);
	const duplicates = existing.slice(0, -1);
	return { current, duplicates };
}

async function needsUpdate(snippet, status) {
	const source = await api("GET", `/api/v1/statuses/${status.id}/source`);
	if ((source.text ?? "").trim() !== statusText(snippet)) return true;
	const attachments = status.media_attachments ?? [];
	const hasImage = Boolean(snippet.data.image);
	if (attachments.length !== (hasImage ? 1 : 0)) return true;
	if (
		hasImage &&
		(attachments[0].description ?? "").trim() !== (snippet.data.imageAlt ?? "").trim()
	) {
		return true;
	}
	return false;
}

async function upsert(snippet, existing = []) {
	const { current, duplicates } = splitExisting(existing);
	console.log(`${current ? "edit" : "create"} #${snippet.id}`);
	for (const duplicate of duplicates) await remove(snippet.id, duplicate);
	if (DRY_RUN) return;
	const status = {
		status: statusText(snippet),
		content_type: "text/markdown",
		language: "en",
		media_ids: snippet.data.image ? [await uploadImage(snippet)] : [],
	};
	if (current) {
		await api("PUT", `/api/v1/statuses/${current.id}`, status);
	} else {
		await api("POST", "/api/v1/statuses", { ...status, visibility: "public" });
	}
}

async function remove(id, status) {
	console.log(`delete #${id} (${status.url})`);
	if (!DRY_RUN) await api("DELETE", `/api/v1/statuses/${status.id}`);
}

if (!TOKEN) throw new Error("GTS_TOKEN is required");

const args = process.argv.slice(2);
const snippets = await readSnippets();
const statuses = await mirroredStatuses();

if (args[0] === "--all") {
	for (const id of [...snippets.keys()].sort()) {
		const snippet = snippets.get(id);
		const existing = statuses.get(id);
		if (!existing) {
			await upsert(snippet);
		} else {
			const { current, duplicates } = splitExisting(existing);
			if (await needsUpdate(snippet, current)) {
				await upsert(snippet, existing);
			} else {
				for (const duplicate of duplicates) await remove(id, duplicate);
			}
		}
	}
	for (const [id, posts] of statuses) {
		if (!snippets.has(id)) for (const status of posts) await remove(id, status);
	}
} else if (args.length === 2) {
	for (const id of [...changedIds(args[0], args[1], snippets)].sort()) {
		if (snippets.has(id)) {
			await upsert(snippets.get(id), statuses.get(id));
		} else {
			for (const status of statuses.get(id) ?? []) await remove(id, status);
		}
	}
} else {
	throw new Error("Usage: sync-gotosocial.mjs <base> <head> | --all");
}
