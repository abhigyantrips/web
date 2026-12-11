import { EVENTS_ROOT, OWNER, REPO, SLUG } from "./config.ts";
import { isHttpUrl, isValidDateString } from "./editor-utils.ts";
import { AppError } from "./errors.ts";
import {
	createCommit,
	getBranchHead,
	github,
	recoverCommitByPath,
	toBase64,
	type FileAddition,
	type FileDeletion,
} from "./github.ts";

export interface CalendarEvent {
	slug: string;
	name: string;
	fromDate: string;
	toDate: string;
	link: string;
}
export interface EventsSnapshot {
	head: string;
	events: CalendarEvent[];
	files: Set<string>;
}
export interface SaveEventInput {
	slug: string;
	originalSlug?: string;
	name: string;
	fromDate: string;
	toDate: string;
	link: string;
	expectedHead: string;
	requestId: string;
}
interface EventTreeEntry {
	name: string;
	type: string;
	object?: {
		text?: string | null;
	} | null;
}

export async function getEventsSnapshot(token: string): Promise<EventsSnapshot> {
	const head = await getBranchHead(token);
	const result = await github<{
		data?: {
			repository?: {
				object?: {
					entries?: EventTreeEntry[];
				} | null;
			} | null;
		};
		errors?: { message: string }[];
	}>(token, "/graphql", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			query: `query EventsSnapshot($owner: String!, $repo: String!, $expr: String!) {
				repository(owner: $owner, name: $repo) {
					object(expression: $expr) {
						... on Tree {
							entries {
								name
								type
								object {
									... on Blob { text }
								}
							}
						}
					}
				}
			}`,
			variables: {
				owner: OWNER,
				repo: REPO,
				expr: `${head}:${EVENTS_ROOT}`,
			},
		}),
	});
	if (result.errors?.length)
		throw new AppError(
			502,
			"GitHub couldn’t read the events folder. your draft is safe; please try again."
		);

	const entries = result.data?.repository?.object?.entries ?? [];
	const files = new Set<string>();
	const events: CalendarEvent[] = [];

	for (const entry of entries) {
		if (entry.type !== "blob" || !entry.name.endsWith(".json")) continue;
		const path = `${EVENTS_ROOT}/${entry.name}`;
		files.add(path);
		// Underscore-prefixed JSON files are templates, not calendar entries.
		if (entry.name.startsWith("_")) continue;
		if (typeof entry.object?.text !== "string") continue;
		let data: Record<string, unknown>;
		try {
			data = JSON.parse(entry.object.text);
		} catch {
			continue;
		}
		if (
			typeof data.name !== "string" ||
			!data.name.trim() ||
			typeof data.fromDate !== "string" ||
			!isValidDateString(data.fromDate) ||
			typeof data.toDate !== "string" ||
			!isValidDateString(data.toDate) ||
			typeof data.link !== "string" ||
			!isHttpUrl(data.link)
		)
			continue;
		events.push({
			slug: entry.name.slice(0, -5),
			name: data.name.trim(),
			fromDate: data.fromDate,
			toDate: data.toDate,
			link: data.link.trim(),
		});
	}

	events.sort(
		(a, b) =>
			b.fromDate.localeCompare(a.fromDate) ||
			b.toDate.localeCompare(a.toDate) ||
			a.name.localeCompare(b.name)
	);

	return { head, events, files };
}

export function validateEventInput(value: unknown): SaveEventInput {
	if (!value || typeof value !== "object") throw new AppError(400, "invalid event.");
	const input = value as SaveEventInput;
	if (
		typeof input.name !== "string" ||
		!input.name.trim() ||
		input.name.trim().length > 120 ||
		/[\0\r\n]/.test(input.name)
	)
		throw new AppError(400, "give the event a name (at most 120 characters).");
	if (typeof input.fromDate !== "string" || !isValidDateString(input.fromDate))
		throw new AppError(400, "choose a valid start date.");
	if (typeof input.toDate !== "string" || !isValidDateString(input.toDate))
		throw new AppError(400, "choose a valid end date.");
	if (input.toDate < input.fromDate)
		throw new AppError(400, "end date must be on or after the start date.");
	if (
		typeof input.link !== "string" ||
		!input.link.trim() ||
		input.link.trim().length > 2000 ||
		!isHttpUrl(input.link.trim())
	)
		throw new AppError(400, "use a valid http or https link for the event.");
	if (typeof input.slug !== "string" || !SLUG.test(input.slug) || input.slug.length > 80)
		throw new AppError(400, "use a lowercase filename slug (letters, numbers, and hyphens).");
	if (input.originalSlug !== undefined) {
		if (
			typeof input.originalSlug !== "string" ||
			!input.originalSlug ||
			input.originalSlug.startsWith("_") ||
			input.originalSlug.includes("/") ||
			input.originalSlug.includes("..") ||
			input.originalSlug.length > 120
		)
			throw new AppError(400, "invalid original event reference.");
	}
	if (typeof input.expectedHead !== "string" || !/^[a-f0-9]{40}$/.test(input.expectedHead))
		throw new AppError(400, "refresh your events before saving.");
	if (typeof input.requestId !== "string" || !/^[a-f0-9-]{36}$/.test(input.requestId))
		throw new AppError(400, "invalid save request. reload and try again.");
	return input;
}

export function buildEventChanges(
	input: SaveEventInput,
	snapshot: EventsSnapshot
): { additions: FileAddition[]; deletions: FileDeletion[] } {
	validateEventInput(input);
	const newPath = `${EVENTS_ROOT}/${input.slug}.json`;
	const oldPath = input.originalSlug ? `${EVENTS_ROOT}/${input.originalSlug}.json` : undefined;

	if (oldPath) {
		if (!snapshot.files.has(oldPath))
			throw new AppError(409, "that event no longer exists. the list has been refreshed.");
		if (newPath !== oldPath && snapshot.files.has(newPath))
			throw new AppError(409, "another event already uses that filename. choose a different slug.");
	} else if (snapshot.files.has(newPath)) {
		throw new AppError(
			409,
			"an event with that filename already exists. choose another slug or edit the existing one."
		);
	}

	const contents = toBase64(
		JSON.stringify(
			{
				name: input.name.trim(),
				fromDate: input.fromDate,
				toDate: input.toDate,
				link: input.link.trim(),
			},
			null,
			"\t"
		) + "\n"
	);

	return {
		additions: [{ path: newPath, contents }],
		deletions: oldPath && oldPath !== newPath ? [{ path: oldPath }] : [],
	};
}

export async function saveEvent(token: string, input: SaveEventInput) {
	validateEventInput(input);
	const snapshot = await getEventsSnapshot(token);
	const targetPath = `${EVENTS_ROOT}/${input.slug}.json`;
	if (snapshot.files.has(targetPath)) {
		const recovered = await recoverCommitByPath(token, targetPath, input.requestId);
		if (recovered) return { commit: recovered, recovered: true };
	}
	if (snapshot.head !== input.expectedHead)
		throw new AppError(
			409,
			"the repository changed. events have been refreshed; review and try again."
		);
	const { additions, deletions } = buildEventChanges(input, snapshot);
	const cleanName = input.name.trim().replace(/\s+/g, " ");
	const headline = input.originalSlug
		? `content(event): edit ${cleanName}`
		: `content(event): ${cleanName}`;
	const commit = await createCommit(
		token,
		snapshot.head,
		headline,
		`Chhotu-Publish-Id: ${input.requestId}`,
		additions,
		deletions
	);
	return { commit, recovered: false };
}
