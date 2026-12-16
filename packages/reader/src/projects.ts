export type ProjectIconName =
	| "pizza"
	| "heart"
	| "cross"
	| "smiley"
	| "instagram"
	| "file-list"
	| "globe"
	| "ok"
	| "phone"
	| "list"
	| "pie"
	| "qr"
	| "shield"
	| "paint-bucket"
	| "default";

const ICON_URL_MAP: Record<string, ProjectIconName> = {
	"pizza.svg": "pizza",
	"heart.svg": "heart",
	"cross.svg": "cross",
	"grinning-squinting-emoji.svg": "smiley",
	"instagram.svg": "instagram",
	"file-list.svg": "file-list",
	"globe.svg": "globe",
	"ok.svg": "ok",
	"phone-setting.svg": "phone",
	"list.svg": "list",
	"pie.svg": "pie",
	"qr.svg": "qr",
	"shield.svg": "shield",
	"paint-bucket.svg": "paint-bucket",
};

const PLACE_ORDER = [
	"personal",
	"university",
	"peacefulfoundation.org",
	"anti.consumptive.tech",
	"others",
] as const;

const PLACE_LABELS: Record<string, string> = {
	personal: "Personal",
	university: "University",
	"peacefulfoundation.org": "peacefulfoundation.org",
	"anti.consumptive.tech": "anti.consumptive.tech",
	others: "Others",
};

/** Resolve a legacy iconUrl path (e.g. "/icons/pizza.svg") into a semantic icon key. */
export function resolveProjectIcon(iconUrl?: string): ProjectIconName {
	if (!iconUrl) return "default";
	const file = iconUrl.split("/").pop()?.toLowerCase() ?? "";
	return ICON_URL_MAP[file] ?? "default";
}

/** Human-facing folder label for a project place bucket. */
export function formatPlaceLabel(place: string): string {
	return PLACE_LABELS[place] ?? place;
}

/** Strip collection prefix from a tag reference id (e.g. "projects/full-stack" -> "full-stack"). */
export function projectTagSlug(tagId: string): string {
	const idx = tagId.lastIndexOf("/");
	return idx >= 0 ? tagId.slice(idx + 1) : tagId;
}

export interface ProjectSortable {
	data: {
		startDate: Date;
		endDate: Date;
	};
}

/** Sort projects by most recent endDate, breaking ties with startDate descending. */
export function sortProjects<T extends ProjectSortable>(projects: readonly T[]): T[] {
	return [...projects].sort((a, b) => {
		const endDiff = b.data.endDate.getTime() - a.data.endDate.getTime();
		if (endDiff !== 0) return endDiff;
		return b.data.startDate.getTime() - a.data.startDate.getTime();
	});
}

export interface ProjectPlaceFolder {
	id: string;
	label: string;
	mention: string;
	count: number;
}

/** Return only places that contain at least one project, ordered with Personal first. */
export function getProjectPlaceFolders(
	projects: readonly { data: { place: string } }[]
): ProjectPlaceFolder[] {
	const counts = new Map<string, number>();
	for (const project of projects) {
		const place = project.data.place;
		counts.set(place, (counts.get(place) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort(([a], [b]) => {
			const ia = PLACE_ORDER.indexOf(a as (typeof PLACE_ORDER)[number]);
			const ib = PLACE_ORDER.indexOf(b as (typeof PLACE_ORDER)[number]);
			if (ia !== -1 && ib !== -1) return ia - ib;
			if (ia !== -1) return -1;
			if (ib !== -1) return 1;
			return a.localeCompare(b);
		})
		.map(([id, count]) => ({
			id,
			label: formatPlaceLabel(id),
			mention: `@${id}`,
			count,
		}));
}

/** Format a project start-to-end date range using full month names. */
export function formatProjectDateRange(startDate: Date, endDate: Date): string {
	const fmt = (d: Date) =>
		d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
	const start = fmt(startDate);
	const end = fmt(endDate);
	return start === end ? `somewhere in ${start}` : `${start} – ${end}`;
}

/** Format inclusive month span for the App Store info strip (e.g. "7 mos", "1 yr 5 mos"). */
export function formatProjectDuration(startDate: Date, endDate: Date): string {
	const months =
		(endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
		(endDate.getUTCMonth() - startDate.getUTCMonth()) +
		1;
	const safeMonths = Math.max(1, months);
	if (safeMonths === 1) return "1 mo";
	if (safeMonths < 12) return `${safeMonths} mos`;
	const years = Math.floor(safeMonths / 12);
	const rem = safeMonths % 12;
	const yrLabel = years === 1 ? "1 yr" : `${years} yrs`;
	if (rem === 0) return yrLabel;
	return `${yrLabel} ${rem} ${rem === 1 ? "mo" : "mos"}`;
}
