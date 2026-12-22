#!/usr/bin/env node
// Syncs non-music media consumption data and local poster copies from scrobbl
// into content/media/ for static rendering on abhi.now.
//
//   node scripts/sync-scrobbl.mjs
//   node scripts/sync-scrobbl.mjs --dry-run
//
// Reads SCROBBL_API_TOKEN (and optional SCROBBL_URL, default https://consume.abhi.now)
// from the environment or the repository-root .env file.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const KINDS = ["game", "anime", "movie", "tv", "book"];
const MAX_ITEMS_PER_KIND = 12;
const MAX_RECENT_LOGS = 16;
const MAX_POSTER_BYTES = 5 * 1024 * 1024;
const MEDIA_DIR = resolve("content/media");
const POSTERS_DIR = join(MEDIA_DIR, "posters");
const SNAPSHOT_PATH = join(MEDIA_DIR, "snapshot.json");
const DRY_RUN = process.argv.includes("--dry-run") || process.env.DRY_RUN === "true";
const REFRESH_POSTERS =
	process.argv.includes("--refresh-posters") || process.env.REFRESH_POSTERS === "true";

async function loadDotEnv(filePath) {
	let raw;
	try {
		raw = await readFile(filePath, "utf8");
	} catch (error) {
		if (error && error.code === "ENOENT") return {};
		throw error;
	}
	const vars = {};
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
		if (!match) continue;
		let value = match[2].trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		vars[match[1]] = value;
	}
	return vars;
}

function formatDuration(minutes) {
	const hours = Math.floor(minutes / 60);
	const mins = minutes % 60;
	if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
	if (hours > 0) return `${hours}h`;
	return `${mins}m`;
}

function formatLogBadge(log) {
	switch (log.kind) {
		case "movie": {
			const parts = [];
			if (log.progressPercent != null) parts.push(`${log.progressPercent}%`);
			if (log.durationMinutes != null) parts.push(formatDuration(log.durationMinutes));
			return parts.join(" · ") || "Watched";
		}
		case "tv": {
			const season = `S${String(log.season ?? 1).padStart(2, "0")}`;
			const start = log.epStart ?? 1;
			const end = log.epEnd ?? start;
			const ep =
				end > start
					? `E${String(start).padStart(2, "0")}–E${String(end).padStart(2, "0")}`
					: `E${String(start).padStart(2, "0")}`;
			return `${season} ${ep}`;
		}
		case "anime": {
			const start = log.epStart ?? 1;
			const end = log.epEnd ?? start;
			return end > start ? `Ep ${start}–${end}` : `Ep ${start}`;
		}
		case "game":
			return log.durationMinutes != null ? formatDuration(log.durationMinutes) : "Played";
		case "book": {
			if (log.pageStart != null && log.pageEnd != null) {
				const count = log.pagesRead ?? log.pageEnd - log.pageStart + 1;
				return `p. ${log.pageStart}–${log.pageEnd} (${count}p)`;
			}
			if (log.pagesRead != null) return `${log.pagesRead} pages`;
			if (log.progressPercent != null) return `${log.progressPercent}%`;
			return "Read";
		}
		default:
			return "Logged";
	}
}

function detectImageExtension(buffer, contentType) {
	if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
		return ".jpg";
	}
	if (
		buffer.length >= 8 &&
		buffer[0] === 0x89 &&
		buffer[1] === 0x50 &&
		buffer[2] === 0x4e &&
		buffer[3] === 0x47
	) {
		return ".png";
	}
	if (
		buffer.length >= 12 &&
		buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
		buffer.subarray(8, 12).toString("ascii") === "WEBP"
	) {
		return ".webp";
	}
	if (buffer.length >= 6 && buffer.subarray(0, 4).toString("ascii") === "GIF8") {
		return ".gif";
	}
	const normalized = (contentType || "").split(";")[0].trim().toLowerCase();
	if (normalized === "image/jpeg" || normalized === "image/jpg") return ".jpg";
	if (normalized === "image/png") return ".png";
	if (normalized === "image/webp") return ".webp";
	if (normalized === "image/gif") return ".gif";
	return null;
}

