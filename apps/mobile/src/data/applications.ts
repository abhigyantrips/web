export const applications = [
	{
		id: "whoami",
		title: "About Me",
		description: "A few facets of Abhigyan Trips.",
		path: "/whoami/",
	},
	{
		id: "notes",
		title: "Notes",
		description: "Blog essays, tinkering journal, discoveries, and things worth keeping.",
		path: "/notes/",
		pinned: "left",
	},
	{
		id: "weeknotes",
		title: "Calendar",
		description: "Weeknotes and attended events on a calendar.",
		path: "/weeknotes/",
		pinned: "right",
		url: "https://abhi.now/weeknotes",
	},
	{
		id: "projects",
		title: "Projects",
		description: "Things I’m building and experiments I’m working on.",
		path: "/projects/",
		pinned: "right",
		url: "https://abhi.now/projects",
	},
	{
		id: "snippets",
		title: "Snippets",
		description: "Small pieces of code and useful technical notes.",
		path: "/snippets/",
		pinned: "left",
		url: "https://abhi.now/snippets",
	},
	{
		id: "settings",
		title: "Settings",
		description: "Preferences for this site.",
		path: "/settings/",
	},
	{
		id: "colophon",
		title: "Colophon",
		description: "The artists and resources behind this site.",
		path: "/colophon/",
	},
] as const;

export type ApplicationId = (typeof applications)[number]["id"];

export interface LauncherItem {
	id: string;
	appId: ApplicationId;
	icon: ApplicationId | "blog" | "tinkering";
	accent: ApplicationId | "blog" | "tinkering";
	title: string;
	description: string;
	path: string;
	shortcut?: boolean;
}

export const launcherShortcuts = [
	{
		id: "blog",
		appId: "notes",
		icon: "blog",
		accent: "blog",
		title: "Blog",
		description: "Long-form essays and writing in Notes.",
		path: "/blog/",
		shortcut: true,
	},
	{
		id: "tinkering",
		appId: "notes",
		icon: "tinkering",
		accent: "tinkering",
		title: "Tinkering",
		description: "Tinkering journal, links, and discoveries in Notes.",
		path: "/tinkering/",
		shortcut: true,
	},
] as const satisfies readonly LauncherItem[];

export const launcherItems: readonly LauncherItem[] = applications.flatMap(
	(app): LauncherItem[] => {
		const item: LauncherItem = {
			id: app.id,
			appId: app.id,
			icon: app.id,
			accent: app.id,
			title: app.title,
			description: app.description,
			path: app.path,
		};
		return app.id === "notes" ? [item, ...launcherShortcuts] : [item];
	}
);
