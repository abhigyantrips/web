import { readDraft, storeDraft } from "../lib/draft-store";
import {
	formatEventDateRange,
	isHttpUrl,
	isValidDateString,
	localDate,
	slugify,
} from "../lib/editor-utils";
import type { CalendarEvent } from "../lib/events";
import type { PublishedCommit } from "../lib/github";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("event-form");
const nameInput = $<HTMLInputElement>("event-name");
const fromInput = $<HTMLInputElement>("event-from");
const toInput = $<HTMLInputElement>("event-to");
const linkInput = $<HTMLInputElement>("event-link");
const slugInput = $<HTMLInputElement>("event-slug");
const slugPreview = $("slug-preview");
const saveButton = $<HTMLButtonElement>("save-event");
const saveLabel = $("save-label");
const errorBox = $("save-error");
const draftStatus = $("draft-status");
const status = $("connection-status");
const success = $("success");

const tabExisting = $<HTMLButtonElement>("tab-existing");
const tabEditor = $<HTMLButtonElement>("tab-editor");
const existingPanel = $("existing-panel");
const editorPanel = $("editor-panel");
const eventSearch = $<HTMLInputElement>("event-search");
const eventsList = $("events-list");
const eventsEmpty = $("events-empty");
const eventsError = $("events-error");
const refreshEventsBtn = $<HTMLButtonElement>("refresh-events");
const editBanner = $("edit-banner");
const editBannerText = $("edit-banner-text");
const editLiveLink = $<HTMLAnchorElement>("edit-live-link");

const DRAFT_KEY = "chhotu:event-draft:v1";
const EVENTS_KEY = "chhotu:events:v1";

let authenticated = false;
let busy = false;
let loadingList = false;
let head = "";
let events: CalendarEvent[] = [];
let editing: CalendarEvent | null = null;
let requestId: string = crypto.randomUUID();
let slugEdited = false;
let previousFromDate = "";

type EventDraft = {
	savedAt?: number;
	name: string;
	fromDate: string;
	toDate: string;
	link: string;
	slug: string;
	requestId: string;
	slugEdited: boolean;
};

