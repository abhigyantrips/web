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
		title: "Weeknotes",
		description: "Weekly notes on work, life, and everything in between.",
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
