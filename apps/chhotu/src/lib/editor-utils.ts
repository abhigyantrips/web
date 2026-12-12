export function localDateTime(date = new Date()) {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
export function localDate(date = new Date()) {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function epochFromLocal(value: string) {
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
	const date = new Date(value);
	const epoch = Math.floor(date.getTime() / 1000);
	// Reject invalid calendar dates and times skipped by daylight saving changes.
	if (localDateTime(date) !== (value.length === 16 ? value + ":00" : value)) return null;
	return /^\d{10}$/.test(String(epoch)) ? epoch : null;
}
export function isValidDateString(value: string) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const [year, month, day] = value.split("-").map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
	);
}
export function isHttpUrl(value: string) {
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:";
	} catch {
		return false;
	}
}
export function slugify(value: string) {
	return value
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 80)
		.replace(/-$/, "");
}
function parseYamlScalar(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
		try {
			const parsed = JSON.parse(trimmed);
			if (typeof parsed === "string") return parsed;
		} catch {
			return trimmed.slice(1, -1);
		}
	}
	if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
		return trimmed.slice(1, -1).replaceAll("''", "'");
	}
	return trimmed;
}
export interface ParsedAttachment {
	src: string;
	alt: string;
}
export function parseSnippetMarkdown(source: string): {
	attachments: ParsedAttachment[];
	body: string;
} {
	const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
	if (!match) return { attachments: [], body: source.trim() };
	const attachments: ParsedAttachment[] = [];
	const lines = match[1].split(/\r?\n/);
	let inAttachments = false;
	let current: Partial<ParsedAttachment> | null = null;
	const flush = () => {
		if (current?.src !== undefined && current.alt !== undefined) {
			attachments.push({ src: current.src, alt: current.alt });
		}
		current = null;
	};
	for (const line of lines) {
		if (!line.trim() || /^\s*#/.test(line)) continue;
		if (/^attachments:\s*(?:\[\s*\])?\s*$/.test(line)) {
			flush();
			inAttachments = !line.includes("[]");
			continue;
		}
		if (!/^\s/.test(line)) {
			flush();
			inAttachments = false;
			continue;
		}
		if (!inAttachments) continue;
		const itemStart = line.match(/^\s+-\s*(?:(\w+):\s*(.*))?$/);
		if (itemStart) {
			flush();
			current = {};
			if (itemStart[1] === "src") current.src = parseYamlScalar(itemStart[2] ?? "");
			else if (itemStart[1] === "alt") current.alt = parseYamlScalar(itemStart[2] ?? "");
			continue;
		}
		const nested = line.match(/^\s+(\w+):\s*(.*)$/);
		if (nested && current) {
			if (nested[1] === "src") current.src = parseYamlScalar(nested[2]);
			else if (nested[1] === "alt") current.alt = parseYamlScalar(nested[2]);
		}
	}
	flush();
	return {
		attachments,
		body: source.slice(match[0].length).trim(),
	};
}
export function formatEventDateRange(fromDate: string, toDate: string) {
	const format = (value: string, withYear = true) => {
		const [year, month, day] = value.split("-").map(Number);
		return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
			month: "short",
			day: "numeric",
			...(withYear ? { year: "numeric" } : {}),
			timeZone: "UTC",
		});
	};
	if (fromDate === toDate) return format(fromDate, true);
	const sameYear = fromDate.slice(0, 4) === toDate.slice(0, 4);
	return `${format(fromDate, !sameYear)} – ${format(toDate, true)}`;
}