function readLocal<T>(key: string): T | null {
	try {
		const value = localStorage.getItem(key);
		return value ? (JSON.parse(value) as T) : null;
	} catch {
		return null;
	}
}
function writeLocal(key: string, value: unknown) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
		return true;
	} catch {
		return false;
	}
}
function removeLocal(key: string) {
	try {
		localStorage.removeItem(key);
	} catch {
		/* Storage can be disabled. */
	}
}
function suggestedSlug(eventName: string, fromDate: string) {
	const base = slugify(eventName);
	if (!base) return "";
	if (!fromDate) return base;
	// Avoid duplicating the year/date if the event name already ends with it (e.g. "IndiaFOSS 2026").
	if (base.endsWith(fromDate) || base.endsWith(`-${fromDate.slice(0, 4)}`)) return base;
	return slugify(`${base}-${fromDate}`);
}
function draft(): EventDraft {
	return {
		savedAt: Date.now(),
		name: nameInput.value,
		fromDate: fromInput.value,
		toDate: toInput.value,
		link: linkInput.value,
		slug: slugInput.value,
		requestId,
		slugEdited,
	};
}
function hasMeaningfulDraft(value: EventDraft | null | undefined) {
	if (!value) return false;
	return Boolean(value.name?.trim() || value.link?.trim() || value.slug?.trim());
}
async function saveDraft() {
	if (editing) return;
	const value = draft();
	const localSaved = writeLocal(DRAFT_KEY, value);
	try {
		await storeDraft(value, "event");
		removeLocal(DRAFT_KEY);
		draftStatus.textContent = "draft saved on this device.";
	} catch {
		draftStatus.textContent = localSaved
			? "draft saved on this device."
			: "storage is unavailable — keep this page open.";
	}
}
async function clearSavedDraft() {
	removeLocal(DRAFT_KEY);
	try {
		await storeDraft(null, "event");
	} catch {
		showError(
			"saved or cleared, but device storage could not be cleared. an old draft may reappear."
		);
	}
}
function showError(message: string) {
	errorBox.textContent = message;
	errorBox.hidden = false;
}
function setPanel(mode: "existing" | "editor") {
	const showExisting = mode === "existing";
	existingPanel.hidden = !showExisting;
	editorPanel.hidden = showExisting;
	tabExisting.classList.toggle("active", showExisting);
	tabExisting.setAttribute("aria-selected", String(showExisting));
	tabEditor.classList.toggle("active", !showExisting);
	tabEditor.setAttribute("aria-selected", String(!showExisting));
}
function updateEditorChrome() {
	if (editing) {
		editBanner.hidden = false;
		editBannerText.textContent = `editing ${editing.slug}.json`;
		editLiveLink.href = editing.link;
		editLiveLink.hidden = !isHttpUrl(editing.link);
		tabEditor.textContent = `editing ${editing.name}`;
		$("clear-draft").textContent = "cancel edit";
		saveLabel.textContent = busy ? "saving…" : "save changes";
	} else {
		editBanner.hidden = true;
		tabEditor.textContent = "+ new event";
		$("clear-draft").textContent = "clear draft";
		saveLabel.textContent = busy ? "saving…" : "add event";
	}
	tabExisting.textContent = events.length ? `existing (${events.length})` : "existing";
}
function updateState() {
	saveButton.disabled = busy || !authenticated || !navigator.onLine || !head;
	refreshEventsBtn.disabled = loadingList || !authenticated || !navigator.onLine;
	$("sign-out").hidden = !authenticated;
	$("sign-in").hidden = authenticated;
	status.hidden = navigator.onLine;
	status.textContent = navigator.onLine ? "" : "offline. keep editing; save when you’re back.";
	updateEditorChrome();
}
function updateDetails() {
	slugPreview.textContent = slugInput.value || "indiewebclub-2026-10-17";
	if (fromInput.value && toInput.value && toInput.value < fromInput.value) {
		toInput.setCustomValidity("end date must be on or after the start date.");
	} else {
		toInput.setCustomValidity("");
	}
	if (linkInput.value.trim() && !isHttpUrl(linkInput.value.trim())) {
		linkInput.setCustomValidity("use an http:// or https:// link.");
	} else {
		linkInput.setCustomValidity("");
	}
}
function displayHost(url: string) {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}
function renderEventsList() {
	eventsList.replaceChildren();
	const query = eventSearch.value.trim().toLowerCase();
	const filtered = events.filter((item) => {
		if (!query) return true;
		return (
			item.name.toLowerCase().includes(query) ||
			item.slug.toLowerCase().includes(query) ||
			item.fromDate.includes(query) ||
			item.toDate.includes(query) ||
			item.link.toLowerCase().includes(query)
		);
	});

	if (!filtered.length) {
		eventsEmpty.hidden = false;
		if (loadingList) {
			eventsEmpty.textContent = "loading events…";
		} else if (!authenticated && !events.length) {
			eventsEmpty.replaceChildren(
				document.createTextNode("sign in with GitHub to view and edit existing calendar events. ")
			);
			const link = document.createElement("a");
			link.href = "/login?next=/events";
			link.textContent = "sign in →";
			eventsEmpty.append(link);
		} else if (events.length) {
			eventsEmpty.textContent = "no events match that search.";
		} else {
			eventsEmpty.textContent = "no events yet. add your first one!";
		}
		return;
	}

	eventsEmpty.hidden = true;
	const fragment = document.createDocumentFragment();
	for (const item of filtered) {
		const card = document.createElement("button");
		card.type = "button";
		card.className = "item-card";
		card.addEventListener("click", () => {
			void startEdit(item);
		});

		const top = document.createElement("div");
		top.className = "item-card-meta";
		const dateBadge = document.createElement("span");
		dateBadge.className = "inline-flex items-center gap-1.5";
		const calIcon = document.createElement("span");
		calIcon.className = "icon size-4";
		calIcon.style.setProperty("--icon-url", "url(/icons/calendar.svg)");
		calIcon.setAttribute("aria-hidden", "true");
		dateBadge.append(
			calIcon,
			document.createTextNode(formatEventDateRange(item.fromDate, item.toDate))
		);

		const slugMeta = document.createElement("span");
		slugMeta.textContent = `${item.slug}.json`;
		top.append(dateBadge, slugMeta);

		const title = document.createElement("p");
		title.className = "text-lg font-semibold";
		title.textContent = item.name;

		const bottom = document.createElement("div");
		bottom.className = "item-card-meta mt-0.5";
		const host = document.createElement("span");
		host.className = "truncate max-w-[75%]";
		host.textContent = displayHost(item.link);
		const cue = document.createElement("span");
		cue.className = "item-card-cue shrink-0";
		cue.textContent = "edit →";
		bottom.append(host, cue);

		card.append(top, title, bottom);
		fragment.append(card);
	}
	eventsList.append(fragment);
}
async function restoreSavedNewDraft() {
	let saved: EventDraft | null | undefined;
	try {
		saved = await readDraft<EventDraft>("event");
	} catch {
		/* Fall back to localStorage. */
	}
	const local = readLocal<EventDraft>(DRAFT_KEY);
	if (!saved || (local?.savedAt ?? 0) > (saved.savedAt ?? 0)) saved = local ?? saved;

	const today = localDate();
	nameInput.value = "";
	fromInput.value = today;
	toInput.value = today;
	previousFromDate = today;
	linkInput.value = "";
	slugInput.value = "";
	slugEdited = false;
	requestId = crypto.randomUUID();
	draftStatus.textContent = "shows up on abhi.computer & abhi.mobile calendars.";

	let hadDraft = false;
	if (saved && typeof saved.name === "string") {
		nameInput.value = saved.name;
		fromInput.value = isValidDateString(saved.fromDate) ? saved.fromDate : today;
		toInput.value = isValidDateString(saved.toDate) ? saved.toDate : fromInput.value;
		previousFromDate = fromInput.value;
		linkInput.value = saved.link ?? "";
		slugInput.value = saved.slug ?? "";
		if (typeof saved.requestId === "string" && /^[a-f0-9-]{36}$/.test(saved.requestId))
			requestId = saved.requestId;
		slugEdited = !!saved.slugEdited;
		hadDraft = hasMeaningfulDraft(saved);
		if (hadDraft) draftStatus.textContent = "picked up where you left off.";
	}
	updateDetails();
	return hadDraft;
}
async function startEdit(item: CalendarEvent) {
	if (!editing) await saveDraft();
	editing = item;
	nameInput.value = item.name;
	fromInput.value = item.fromDate;
	toInput.value = item.toDate;
	previousFromDate = item.fromDate;
	linkInput.value = item.link;
	slugInput.value = item.slug;
	slugEdited = true;
	requestId = crypto.randomUUID();
	errorBox.hidden = true;
	success.hidden = true;
	draftStatus.textContent = "editing existing event — click save changes to commit.";
	updateDetails();
	updateState();
	setPanel("editor");
	window.scrollTo({ top: 0, behavior: "smooth" });
}
async function exitEdit(target: "existing" | "editor") {
	editing = null;
	errorBox.hidden = true;
	await restoreSavedNewDraft();
	updateState();
	setPanel(target);
}
class RequestError extends Error {
	constructor(
		message: string,
		public status: number
	) {
		super(message);
	}
}
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
	const response = await fetch(path, {
		...init,
		credentials: "same-origin",
		cache: "no-store",
		signal: AbortSignal.timeout(60_000),
	});
	const data = await response.json();
	if (!response.ok)
		throw new RequestError(
			data.error ?? "something went wrong. please try again.",
			response.status
		);
	return data as T;
}
function sessionStatus() {
	const renew = () =>
		api<{ authenticated: boolean; configured: boolean }>("/api/session", { method: "POST" });
	return navigator.locks ? navigator.locks.request("chhotu:github-session", renew) : renew();
}
async function loadEvents() {
	loadingList = true;
	eventsError.hidden = true;
	updateState();
	if (!events.length) renderEventsList();
	try {
		const result = await api<{ head: string; events: CalendarEvent[] }>("/api/events");
		events = result.events;
		head = result.head;
		writeLocal(EVENTS_KEY, events);
	} finally {
		loadingList = false;
		renderEventsList();
		updateState();
	}
}
async function connect() {
	if (!navigator.onLine) {
		renderEventsList();
		updateState();
		return;
	}
	try {
		const session = await sessionStatus();
		authenticated = session.authenticated;
		if (authenticated) await loadEvents();
		else renderEventsList();
	} catch (error) {
		head = "";
		if (error instanceof RequestError && error.status === 401) authenticated = false;
		const message =
			error instanceof Error ? error.message : "couldn’t connect. your draft is safe.";
		showError(message);
		eventsError.textContent = message;
		eventsError.hidden = false;
		renderEventsList();
	}
	updateState();
}
function changed() {
	requestId = crypto.randomUUID();
	errorBox.hidden = true;
	success.hidden = true;
	updateDetails();
	if (editing) draftStatus.textContent = "unsaved edits — click save changes to commit.";
	else void saveDraft();
}

