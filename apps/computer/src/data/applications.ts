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
		description: "Weekly notes on work, life, and everything in between.",
		path: "/weeknotes/",
		title: "Weeknotes",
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
