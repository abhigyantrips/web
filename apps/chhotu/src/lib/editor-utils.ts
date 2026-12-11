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
export function parseSnippetMarkdown(source: string): {
	image?: string;
	imageAlt?: string;
	body: string;
} {
	const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
	if (!match) return { body: source.trim() };
	let image: string | undefined;
	let imageAlt: string | undefined;
	for (const line of match[1].split(/\r?\n/)) {
		const field = line.match(/^(\w+):\s*(.*)$/);
		if (!field) continue;
		const [, key, value] = field;
		if (key === "image") image = parseYamlScalar(value);
		else if (key === "imageAlt") imageAlt = parseYamlScalar(value);
	}
	return {
		...(image !== undefined ? { image } : {}),
		...(imageAlt !== undefined ? { imageAlt } : {}),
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