const cachedEvents = readLocal<CalendarEvent[]>(EVENTS_KEY);
if (Array.isArray(cachedEvents))
	events = cachedEvents.filter(
		(e) =>
			e &&
			typeof e.slug === "string" &&
			typeof e.name === "string" &&
			typeof e.fromDate === "string" &&
			typeof e.toDate === "string" &&
			typeof e.link === "string"
	);

async function initialize() {
	form.inert = true;
	const hadDraft = await restoreSavedNewDraft();
	renderEventsList();
	updateState();
	const forceNew = new URLSearchParams(location.search).has("new");
	setPanel(hadDraft || forceNew ? "editor" : "existing");
	form.inert = false;
	void connect();
}
void initialize();

tabExisting.addEventListener("click", () => setPanel("existing"));
tabEditor.addEventListener("click", () => setPanel("editor"));
eventSearch.addEventListener("input", () => renderEventsList());
refreshEventsBtn.addEventListener("click", () => {
	eventsError.hidden = true;
	void connect();
});
$("cancel-edit-top").addEventListener("click", () => {
	void exitEdit("existing");
});
nameInput.addEventListener("input", () => {
	if (!slugEdited && !editing) {
		slugInput.value = suggestedSlug(nameInput.value, fromInput.value);
	}
});
fromInput.addEventListener("input", () => {
	if (!toInput.value || toInput.value === previousFromDate || toInput.value < fromInput.value) {
		toInput.value = fromInput.value;
	}
	previousFromDate = fromInput.value;
	if (!slugEdited && !editing) {
		slugInput.value = suggestedSlug(nameInput.value, fromInput.value);
	}
});
slugInput.addEventListener("input", () => {
	slugEdited = true;
});
$("use-today").addEventListener("click", () => {
	const today = localDate();
	if (!toInput.value || toInput.value === previousFromDate || toInput.value < today) {
		toInput.value = today;
	}
	fromInput.value = today;
	previousFromDate = today;
	if (!slugEdited && !editing) {
		slugInput.value = suggestedSlug(nameInput.value, today);
	}
	changed();
});
form.addEventListener("input", () => changed());
form.addEventListener("change", () => changed());

