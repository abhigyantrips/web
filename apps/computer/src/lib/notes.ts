import { isPublished } from "@abhi/reader/publication";
import { formatReadingTime } from "@abhi/reader/utils";
import { getCollection, type CollectionEntry } from "astro:content";

export interface NotesSidebarItem {
	id: string;
	title: string;
	date: Date;
	href: string;
	excerpt: string;
	readingTime: string;
}

export interface NotesMonthGroup {
	key: string;
	label: string;
	items: NotesSidebarItem[];
}

export type LatestTinkeringEntry =
	| { kind: "thing"; href: string; entry: CollectionEntry<"things"> }
	| { kind: "link"; href: string; entry: CollectionEntry<"links"> };

export function toPlainExcerpt(body: string | undefined, fallback = "", maxLen = 140) {
	const cleaned = (body ?? "")
		.replace(/```[\s\S]*?```/g, "")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/[#>*_~\n]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const source = cleaned || fallback;
	return source.length > maxLen ? `${source.slice(0, maxLen - 3).trim()}…` : source;
}

function hostOf(url: string) {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return "";
	}
}

export async function getBlogSidebarItems(): Promise<NotesSidebarItem[]> {
	const posts = await getCollection("blog", isPublished);
	return posts
		.map((post) => ({
			id: post.id,
			title: post.data.title,
			date: post.data.date,
			href: `/blog/${post.id}/`,
			excerpt: post.data.description || toPlainExcerpt(post.body),
			readingTime: formatReadingTime(post.body ?? ""),
		}))
		.sort((a, b) => b.date.getTime() - a.date.getTime());
}

export async function getTinkeringSidebarItems(): Promise<NotesSidebarItem[]> {
	const [things, links] = await Promise.all([
		getCollection("things", isPublished),
		getCollection("links"),
	]);
	return [
		...things.map((thing) => ({
			id: thing.id,
			title: thing.data.title,
			date: thing.data.date,
			href: `/tinkering/${thing.id}/`,
			excerpt: thing.data.description || toPlainExcerpt(thing.body),
			readingTime: formatReadingTime(thing.body ?? ""),
		})),
		...links.map((link) => ({
			id: link.id,
			title: link.data.link.title,
			date: link.data.date,
			href: `/tinkering/${link.id}/`,
			excerpt: toPlainExcerpt(link.body, hostOf(link.data.link.url)),
			readingTime: formatReadingTime(link.body ?? ""),
		})),
	].sort((a, b) => b.date.getTime() - a.date.getTime());
}

export function groupNotesByMonth(items: NotesSidebarItem[]): NotesMonthGroup[] {
	const groups: NotesMonthGroup[] = [];
	for (const item of items) {
		const key = `${item.date.getFullYear()}-${String(item.date.getMonth() + 1).padStart(2, "0")}`;
		const label = item.date.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
		let group = groups[groups.length - 1];
		if (!group || group.key !== key) {
			group = { key, label, items: [] };
			groups.push(group);
		}
		group.items.push(item);
	}
	return groups;
}

export async function getLatestBlogEntry(): Promise<CollectionEntry<"blog"> | null> {
	const posts = await getCollection("blog", isPublished);
	posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
	return posts[0] ?? null;
}

export async function getLatestTinkeringEntry(): Promise<LatestTinkeringEntry | null> {
	const [things, links] = await Promise.all([
		getCollection("things", isPublished),
		getCollection("links"),
	]);
	const all: LatestTinkeringEntry[] = [
		...things.map((entry) => ({
			kind: "thing" as const,
			href: `/tinkering/${entry.id}/`,
			entry,
		})),
		...links.map((entry) => ({
			kind: "link" as const,
			href: `/tinkering/${entry.id}/`,
			entry,
		})),
	].sort((a, b) => b.entry.data.date.getTime() - a.entry.data.date.getTime());
	return all[0] ?? null;
}