function safeFileId(id) {
	return id.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function sha256(buffer) {
	return createHash("sha256").update(buffer).digest("hex");
}

async function fetchJson(baseUrl, path, token) {
	const url = `${baseUrl}${path}`;
	const response = await fetch(url, {
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: "application/json",
		},
		signal: AbortSignal.timeout(15_000),
	});
	if (!response.ok) {
		const text = await response.text().catch(() => "");
		throw new Error(`GET ${path} failed (${response.status}): ${text.slice(0, 200)}`);
	}
	return response.json();
}

async function mapWithConcurrency(items, limit, fn) {
	const results = new Array(items.length);
	let index = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (true) {
			const current = index++;
			if (current >= items.length) break;
			results[current] = await fn(items[current], current);
		}
	});
	await Promise.all(workers);
	return results;
}

async function listExistingPosters() {
	try {
		const entries = await readdir(POSTERS_DIR, { withFileTypes: true });
		return entries.filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => e.name);
	} catch (error) {
		if (error && error.code === "ENOENT") return [];
		throw error;
	}
}

async function syncPoster(item, baseUrl, token, existingFiles, previousSource) {
	const prefix = `${safeFileId(item.id)}.`;
	const existingMatch = existingFiles.find((name) => name.startsWith(prefix)) ?? null;

	const rawUrl = item.posterUrl || item.localPoster;
	if (!rawUrl) {
		return { relativePath: undefined, filename: null, source: undefined, changed: false };
	}

	let resolvedUrl;
	try {
		resolvedUrl = new URL(rawUrl, `${baseUrl}/`).toString();
	} catch {
		return existingMatch
			? {
					relativePath: `./posters/${existingMatch}`,
					filename: existingMatch,
					source: previousSource,
					changed: false,
				}
			: { relativePath: undefined, filename: null, source: undefined, changed: false };
	}

	// Keep the existing local copy untouched unless the upstream poster URL changed
	// (or --refresh-posters is passed). This avoids overwriting files whose bytes
	// differ only because of local EXIF stripping or CDN re-encoding, preserving
	// Cloudflare image transformation caches.
	if (!REFRESH_POSTERS && existingMatch && (!previousSource || previousSource === resolvedUrl)) {
		return {
			relativePath: `./posters/${existingMatch}`,
			filename: existingMatch,
			source: resolvedUrl,
			changed: false,
		};
	}

	const headers = { Accept: "image/*" };
	if (resolvedUrl.startsWith(baseUrl)) {
		headers.Authorization = `Bearer ${token}`;
	}

	try {
		const response = await fetch(resolvedUrl, {
			headers,
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}
		const arrayBuffer = await response.arrayBuffer();
		const buffer = Buffer.from(arrayBuffer);
		if (buffer.length === 0 || buffer.length > MAX_POSTER_BYTES) {
			throw new Error(`Unexpected poster size (${buffer.length} bytes)`);
		}
		const ext = detectImageExtension(buffer, response.headers.get("content-type"));
		if (!ext) {
			throw new Error(
				`Unsupported poster content-type (${response.headers.get("content-type") ?? "unknown"})`
			);
		}

		const filename = `${safeFileId(item.id)}${ext}`;
		const filePath = join(POSTERS_DIR, filename);

		let changed = true;
		if (existingMatch === filename) {
			try {
				const previous = await readFile(filePath);
				if (sha256(previous) === sha256(buffer)) {
					changed = false;
				}
			} catch {
				changed = true;
			}
		}

		if (changed && !DRY_RUN) {
			await mkdir(POSTERS_DIR, { recursive: true });
			await writeFile(filePath, buffer);
		}

		return {
			relativePath: `./posters/${filename}`,
			filename,
			source: resolvedUrl,
			changed,
		};
	} catch (error) {
		console.warn(
			`Warning: failed to download poster for "${item.title}" (${item.id}): ${error instanceof Error ? error.message : String(error)}`
		);
		if (existingMatch) {
			return {
				relativePath: `./posters/${existingMatch}`,
				filename: existingMatch,
				source: previousSource,
				changed: false,
			};
		}
		return { relativePath: undefined, filename: null, source: undefined, changed: false };
	}
}

function resolveExternalUrl(item, detail) {
	if (typeof item.externalUrl === "string" && /^https?:\/\//i.test(item.externalUrl)) {
		return item.externalUrl;
	}
	const metadata = item.metadata && typeof item.metadata === "object" ? item.metadata : null;
	if (metadata && typeof metadata.url === "string" && /^https?:\/\//i.test(metadata.url)) {
		return metadata.url;
	}

	const steamFromMeta =
		metadata && (typeof metadata.steamAppId === "string" || typeof metadata.steamAppId === "number")
			? String(metadata.steamAppId).trim()
			: null;
	const steamFromExt =
		typeof item.externalId === "string"
			? (item.externalId.match(/^steam:(\d+)$/)?.[1] ?? null)
			: null;
	const steamFromLifetime =
		detail?.storeLifetime?.find(
			(s) =>
				s.platform === "steam" &&
				typeof s.externalGameId === "string" &&
				/^\d+$/.test(s.externalGameId)
		)?.externalGameId ?? null;
	const steamAppId = steamFromMeta || steamFromExt || steamFromLifetime;
	if (steamAppId && /^\d+$/.test(steamAppId)) {
		return `https://store.steampowered.com/app/${steamAppId}`;
	}

	if (item.provider === "anilist" && /^\d+$/.test(String(item.externalId ?? ""))) {
		return `https://anilist.co/anime/${item.externalId}`;
	}

	if (item.provider === "tmdb" && /^\d+$/.test(String(item.externalId ?? ""))) {
		const segment = item.kind === "tv" ? "tv" : "movie";
		return `https://www.themoviedb.org/${segment}/${item.externalId}`;
	}

	if (item.provider === "openlibrary" && typeof item.externalId === "string" && item.externalId) {
		const path = item.externalId.startsWith("/") ? item.externalId : `/works/${item.externalId}`;
		return `https://openlibrary.org${path}`;
	}

	if (item.provider === "igdb") {
		if (metadata && typeof metadata.slug === "string" && metadata.slug.trim()) {
			return `https://www.igdb.com/games/${encodeURIComponent(metadata.slug.trim())}`;
		}
		if (item.title) {
			return `https://www.igdb.com/search?type=1&q=${encodeURIComponent(item.title)}`;
		}
	}

	return null;
}

async function readExistingSnapshot() {
	try {
		return JSON.parse(await readFile(SNAPSHOT_PATH, "utf8"));
	} catch (error) {
		if (error && error.code === "ENOENT") return null;
		throw error;
	}
}

function stablePayload(snapshot) {
	if (!snapshot) return null;
	const { syncedAt: _ignored, ...rest } = snapshot;
	return JSON.stringify(rest);
}

async function main() {
	const dotEnv = await loadDotEnv(resolve(".env"));
	const token = (process.env.SCROBBL_API_TOKEN || dotEnv.SCROBBL_API_TOKEN || "").trim();
	const baseUrl = (
		process.env.SCROBBL_URL ||
		dotEnv.SCROBBL_URL ||
		"https://consume.abhi.now"
	).replace(/\/+$/, "");

	if (!token) {
		throw new Error("SCROBBL_API_TOKEN is required (set it in the environment or root .env).");
	}

	const [overview30d, ...diaryResponses] = await Promise.all([
		fetchJson(baseUrl, "/api/v1/overview?range=30d", token),
		...KINDS.map((kind) => fetchJson(baseUrl, `/api/v1/diary?kind=${kind}&limit=100`, token)),
	]);

	const diaryByKind = new Map();
	const allLogs = [];

	KINDS.forEach((kind, i) => {
		const response = diaryResponses[i];
		const entries = (response.days || []).flatMap((day) => day.entries || []);
		entries.sort((a, b) => b.loggedAt - a.loggedAt);
		diaryByKind.set(kind, entries);
		allLogs.push(...entries);
	});

	allLogs.sort((a, b) => b.loggedAt - a.loggedAt);

	// Select up to MAX_ITEMS_PER_KIND most recently logged distinct items per kind.
	const selectedItemIdsByKind = new Map();
	const itemMap = new Map();
	const latestLogsByItem = new Map();

	for (const kind of KINDS) {
		const entries = diaryByKind.get(kind) || [];
		const ids = [];
		for (const entry of entries) {
			if (!latestLogsByItem.has(entry.itemId)) {
				latestLogsByItem.set(entry.itemId, []);
			}
			latestLogsByItem.get(entry.itemId).push(entry);
			if (!itemMap.has(entry.itemId)) {
				if (ids.length >= MAX_ITEMS_PER_KIND) continue;
				ids.push(entry.itemId);
				itemMap.set(entry.itemId, entry.item);
			}
		}
		selectedItemIdsByKind.set(kind, ids);
	}

	const selectedItems = [...itemMap.values()];

	// Fetch item details for exact lifetime totals, ratings, and notes.
	const detailsList = await mapWithConcurrency(selectedItems, 5, async (item) => {
		try {
			return await fetchJson(baseUrl, `/api/v1/items/${encodeURIComponent(item.id)}`, token);
		} catch (error) {
			console.warn(
				`Warning: failed to load detail for "${item.title}" (${item.id}): ${error instanceof Error ? error.message : String(error)}`
			);
			return null;
		}
	});

	const detailById = new Map();
	selectedItems.forEach((item, i) => {
		if (detailsList[i]) detailById.set(item.id, detailsList[i]);
	});

	const previousSnapshot = await readExistingSnapshot();
	const previousPosterSourceById = new Map();
	if (previousSnapshot?.sections) {
		for (const entries of Object.values(previousSnapshot.sections)) {
			if (!Array.isArray(entries)) continue;
			for (const entry of entries) {
				if (entry?.id && typeof entry.posterSource === "string") {
					previousPosterSourceById.set(entry.id, entry.posterSource);
				}
			}
		}
	}

	// Sync posters locally into content/media/posters/.
	const existingPosters = await listExistingPosters();
	const posterResults = await mapWithConcurrency(selectedItems, 5, (item) =>
		syncPoster(item, baseUrl, token, existingPosters, previousPosterSourceById.get(item.id))
	);

	const posterPathById = new Map();
	const posterSourceById = new Map();
	const keptPosterFiles = new Set();
	let postersChanged = false;

	selectedItems.forEach((item, i) => {
		const result = posterResults[i];
		if (result.relativePath) {
			posterPathById.set(item.id, result.relativePath);
		}
		if (result.source) {
			posterSourceById.set(item.id, result.source);
		}
		if (result.filename) {
			keptPosterFiles.add(result.filename);
		}
		if (result.changed) {
			postersChanged = true;
		}
	});

	// Prune orphaned posters that are no longer referenced.
	for (const file of existingPosters) {
		if (!keptPosterFiles.has(file)) {
			postersChanged = true;
			if (!DRY_RUN) {
				await rm(join(POSTERS_DIR, file), { force: true });
			}
			console.log(`${DRY_RUN ? "[dry-run] would remove" : "Removed"} orphaned poster: ${file}`);
		}
	}

	const sections = {};
	for (const kind of KINDS) {
		const ids = selectedItemIdsByKind.get(kind) || [];
		sections[kind] = ids.map((id) => {
			const item = itemMap.get(id);
			const detail = detailById.get(id);
			const logs = detail?.logs?.length ? detail.logs : latestLogsByItem.get(id) || [];
			const sortedLogs = [...logs].sort((a, b) => b.loggedAt - a.loggedAt);
			const latestLog = sortedLogs[0];
			const latestRated = sortedLogs.find((l) => l.rating != null);
			const latestNoted = sortedLogs.find((l) => l.note && l.note.trim().length > 0);
			const totals = detail?.totals;
			const url = resolveExternalUrl(item, detail);

			const record = {
				id: item.id,
				kind: item.kind,
				title: item.title,
				...(item.subtitle ? { subtitle: item.subtitle } : {}),
				...(item.year != null ? { year: item.year } : {}),
				...(url ? { url } : {}),
				...(posterPathById.has(item.id) ? { poster: posterPathById.get(item.id) } : {}),
				...(posterSourceById.has(item.id) ? { posterSource: posterSourceById.get(item.id) } : {}),
				lastLoggedAt: latestLog.loggedAt,
				lastLoggedDate: latestLog.loggedDate,
				latestBadge: formatLogBadge({ ...latestLog, kind: item.kind }),
				totals: {
					logCount: totals?.logCount ?? sortedLogs.length,
					totalMinutes:
						totals?.totalMinutes ??
						sortedLogs.reduce((sum, l) => sum + (l.durationMinutes ?? 0), 0),
					totalEpisodes:
						totals?.totalEpisodes ??
						sortedLogs.reduce(
							(sum, l) =>
								sum + (l.epStart != null ? Math.max(1, (l.epEnd ?? l.epStart) - l.epStart + 1) : 0),
							0
						),
					totalPages:
						totals?.totalPages ?? sortedLogs.reduce((sum, l) => sum + (l.pagesRead ?? 0), 0),
				},
				...(latestRated?.rating != null
					? { rating: latestRated.rating }
					: totals?.averageRating != null
						? { rating: totals.averageRating }
						: {}),
				...(latestNoted?.note ? { note: latestNoted.note.trim() } : {}),
			};
			return record;
		});
	}

	const recentLogs = allLogs.slice(0, MAX_RECENT_LOGS).map((log) => ({
		id: log.id,
		itemId: log.itemId,
		kind: log.kind,
		title: log.item.title,
		...(log.item.year != null ? { year: log.item.year } : {}),
		loggedAt: log.loggedAt,
		loggedDate: log.loggedDate,
		badge: formatLogBadge(log),
		...(log.rating != null ? { rating: log.rating } : {}),
		...(log.note && log.note.trim() ? { note: log.note.trim() } : {}),
	}));

	const kpis = overview30d.kpis || {};
	const nextSnapshot = {
		syncedAt: new Date().toISOString(),
		timezone: overview30d.profile?.timezone || "Asia/Kolkata",
		summary30d: {
			game: {
				totalMinutes: kpis.games?.totalMinutes ?? 0,
				sessions: kpis.games?.sessions ?? 0,
			},
			anime: {
				episodes: kpis.anime?.episodes ?? 0,
				logCount: kpis.anime?.logCount ?? 0,
				totalMinutes: kpis.anime?.totalMinutes ?? 0,
			},
			movie: {
				count: kpis.movies?.count ?? 0,
				totalMinutes: kpis.movies?.totalMinutes ?? 0,
			},
			tv: {
				episodes: kpis.tv?.episodes ?? 0,
				logCount: kpis.tv?.logCount ?? 0,
				totalMinutes: kpis.tv?.totalMinutes ?? 0,
			},
			book: {
				pagesRead: kpis.books?.pagesRead ?? 0,
				logCount: kpis.books?.logCount ?? 0,
			},
		},
		sections,
		recentLogs,
	};

	const payloadChanged = stablePayload(previousSnapshot) !== stablePayload(nextSnapshot);

	if (!payloadChanged && !postersChanged) {
		console.log("No media changes detected; skipping write.");
		return;
	}

	const counts = KINDS.map((k) => `${k}=${sections[k].length}`).join(", ");
	if (DRY_RUN) {
		console.log(
			`[dry-run] Would update ${basename(SNAPSHOT_PATH)} (${counts}, posters=${keptPosterFiles.size}).`
		);
		return;
	}

	await mkdir(MEDIA_DIR, { recursive: true });
	await writeFile(SNAPSHOT_PATH, `${JSON.stringify(nextSnapshot, null, "\t")}\n`, "utf8");
	console.log(`Synced media snapshot (${counts}, posters=${keptPosterFiles.size}).`);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exit(1);
});