form.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (busy || !authenticated || !head || !navigator.onLine) return;
	updateDetails();
	if (!form.reportValidity()) return;

	const wasEditing = editing;
	const fromDate = fromInput.value;
	const payload: Record<string, unknown> = {
		name: nameInput.value.trim(),
		fromDate,
		toDate: toInput.value,
		link: linkInput.value.trim(),
		slug: slugInput.value.trim(),
		expectedHead: head,
		requestId,
		...(wasEditing ? { originalSlug: wasEditing.slug } : {}),
	};

	busy = true;
	form.inert = true;
	form.setAttribute("aria-busy", "true");
	updateState();
	errorBox.hidden = true;
	try {
		if (!wasEditing) await saveDraft();
		const session = await sessionStatus();
		if (!session.authenticated)
			throw new RequestError(
				"sign in with GitHub to save events. your draft is saved on this device.",
				401
			);
		const result = await api<{ commit: PublishedCommit; recovered: boolean }>("/api/events", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
		const verified = !!result.commit.signature?.isValid;
		success.replaceChildren(
			document.createTextNode(
				verified
					? wasEditing
						? "event updated. ✓ verified commit. "
						: "event added. ✓ verified commit. "
					: wasEditing
						? "updated. check the commit’s signature on GitHub. "
						: "added. check the commit’s signature on GitHub. "
			)
		);
		const commitLink = document.createElement("a");
		commitLink.href = result.commit.url;
		commitLink.textContent = "view commit ↗";
		commitLink.target = "_blank";
		commitLink.rel = "noopener noreferrer";
		success.append(commitLink);

		const month = fromDate.slice(0, 7);
		const computerLink = document.createElement("a");
		computerLink.href = `https://abhi.computer/weeknotes/#month=${month}`;
		computerLink.textContent = "abhi.computer ↗";
		computerLink.target = "_blank";
		computerLink.rel = "noopener noreferrer";
		computerLink.className = "ml-3";
		success.append(computerLink);

		const mobileLink = document.createElement("a");
		mobileLink.href = `https://abhi.mobile/weeknotes/#month=${month}`;
		mobileLink.textContent = "abhi.mobile ↗";
		mobileLink.target = "_blank";
		mobileLink.rel = "noopener noreferrer";
		mobileLink.className = "ml-3";
		success.append(mobileLink);

		const note = document.createElement("p");
		note.className = "mt-2 text-sm";
		note.textContent = "it’ll appear on abhi.computer & abhi.mobile after deployment finishes.";
		success.append(note);
		success.hidden = false;

		if (wasEditing) {
			editing = null;
			await restoreSavedNewDraft();
		} else {
			await clearSavedDraft();
			const today = localDate();
			nameInput.value = "";
			fromInput.value = today;
			toInput.value = today;
			previousFromDate = today;
			linkInput.value = "";
			slugInput.value = "";
			slugEdited = false;
			requestId = crypto.randomUUID();
			updateDetails();
			draftStatus.textContent = "shows up on abhi.computer & abhi.mobile calendars.";
		}
		setPanel("existing");
		try {
			await loadEvents();
		} catch {
			head = "";
		}
		success.scrollIntoView({ behavior: "smooth", block: "nearest" });
	} catch (error) {
		if (error instanceof RequestError) {
			showError(error.message);
			if (error.status === 401) authenticated = false;
			if (error.status === 409) {
				try {
					await loadEvents();
				} catch {
					head = "";
				}
			}
		} else {
			showError(
				"couldn’t confirm the save. retry without changing anything to check for the original commit."
			);
		}
	} finally {
		busy = false;
		form.inert = false;
		form.removeAttribute("aria-busy");
		updateState();
	}
});

