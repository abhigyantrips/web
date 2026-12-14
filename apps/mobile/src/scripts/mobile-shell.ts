import { applications } from "@/data/applications";
import { normalizeSearch, searchEntries, type SearchEntry } from "@abhi/reader/search";
import type {
	TransitionBeforePreparationEvent,
	TransitionBeforeSwapEvent,
} from "astro:transitions/client";

const themeKey = "abhi-mobile-theme";
const analyticsKey = "annu.disabled";
const preferencesChangedEvent = "abhi.mobile:preferences-changed";

let launcherOpen = false;
let launcherVersion = 0;
let launcherAnimation: Animation | undefined;
let indexPromise: Promise<SearchEntry[]> | undefined;
let searchQueryVersion = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

function analyticsDisabled() {
	try {
		return localStorage.getItem(analyticsKey) === "true";
	} catch {
		return true;
	}
}

function setAnalyticsDisabled(disabled: boolean) {
	localStorage.setItem(analyticsKey, String(disabled));
	window.dispatchEvent(new Event(preferencesChangedEvent));
}

function applyTheme(theme: "light" | "dark") {
	document.documentElement.dataset.theme = theme;
	document.documentElement.classList.toggle("dark", theme === "dark");
	try {
		localStorage.setItem(themeKey, theme);
	} catch {}
	window.dispatchEvent(new Event(preferencesChangedEvent));
}

function syncControls() {
	const dark = document.documentElement.dataset.theme === "dark";
	const analyticsOn = !analyticsDisabled();
	const fullscreen = Boolean(document.fullscreenElement);

	for (const button of document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]")) {
		button.setAttribute("aria-pressed", String(dark));
		const state = button.querySelector("[data-control-state]");
		if (state) state.textContent = dark ? "On" : "Off";
	}
	for (const button of document.querySelectorAll<HTMLButtonElement>("[data-analytics-toggle]")) {
		button.setAttribute("aria-pressed", String(analyticsOn));
		const state = button.querySelector("[data-control-state]");
		if (state) state.textContent = analyticsOn ? "On" : "Off";
	}
	for (const button of document.querySelectorAll<HTMLButtonElement>("[data-fullscreen-toggle]")) {
		button.disabled = !document.fullscreenEnabled;
		button.setAttribute("aria-pressed", String(fullscreen));
		const state = button.querySelector("[data-control-state]");
		if (state)
			state.textContent = !document.fullscreenEnabled ? "Unavailable" : fullscreen ? "On" : "Off";
	}
}

function syncDockActiveState() {
	const activeApp = document.body.dataset.app;
	for (const link of document.querySelectorAll<HTMLAnchorElement>("[data-dock-app]")) {
		if (link.dataset.dockApp === activeApp) link.setAttribute("aria-current", "page");
		else link.removeAttribute("aria-current");
	}
	const toggle = document.querySelector<HTMLElement>("#launcher-toggle");
	toggle?.setAttribute("aria-expanded", String(launcherOpen));
}

function updateClock() {
	const now = new Date();
	const timeStr = now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	const dateStr = now.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
	const iso = now.toISOString();

	for (const el of document.querySelectorAll<HTMLTimeElement>("[data-clock]")) {
		el.dateTime = iso;
	}
	for (const el of document.querySelectorAll<HTMLElement>("[data-clock-time]")) {
		el.textContent = timeStr;
	}
	for (const el of document.querySelectorAll<HTMLElement>("[data-clock-date]")) {
		el.textContent = dateStr;
	}
}

async function setLauncher(open: boolean, instant = false) {
	const launcher = document.querySelector<HTMLDialogElement>("#launcher");
	const toggle = document.querySelector<HTMLElement>("#launcher-toggle");
	if (!launcher || launcherOpen === open) return;

	launcherOpen = open;
	const version = ++launcherVersion;
	toggle?.setAttribute("aria-expanded", String(open));

	const reduceMotion = instant || matchMedia("(prefers-reduced-motion: reduce)").matches;
	launcherAnimation?.cancel();
	launcherAnimation = undefined;

	if (open) {
		launcher.hidden = false;
		if (!launcher.open) launcher.show();
		if (!reduceMotion) {
			launcherAnimation = launcher.animate(
				[
					{ opacity: 0, transform: "translateY(14px) scale(0.985)" },
					{ opacity: 1, transform: "none" },
				],
				{ duration: 170, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "both" }
			);
			try {
				await launcherAnimation.finished;
			} catch {
				return;
			}
			if (version === launcherVersion) {
				launcherAnimation.cancel();
				launcherAnimation = undefined;
			}
		}
	} else {
		if (!reduceMotion && launcher.open) {
			launcherAnimation = launcher.animate(
				[
					{ opacity: 1, transform: "none" },
					{ opacity: 0, transform: "translateY(10px) scale(0.985)" },
				],
				{ duration: 120, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "both" }
			);
			try {
				await launcherAnimation.finished;
			} catch {
				return;
			}
			if (version !== launcherVersion) return;
			launcherAnimation.cancel();
			launcherAnimation = undefined;
		}
		if (version !== launcherVersion) return;
		if (launcher.open) launcher.close();
		launcher.hidden = true;
	}
}

