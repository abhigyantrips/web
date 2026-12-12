export const applications = [
	{
		id: "whoami",
		description: "A few facets of Abhigyan Trips.",
		path: "/whoami/",
		title: "About Me",
		topLink: true,
	},
	{
		id: "notes",
		description: "Blog essays, tinkering journal, discoveries, and things worth keeping.",
		path: "/notes/",
		title: "Notes",
		topLink: true,
	},
	{
		id: "weeknotes",
		description: "Weeknotes and attended events on a calendar.",
		path: "/weeknotes/",
		title: "Calendar",
		topLink: true,
		url: "https://abhi.now/weeknotes",
	},
	{
		id: "projects",
		description: "Things I’m building and experiments I’m working on.",
		path: "/projects/",
		title: "Projects",
		topLink: true,
		url: "https://abhi.now/projects",
	},
	{
		id: "snippets",
		description: "Small pieces of code and useful technical notes.",
		path: "/snippets/",
		title: "Snippets",
		url: "https://abhi.now/snippets",
	},
	{
		id: "settings",
		description: "Preferences for this computer.",
		path: "/settings/",
		title: "Settings",
	},
	{
		id: "colophon",
		description: "The artists and resources behind this computer.",
		path: "/colophon/",
		title: "Colophon",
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