$("clear-draft").addEventListener("click", () => {
	if (editing) {
		void exitEdit("existing");
		return;
	}
	const dialog = $<HTMLDialogElement>("clear-dialog");
	dialog.returnValue = "cancel";
	dialog.showModal();
});
$("clear-dialog").addEventListener("close", async () => {
	if ($<HTMLDialogElement>("clear-dialog").returnValue !== "clear") return;
	await clearSavedDraft();
	const today = localDate();
	nameInput.value = "";
	fromInput.value = today;
	toInput.value = today;
	previousFromDate = today;
	linkInput.value = "";
	slugInput.value = "";
	slugEdited = false;
	requestId = crypto.randomUUID();
	errorBox.hidden = true;
	success.hidden = true;
	updateDetails();
	draftStatus.textContent = "a fresh event.";
	nameInput.focus();
});
$("sign-out").addEventListener("click", async () => {
	if (busy) return;
	if (!editing) await saveDraft();
	try {
		await api("/auth/logout", { method: "POST" });
		authenticated = false;
		head = "";
		updateState();
		location.href = "/";
	} catch {
		showError("couldn’t sign out. check your connection and try again.");
	}
});
window.addEventListener("online", () => {
	void connect();
});
window.addEventListener("offline", updateState);
window.addEventListener("pagehide", () => {
	if (!editing && (nameInput.value || linkInput.value || slugInput.value)) void saveDraft();
});
document.addEventListener("visibilitychange", () => {
	if (
		document.visibilityState === "hidden" &&
		!editing &&
		(nameInput.value || linkInput.value || slugInput.value)
	)
		void saveDraft();
});
window.addEventListener("beforeunload", (event) => {
	if (busy) event.preventDefault();
});