function loadSearchIndex() {
	return (indexPromise ??= fetch("/search-index.json")
		.then(async (response) => {
			if (!response.ok) throw new Error("Search index unavailable");
			return (await response.json()) as SearchEntry[];
		})
		.catch((error) => {
			indexPromise = undefined;
			throw error;
		}));
}

async function runLauncherSearch(version: number) {
	const search = document.querySelector<HTMLInputElement>("#app-search");
	const resultSection = document.querySelector<HTMLElement>("#post-results");
	const resultList = document.querySelector<HTMLElement>("#search-results");
	const status = document.querySelector<HTMLElement>("#search-status");
	const retry = document.querySelector<HTMLButtonElement>("#search-retry");
	if (!search || !resultSection || !resultList || !status || !retry) return;

	const query = search.value.trim();
	const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
	let appMatches = 0;
	document.querySelectorAll<HTMLAnchorElement>("#launcher [data-search]").forEach((tile) => {
		tile.hidden = !terms.every((term) => normalizeSearch(tile.dataset.search!).includes(term));
		if (!tile.hidden) appMatches++;
	});

	resultSection.hidden = !query;
	resultList.replaceChildren();
	retry.hidden = true;
	if (!query) {
		status.textContent = "";
		return;
	}

	status.textContent = "Searching posts…";
	try {
		const entries = await loadSearchIndex();
		if (version !== searchQueryVersion) return;
		const postEntries = entries.filter((entry) => new Date(entry.date).getTime() > 0);
		const matches = searchEntries(postEntries, query);
		status.textContent = matches.length
			? `${matches.length} ${matches.length === 1 ? "post" : "posts"}${matches.length > 50 ? " · Showing the first 50" : ""}`
			: appMatches
				? "No matching posts."
				: "No results found.";
		for (const entry of matches.slice(0, 50)) {
			const anchor = document.createElement("a");
			anchor.className = "search-result";
			anchor.href = entry.url;
			const noteSubtab =
				entry.app === "notes" ? (entry.url.startsWith("/blog/") ? "blog" : "tinkering") : null;
			anchor.dataset.appAccent = noteSubtab ?? entry.app;
			const meta = document.createElement("span");
			meta.className = "flex items-center gap-2 text-xs text-neutral-600";
			const app = applications.find((item) => item.id === entry.app);
			const appLabel = document.createElement("span");
			appLabel.className = "search-result-app";
			appLabel.textContent = noteSubtab
				? `${app?.title ?? "Notes"} · ${noteSubtab === "blog" ? "Blog" : "Tinkering"}`
				: (app?.title ?? entry.app);
			const dateLabel = document.createElement("span");
			dateLabel.textContent = `· ${new Date(entry.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
			meta.append(appLabel, dateLabel);
			const title = document.createElement("span");
			title.className = "font-medium";
			title.textContent = entry.title;
			anchor.append(meta, title);
			resultList.append(anchor);
		}
	} catch {
		if (version !== searchQueryVersion) return;
		status.textContent = "Couldn’t load post search. Try again.";
		retry.hidden = false;
	}
}

function bindLauncherSearch() {
	const search = document.querySelector<HTMLInputElement>("#app-search");
	const retry = document.querySelector<HTMLButtonElement>("#search-retry");
	if (!search || search.dataset.bound) return;
	search.dataset.bound = "true";

	search.addEventListener("input", () => {
		clearTimeout(searchTimer);
		const version = ++searchQueryVersion;
		searchTimer = setTimeout(() => void runLauncherSearch(version), 120);
	});
	retry?.addEventListener("click", () => void runLauncherSearch(++searchQueryVersion));
	search.addEventListener("keydown", async (event) => {
		if (event.key !== "Enter" || event.isComposing) return;
		event.preventDefault();
		const terms = normalizeSearch(search.value.trim()).split(/\s+/).filter(Boolean);
		const matchingApps = Array.from(
			document.querySelectorAll<HTMLAnchorElement>("#launcher [data-search]")
		).filter((tile) =>
			terms.every((term) => normalizeSearch(tile.dataset.search ?? "").includes(term))
		);
		const visibleApp =
			matchingApps.find((tile) =>
				terms.every((term) => normalizeSearch(tile.dataset.searchTitle ?? "").includes(term))
			) ?? matchingApps[0];
		if (visibleApp) {
			visibleApp.click();
			return;
		}
		clearTimeout(searchTimer);
		const version = ++searchQueryVersion;
		await runLauncherSearch(version);
		if (version === searchQueryVersion) {
			document.querySelector<HTMLAnchorElement>("#search-results a")?.click();
		}
	});
}

function bindPopoverState() {
	const panel = document.querySelector<HTMLElement>("#control-panel");
	const trigger = document.querySelector<HTMLButtonElement>("#control-panel-toggle");
	if (!panel || !trigger || panel.dataset.popoverBound) return;
	panel.dataset.popoverBound = "true";
	panel.addEventListener("toggle", () => {
		trigger.setAttribute("aria-expanded", String(panel.matches(":popover-open")));
	});
}

let initialized = false;
let clockTimer: ReturnType<typeof setInterval> | undefined;

function bindShellOnce() {
	if (initialized) return;
	initialized = true;

	document.addEventListener(
		"click",
		async (event) => {
			if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return;
			const target = event.target instanceof Element ? event.target : null;
			if (!target) return;

			if (target.closest("#launcher-toggle")) {
				event.preventDefault();
				void setLauncher(!launcherOpen);
				return;
			}

			if (target.closest(".status-brand") && launcherOpen) {
				if (location.pathname === "/") event.preventDefault();
				void setLauncher(false);
				return;
			}

			if (target.closest("[data-dock-app], #launcher a") && launcherOpen) {
				void setLauncher(false);
			}

			const themeBtn = target.closest<HTMLButtonElement>("[data-theme-toggle]");
			if (themeBtn) {
				const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
				applyTheme(next);
				return;
			}

			const analyticsBtn = target.closest<HTMLButtonElement>("[data-analytics-toggle]");
			if (analyticsBtn) {
				const status = document.querySelector<HTMLElement>("[data-control-status]");
				if (status) status.textContent = "";
				try {
					setAnalyticsDisabled(!analyticsDisabled());
				} catch {
					if (status) status.textContent = "Couldn’t save the analytics preference.";
				}
				return;
			}

			const fsBtn = target.closest<HTMLButtonElement>("[data-fullscreen-toggle]");
			if (fsBtn && !fsBtn.disabled) {
				const status = document.querySelector<HTMLElement>("[data-control-status]");
				if (status) status.textContent = "";
				fsBtn.disabled = true;
				try {
					if (document.fullscreenElement) await document.exitFullscreen();
					else await document.documentElement.requestFullscreen();
				} catch {
					if (status) status.textContent = "Couldn’t change fullscreen. Try again.";
				} finally {
					syncControls();
				}
			}
		},
		{ capture: true }
	);

	document.addEventListener("keydown", (event) => {
		if (
			event.key === "Escape" &&
			launcherOpen &&
			!document.querySelector("#control-panel")?.matches(":popover-open")
		) {
			event.preventDefault();
			void setLauncher(false);
		}
	});

	document.addEventListener("astro:before-preparation", (event) => {
		if (launcherOpen) void setLauncher(false, true);
		const preparation = event as TransitionBeforePreparationEvent;
		const load = preparation.loader;
		preparation.loader = async () => {
			await load();
			const redirectTarget =
				preparation.newDocument
					?.querySelector<HTMLMetaElement>('meta[name="abhi-redirect"]')
					?.getAttribute("content") ?? null;
			if (redirectTarget) {
				const redirected = new URL(redirectTarget, preparation.to.origin);
				if (redirected.origin === preparation.to.origin) {
					redirected.search = preparation.to.search;
					redirected.hash = preparation.to.hash;
					preparation.to = redirected;
					await load();
				}
			}
		};
	});

	window.addEventListener(preferencesChangedEvent, syncControls);
	window.addEventListener("storage", (event) => {
		if (event.key === analyticsKey || event.key === themeKey || event.key === null) {
			try {
				const saved = localStorage.getItem(themeKey);
				if (saved === "dark" || saved === "light") {
					document.documentElement.dataset.theme = saved;
					document.documentElement.classList.toggle("dark", saved === "dark");
				}
			} catch {}
			syncControls();
		}
	});
	document.addEventListener("fullscreenchange", syncControls);

	document.addEventListener("astro:before-swap", (event) => {
		const incoming = (event as TransitionBeforeSwapEvent).newDocument;
		const theme = document.documentElement.dataset.theme ?? "light";
		incoming.documentElement.dataset.theme = theme;
		incoming.documentElement.classList.toggle("dark", theme === "dark");
	});

	document.addEventListener("astro:page-load", () => {
		bindPopoverState();
		bindLauncherSearch();
		syncDockActiveState();
		syncControls();
		updateClock();
	});

	clockTimer = setInterval(updateClock, 1000);
	window.addEventListener("beforeunload", () => {
		if (clockTimer) clearInterval(clockTimer);
	});
}

bindShellOnce();
bindPopoverState();
bindLauncherSearch();
syncDockActiveState();
syncControls();
updateClock();
