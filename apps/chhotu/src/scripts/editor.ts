import DOMPurify from "dompurify";
import { marked } from "marked";
import { OWNER, REPO } from "../lib/config";
import { readDraft, storeDraft } from "../lib/draft-store";
import { epochFromLocal, localDateTime, slugify } from "../lib/editor-utils";
import type {
	Collection,
	ExistingSnippet,
	PublishAttachmentInput,
	PublishedCommit,
} from "../lib/github";
import { MAX_ATTACHMENTS, MAX_IMAGE_BYTES, MAX_TOTAL_IMAGE_BYTES } from "../lib/publish-limits";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("snippet-form");
const collection = $<HTMLSelectElement>("collection");
const body = $<HTMLTextAreaElement>("body");
const datetime = $<HTMLInputElement>("datetime");
const newFields = $<HTMLFieldSetElement>("new-collection");
const name = $<HTMLInputElement>("collection-name");
const permalink = $<HTMLInputElement>("collection-permalink");
const description = $<HTMLTextAreaElement>("collection-description-input");
const photoInput = $<HTMLInputElement>("photo");
const attachmentsList = $("attachments-list");
const attachmentsCount = $("attachments-count");
const publish = $<HTMLButtonElement>("publish");
const preview = $("preview");
const errorBox = $("publish-error");
const draftStatus = $("draft-status");
const status = $("connection-status");
const success = $("success");

const tabExisting = $<HTMLButtonElement>("tab-existing");
const tabEditor = $<HTMLButtonElement>("tab-editor");
const existingPanel = $("existing-panel");
const editorPanel = $("editor-panel");
const snippetSearch = $<HTMLInputElement>("snippet-search");
const collectionFilters = $("collection-filters");
const snippetsList = $("snippets-list");
const snippetsEmpty = $("snippets-empty");
const snippetsError = $("snippets-error");
const refreshSnippetsBtn = $<HTMLButtonElement>("refresh-snippets");
const editBanner = $("edit-banner");
const editBannerText = $("edit-banner-text");
const editLiveLink = $<HTMLAnchorElement>("edit-live-link");

const DRAFT_KEY = "chhotu:snippet-draft:v1";
const COLLECTIONS_KEY = "chhotu:collections:v1";
const SNIPPETS_KEY = "chhotu:snippets:v1";

type EditorAttachment = {
	id: string;
	file?: File;
	existingFile?: string;
	previewUrl: string;
	name: string;
	alt: string;
	orientation: "portrait" | "landscape";
};

let authenticated = false;
let busy = false;
let loadingList = false;
let head = "";
let collections: Collection[] = [];
let snippets: ExistingSnippet[] = [];
let selectedFilter = "all";
let editing: ExistingSnippet | null = null;
let attachments: EditorAttachment[] = [];
let requestId: string = crypto.randomUUID();
let slugEdited = false;
let previousCollection = "";

type DraftAttachment = {
	file: File;
	alt: string;
};

type Draft = {
	selectedCollection?: Collection;
	savedAt?: number;
	attachments?: DraftAttachment[];
	image?: File | null;
	imageAlt?: string;
	collection: string;
	body: string;
	datetime: string;
	name: string;
	permalink: string;
	description: string;
	requestId: string;
	slugEdited: boolean;
};

function clearAttachments() {
	for (const item of attachments) {
		if (item.file && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
	}
	attachments = [];
}

function updateBodyRequirement() {
	const hasMedia = attachments.length > 0;
	body.required = !hasMedia;
	body.placeholder = hasMedia ? "an optional Markdown caption…" : "what’s on your mind?";
	$("body-label").textContent = hasMedia ? "caption (optional)" : "what?";
}

function renderAttachments() {
	attachmentsCount.textContent = attachments.length
		? `(${attachments.length} of ${MAX_ATTACHMENTS})`
		: `(optional · up to ${MAX_ATTACHMENTS})`;
	photoInput.disabled = attachments.length >= MAX_ATTACHMENTS;
	attachmentsList.replaceChildren();
	const fragment = document.createDocumentFragment();
	attachments.forEach((item, index) => {
		const card = document.createElement("div");
		card.className = "attachment-card";

		const header = document.createElement("div");
		header.className = "attachment-header";

		const thumb = document.createElement("img");
		thumb.className = "attachment-thumb";
		thumb.src = item.previewUrl;
		thumb.alt = item.alt;
		thumb.addEventListener(
			"load",
			() => {
				if (thumb.naturalWidth && thumb.naturalHeight) {
					item.orientation = thumb.naturalWidth > thumb.naturalHeight ? "landscape" : "portrait";
					if (!preview.hidden) renderPreview();
				}
			},
			{ once: true }
		);

		const meta = document.createElement("span");
		meta.className = "attachment-meta";
		meta.textContent = item.existingFile ? `current: ${item.name}` : item.name;
		meta.title = item.name;

		const actions = document.createElement("div");
		actions.className = "attachment-actions";

		const upBtn = document.createElement("button");
		upBtn.type = "button";
		upBtn.className = "attachment-btn";
		upBtn.textContent = "↑";
		upBtn.ariaLabel = `move photo ${index + 1} up`;
		upBtn.disabled = index === 0;
		upBtn.addEventListener("click", () => {
			if (index === 0) return;
			[attachments[index - 1], attachments[index]] = [attachments[index], attachments[index - 1]];
			renderAttachments();
			changed();
		});

		const downBtn = document.createElement("button");
		downBtn.type = "button";
		downBtn.className = "attachment-btn";
		downBtn.textContent = "↓";
		downBtn.ariaLabel = `move photo ${index + 1} down`;
		downBtn.disabled = index === attachments.length - 1;
		downBtn.addEventListener("click", () => {
			if (index >= attachments.length - 1) return;
			[attachments[index + 1], attachments[index]] = [attachments[index], attachments[index + 1]];
			renderAttachments();
			changed();
		});

		const removeBtn = document.createElement("button");
		removeBtn.type = "button";
		removeBtn.className = "attachment-btn";
		removeBtn.textContent = "remove";
		removeBtn.ariaLabel = `remove photo ${index + 1}`;
		removeBtn.addEventListener("click", () => {
			if (item.file && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
			attachments.splice(index, 1);
			renderAttachments();
			changed();
		});

		actions.append(upBtn, downBtn, removeBtn);
		header.append(thumb, meta, actions);

		const altLabel = document.createElement("label");
		const altId = `attachment-alt-${item.id}`;
		altLabel.htmlFor = altId;
		altLabel.className = "field-label";
		altLabel.textContent =
			`image description ${attachments.length > 1 ? `#${index + 1}` : ""}`.trim();

		const altInput = document.createElement("textarea");
		altInput.id = altId;
		altInput.className = "field";
		altInput.rows = 2;
		altInput.maxLength = 4000;
		altInput.required = true;
		altInput.placeholder = "describe what’s in the photo for someone who can’t see it.";
		altInput.value = item.alt;
		altInput.addEventListener("input", () => {
			item.alt = altInput.value;
			thumb.alt = item.alt;
			changed();
		});

		card.append(header, altLabel, altInput);
		fragment.append(card);
	});
	attachmentsList.append(fragment);
	updateBodyRequirement();
	if (!preview.hidden) renderPreview();
}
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
function draft(): Draft {
	return {
		selectedCollection: collections.find((c) => c.folder === collection.value),
		savedAt: Date.now(),
		attachments: attachments
			.filter((item): item is EditorAttachment & { file: File } => item.file instanceof Blob)
			.map((item) => ({ file: item.file, alt: item.alt })),
		collection: collection.value,
		body: body.value,
		datetime: datetime.value,
		name: name.value,
		permalink: permalink.value,
		description: description.value,
		requestId,
		slugEdited,
	};
}
function hasMeaningfulDraft(value: Draft | null | undefined) {
	if (!value) return false;
	return Boolean(
		value.body?.trim() ||
		value.name?.trim() ||
		value.description?.trim() ||
		value.imageAlt?.trim() ||
		value.image instanceof Blob ||
		(Array.isArray(value.attachments) && value.attachments.length > 0)
	);
}
async function saveDraft() {
	if (editing) return;
	const value = draft();
	// Text-only fallback also migrates the original localStorage drafts.
	const hasFiles = (value.attachments?.length ?? 0) > 0;
	const localSaved = !hasFiles && writeLocal(DRAFT_KEY, value);
	try {
		await storeDraft(value, "snippet");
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
		await storeDraft(null, "snippet");
	} catch {
		showError(
			"published or cleared, but device storage could not be cleared. an old draft may reappear."
		);
	}
	clearAttachments();
	photoInput.value = "";
	renderAttachments();
}
function showError(message: string, link?: string) {
	errorBox.replaceChildren(document.createTextNode(message));
	if (link && link.startsWith(`https://github.com/${OWNER}/${REPO}/`)) {
		const a = document.createElement("a");
		a.href = link;
		a.textContent = " check on GitHub ↗";
		a.target = "_blank";
		a.rel = "noopener noreferrer";
		errorBox.append(a);
	}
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
		const col = collections.find((c) => c.folder === editing!.collection);
		editBanner.hidden = false;
		editBannerText.textContent = `editing #${editing.epoch}${col ? ` in ${col.name}` : ""}`;
		if (col) {
			editLiveLink.href = `https://abhi.now/snippets/${col.permalink}#${editing.epoch}`;
			editLiveLink.hidden = false;
		} else {
			editLiveLink.hidden = true;
		}
		tabEditor.textContent = `editing #${editing.epoch}`;
		$("clear-draft").textContent = "cancel edit";
		$("publish-label").textContent = busy ? "saving…" : "save changes";
	} else {
		editBanner.hidden = true;
		tabEditor.textContent = "+ new snippet";
		$("clear-draft").textContent = "clear draft";
		$("publish-label").textContent = busy ? "publishing…" : "publish";
	}
	tabExisting.textContent = snippets.length ? `existing (${snippets.length})` : "existing";
}
function updateState() {
	publish.disabled = busy || !authenticated || !navigator.onLine || !head;
	refreshSnippetsBtn.disabled = loadingList || !authenticated || !navigator.onLine;
	$("sign-out").hidden = !authenticated;
	$("sign-in").hidden = authenticated;
	status.hidden = navigator.onLine;
	status.textContent = navigator.onLine ? "" : "offline. keep writing; publish when you’re back.";
	updateEditorChrome();
}
function updateNewFields() {
	const isNew = collection.value === "__new__";
	newFields.hidden = !isNew;
	newFields.disabled = !isNew;
	name.required = permalink.required = description.required = isNew;
	$("add-collection").textContent = isNew ? "cancel new collection" : "+ new collection";
	$("collection-description").textContent = isNew
		? "created together with your snippet."
		: (collections.find((c) => c.folder === collection.value)?.description ?? "");
	updateBodyRequirement();
	if (!preview.hidden) renderPreview();
}
function fillCollections(selected = collection.value) {
	collection.replaceChildren(new Option("choose a collection…", ""));
	for (const c of collections) collection.add(new Option(c.name, c.folder));
	collection.add(new Option("+ new collection", "__new__"));
	// A draft may load before collection metadata (or when its cache is unavailable).
	if (selected && ![...collection.options].some((o) => o.value === selected))
		collection.add(new Option(`${selected} (saved collection)`, selected));
	collection.value = selected;
	updateNewFields();
}
function updateDetails() {
	const count = body.value.trim() ? body.value.trim().split(/\s+/u).length : 0;
	$("word-count").textContent = `${count} ${count === 1 ? "word" : "words"}`;
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	$("timezone").textContent = `it's in your local time (${zone}).`;
	$("permalink-preview").textContent = permalink.value || "little-observations";
	datetime.setCustomValidity(
		epochFromLocal(datetime.value) === null ? "choose a valid local date and time (2001–2286)." : ""
	);
}
function renderPreview() {
	preview.innerHTML = DOMPurify.sanitize(marked.parse(body.value, { async: false, gfm: true }), {
		USE_PROFILES: { html: true },
		FORBID_TAGS: [
			"style",
			"form",
			"input",
			"button",
			"textarea",
			"select",
			"iframe",
			"object",
			"embed",
			"video",
			"audio",
		],
		FORBID_ATTR: ["style", "id", "name"],
	});
	const hasMedia = attachments.length > 0;
	const isSingle = attachments.length === 1;
	const hasCaption = Boolean(body.value.trim());
	if (!hasMedia && !hasCaption) {
		const p = document.createElement("p");
		p.className = "text-(--color-text-muted)";
		p.textContent = "your words will appear here.";
		preview.append(p);
	}
	preview.classList.toggle("photo-post", hasMedia);
	preview.toggleAttribute("data-single", isSingle);
	preview.toggleAttribute("data-split", isSingle && hasCaption);
	if (isSingle) preview.dataset.orientation = attachments[0].orientation;
	else delete preview.dataset.orientation;
	if (hasMedia) {
		const captionNodes = Array.from(preview.childNodes);
		preview.replaceChildren();
		if (hasCaption) {
			const caption = document.createElement("div");
			caption.className = "photo-caption";
			caption.append(...captionNodes);
			preview.append(caption);
		}
		if (isSingle) {
			const item = attachments[0];
			const media = document.createElement("div");
			media.className = "photo-media";
			const image = document.createElement("img");
			image.src = item.previewUrl;
			image.alt = item.alt;
			image.className = "photo-image";
			const syncOrientation = () => {
				if (!image.naturalWidth || !image.naturalHeight) return;
				item.orientation = image.naturalWidth > image.naturalHeight ? "landscape" : "portrait";
				if (preview.classList.contains("photo-post") && attachments.length === 1)
					preview.dataset.orientation = item.orientation;
			};
			image.addEventListener("load", syncOrientation, { once: true });
			media.append(image);
			preview.append(media);
			if (image.complete) syncOrientation();
		} else {
			const bento = document.createElement("div");
			bento.className = "photo-bento";
			bento.dataset.count = String(attachments.length);
			for (const item of attachments) {
				const cell = document.createElement("div");
				cell.className = "photo-bento-item";
				const image = document.createElement("img");
				image.src = item.previewUrl;
				image.alt = item.alt;
				image.className = "photo-bento-image";
				cell.append(image);
				bento.append(cell);
			}
			preview.append(bento);
		}
		const footer = document.createElement("footer");
		footer.className = "photo-footer";
		const time = document.createElement("time");
		time.className = "photo-date";
		const epoch = epochFromLocal(datetime.value);
		time.textContent =
			epoch === null
				? ""
				: new Date(epoch * 1000).toLocaleString(undefined, {
						dateStyle: "medium",
						timeStyle: "short",
					});
		footer.append(time);
		const collectionName =
			collection.value === "__new__"
				? name.value.replace(/^@+/, "")
				: (collections.find((c) => c.folder === collection.value)?.name ?? "");
		if (collectionName) {
			const meta = document.createElement("span");
			meta.className = "photo-collection";
			const icon = document.createElement("span");
			icon.className = "icon photo-folder-icon";
			icon.style.setProperty("--icon-url", "url(/icons/folder-empty.svg)");
			icon.setAttribute("aria-hidden", "true");
			meta.append(icon, document.createTextNode(collectionName));
			footer.append(meta);
		}
		preview.append(footer);
	}
}
function switchView(showPreview: boolean) {
	body.hidden = showPreview;
	preview.hidden = !showPreview;
	for (const [id, active] of [
		["write-tab", !showPreview],
		["preview-tab", showPreview],
	] as const) {
		$(id).classList.toggle("active", active);
		$(id).setAttribute("aria-pressed", String(active));
	}
	if (showPreview) renderPreview();
}
function renderFilters() {
	collectionFilters.replaceChildren();
	if (!collections.length) return;
	const counts = new Map<string, number>();
	for (const s of snippets) counts.set(s.collection, (counts.get(s.collection) ?? 0) + 1);
	if (selectedFilter !== "all" && !collections.some((c) => c.folder === selectedFilter))
		selectedFilter = "all";

	const makePill = (value: string, label: string) => {
		const button = document.createElement("button");
		button.type = "button";
		button.className = `filter-pill${selectedFilter === value ? " active" : ""}`;
		button.setAttribute("aria-pressed", String(selectedFilter === value));
		button.textContent = label;
		button.addEventListener("click", () => {
			selectedFilter = value;
			renderFilters();
			renderSnippetsList();
		});
		return button;
	};
	collectionFilters.append(makePill("all", `all (${snippets.length})`));
	for (const c of collections) {
		collectionFilters.append(makePill(c.folder, `${c.name} (${counts.get(c.folder) ?? 0})`));
	}
}
function renderSnippetsList() {
	snippetsList.replaceChildren();
	const query = snippetSearch.value.trim().toLowerCase();
	const colByFolder = new Map(collections.map((c) => [c.folder, c]));
	const filtered = snippets.filter((s) => {
		if (selectedFilter !== "all" && s.collection !== selectedFilter) return false;
		if (!query) return true;
		const colName = colByFolder.get(s.collection)?.name.toLowerCase() ?? "";
		return (
			s.body.toLowerCase().includes(query) ||
			s.attachments.some((a) => a.alt.toLowerCase().includes(query)) ||
			String(s.epoch).includes(query) ||
			colName.includes(query) ||
			s.collection.toLowerCase().includes(query)
		);
	});

	if (!filtered.length) {
		snippetsEmpty.hidden = false;
		if (loadingList) {
			snippetsEmpty.textContent = "loading snippets…";
		} else if (!authenticated && !snippets.length) {
			snippetsEmpty.replaceChildren(
				document.createTextNode("sign in with GitHub to browse and edit existing snippets. ")
			);
			const link = document.createElement("a");
			link.href = "/login?next=/snippets";
			link.textContent = "sign in →";
			snippetsEmpty.append(link);
		} else if (snippets.length) {
			snippetsEmpty.textContent = "no snippets match that filter.";
		} else {
			snippetsEmpty.textContent = "no snippets found yet. write your first one!";
		}
		return;
	}

	snippetsEmpty.hidden = true;
	const fragment = document.createDocumentFragment();
	for (const snippet of filtered) {
		const col = colByFolder.get(snippet.collection);
		const card = document.createElement("button");
		card.type = "button";
		card.className = "item-card";
		card.addEventListener("click", () => {
			void startEdit(snippet);
		});

		const meta = document.createElement("div");
		meta.className = "item-card-meta";

		const hasPhotos = snippet.attachments.length > 0;
		const leftMeta = document.createElement("span");
		leftMeta.className = "inline-flex items-center gap-1.5";
		const folderIcon = document.createElement("span");
		folderIcon.className = "icon size-4";
		folderIcon.style.setProperty(
			"--icon-url",
			hasPhotos ? "url(/icons/photo.svg)" : "url(/icons/folder-empty.svg)"
		);
		folderIcon.setAttribute("aria-hidden", "true");
		leftMeta.append(folderIcon, document.createTextNode(col?.name ?? snippet.collection));

		const rightMeta = document.createElement("span");
		const dateText = new Date(snippet.epoch * 1000).toLocaleString(undefined, {
			dateStyle: "medium",
			timeStyle: "short",
		});
		rightMeta.textContent = `${dateText} · #${snippet.epoch}`;
		meta.append(leftMeta, rightMeta);

		const excerpt = document.createElement("p");
		excerpt.className = "item-card-excerpt";
		if (snippet.body.trim()) {
			excerpt.textContent = snippet.body.trim();
		} else if (hasPhotos) {
			const label =
				snippet.attachments.length === 1 ? "photo" : `${snippet.attachments.length} photos`;
			excerpt.textContent = `[${label}] ${snippet.attachments[0].alt}`;
		} else {
			excerpt.textContent = "(empty snippet)";
		}

		const footer = document.createElement("div");
		footer.className = "item-card-meta mt-1";
		const hint = document.createElement("span");
		hint.textContent =
			hasPhotos && snippet.body.trim()
				? `${snippet.attachments.length === 1 ? "photo" : `${snippet.attachments.length} photos`}: ${snippet.attachments[0].alt}`
				: "";
		hint.className = "truncate max-w-[75%]";
		const cue = document.createElement("span");
		cue.className = "item-card-cue shrink-0";
		cue.textContent = "edit →";
		footer.append(hint, cue);

		card.append(meta, excerpt, footer);
		fragment.append(card);
	}
	snippetsList.append(fragment);
}
async function restoreSavedNewDraft() {
	let saved: Draft | null | undefined;
	try {
		saved = await readDraft<Draft>("snippet");
	} catch {
		/* Fall back to legacy text draft. */
	}
	const local = readLocal<Draft>(DRAFT_KEY);
	if (!saved || (local?.savedAt ?? 0) > (saved.savedAt ?? 0)) saved = local ?? saved;
	if (
		saved?.selectedCollection &&
		!collections.some((c) => c.folder === saved.selectedCollection!.folder)
	)
		collections.push(saved.selectedCollection);
	fillCollections(saved?.collection ?? "");
	datetime.value = localDateTime();
	clearAttachments();
	photoInput.value = "";
	body.value = "";
	name.value = "";
	permalink.value = "";
	description.value = "";
	slugEdited = false;
	requestId = crypto.randomUUID();
	draftStatus.textContent = "Markdown welcome.";

	let hadDraft = false;
	if (saved && typeof saved.body === "string") {
		if (Array.isArray(saved.attachments)) {
			for (const item of saved.attachments.slice(0, MAX_ATTACHMENTS)) {
				if (item?.file instanceof Blob) {
					const file = item.file as File;
					attachments.push({
						id: crypto.randomUUID(),
						file,
						previewUrl: URL.createObjectURL(file),
						name: file.name || "photo",
						alt: typeof item.alt === "string" ? item.alt : "",
						orientation: "portrait",
					});
				}
			}
		} else if (saved.image instanceof Blob) {
			const file = saved.image as File;
			attachments.push({
				id: crypto.randomUUID(),
				file,
				previewUrl: URL.createObjectURL(file),
				name: file.name || "photo",
				alt: saved.imageAlt ?? "",
				orientation: "portrait",
			});
		}
		body.value = saved.body;
		datetime.value = saved.datetime || localDateTime();
		name.value = saved.name ?? "";
		permalink.value = saved.permalink ?? "";
		description.value = saved.description ?? "";
		if (typeof saved.requestId === "string" && /^[a-f0-9-]{36}$/.test(saved.requestId))
			requestId = saved.requestId;
		slugEdited = !!saved.slugEdited;
		hadDraft = hasMeaningfulDraft(saved);
		if (hadDraft) draftStatus.textContent = "picked up where you left off.";
	}
	previousCollection = collection.value === "__new__" ? "" : collection.value;
	renderAttachments();
	updateNewFields();
	updateDetails();
	return hadDraft;
}
async function startEdit(snippet: ExistingSnippet) {
	if (!editing) await saveDraft();
	editing = snippet;
	clearAttachments();
	photoInput.value = "";
	for (const item of snippet.attachments) {
		if (!item.file) continue;
		attachments.push({
			id: crypto.randomUUID(),
			existingFile: item.file,
			previewUrl: `/api/snippets/image?collection=${encodeURIComponent(snippet.collection)}&file=${encodeURIComponent(item.file)}`,
			name: item.file,
			alt: item.alt,
			orientation: "portrait",
		});
	}
	fillCollections(snippet.collection);
	previousCollection = snippet.collection;
	datetime.value = localDateTime(new Date(snippet.epoch * 1000));
	body.value = snippet.body;
	name.value = "";
	permalink.value = "";
	description.value = "";
	slugEdited = false;
	requestId = crypto.randomUUID();
	errorBox.hidden = true;
	success.hidden = true;
	draftStatus.textContent = "editing existing snippet — click save changes to commit.";
	switchView(false);
	renderAttachments();
	updateNewFields();
	updateDetails();
	updateState();
	setPanel("editor");
	window.scrollTo({ top: 0, behavior: "smooth" });
}
async function exitEdit(target: "existing" | "editor") {
	editing = null;
	clearAttachments();
	errorBox.hidden = true;
	switchView(false);
	await restoreSavedNewDraft();
	updateState();
	setPanel(target);
}
class RequestError extends Error {
	constructor(
		message: string,
		public status: number,
		public link?: string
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
			response.status,
			data.link
		);
	return data as T;
}
function sessionStatus() {
	const renew = () =>
		api<{ authenticated: boolean; configured: boolean }>("/api/session", { method: "POST" });
	// Refresh tokens rotate on use; serialize renewal across tabs/PWA windows.
	return navigator.locks ? navigator.locks.request("chhotu:github-session", renew) : renew();
}
async function loadSnippets() {
	loadingList = true;
	snippetsError.hidden = true;
	updateState();
	if (!snippets.length) renderSnippetsList();
	try {
		const selected = collection.value;
		const result = await api<{
			head: string;
			collections: Collection[];
			snippets: ExistingSnippet[];
		}>("/api/snippets");
		collections = result.collections;
		snippets = result.snippets;
		head = result.head;
		writeLocal(COLLECTIONS_KEY, collections);
		writeLocal(SNIPPETS_KEY, snippets);
		fillCollections(selected);
		$("refresh-collections").hidden = true;
	} finally {
		loadingList = false;
		renderFilters();
		renderSnippetsList();
		updateState();
	}
}
async function connect() {
	if (!navigator.onLine) {
		renderFilters();
		renderSnippetsList();
		updateState();
		return;
	}
	try {
		const session = await sessionStatus();
		authenticated = session.authenticated;
		if (authenticated) await loadSnippets();
		else {
			renderFilters();
			renderSnippetsList();
		}
	} catch (error) {
		head = "";
		if (error instanceof RequestError && error.status === 401) authenticated = false;
		const message =
			error instanceof Error ? error.message : "couldn’t connect. your draft is safe.";
		showError(message);
		snippetsError.textContent = message;
		snippetsError.hidden = false;
		$("refresh-collections").hidden = false;
		renderFilters();
		renderSnippetsList();
	}
	updateState();
}
function changed() {
	requestId = crypto.randomUUID();
	errorBox.hidden = true;
	success.hidden = true;
	updateDetails();
	if (!preview.hidden) renderPreview();
	if (editing) draftStatus.textContent = "unsaved edits — click save changes to commit.";
	else void saveDraft();
}

// The only stored data is your draft and collection/snippet cache, never OAuth tokens.
const cachedCols = readLocal<Collection[]>(COLLECTIONS_KEY);
if (Array.isArray(cachedCols))
	collections = cachedCols.filter(
		(c) =>
			c &&
			typeof c.folder === "string" &&
			typeof c.name === "string" &&
			typeof c.permalink === "string" &&
			typeof c.description === "string"
	);
const cachedSnippets = readLocal<ExistingSnippet[]>(SNIPPETS_KEY);
if (Array.isArray(cachedSnippets))
	snippets = cachedSnippets
		.filter(
			(s) =>
				s &&
				typeof s.epoch === "number" &&
				typeof s.collection === "string" &&
				typeof s.body === "string"
		)
		.map((s) => ({
			...s,
			attachments: Array.isArray(s.attachments) ? s.attachments : [],
		}));

async function initialize() {
	form.inert = true;
	const hadDraft = await restoreSavedNewDraft();
	renderFilters();
	renderSnippetsList();
	updateState();
	const forceNew = new URLSearchParams(location.search).has("new");
	setPanel(hadDraft || forceNew ? "editor" : "existing");
	form.inert = false;
	void connect();
}
void initialize();

tabExisting.addEventListener("click", () => {
	setPanel("existing");
});
tabEditor.addEventListener("click", () => {
	setPanel("editor");
});
snippetSearch.addEventListener("input", () => {
	renderSnippetsList();
});
refreshSnippetsBtn.addEventListener("click", () => {
	snippetsError.hidden = true;
	void connect();
});
$("cancel-edit-top").addEventListener("click", () => {
	void exitEdit("existing");
});
photoInput.addEventListener("change", () => {
	const files = Array.from(photoInput.files ?? []);
	photoInput.value = "";
	if (!files.length) return;
	const remaining = MAX_ATTACHMENTS - attachments.length;
	if (remaining <= 0) {
		showError(`you can attach up to ${MAX_ATTACHMENTS} photos.`);
		return;
	}
	let totalBytes = attachments.reduce((sum, item) => sum + (item.file?.size ?? 0), 0);
	let added = 0;
	for (const file of files) {
		if (attachments.length >= MAX_ATTACHMENTS) {
			showError(`only the first ${MAX_ATTACHMENTS} photos were kept.`);
			break;
		}
		if (!["image/jpeg", "image/png"].includes(file.type) || file.size > MAX_IMAGE_BYTES) {
			showError("choose JPEG or PNG photos no larger than 10 MiB each.");
			continue;
		}
		if (totalBytes + file.size > MAX_TOTAL_IMAGE_BYTES) {
			showError("total newly attached photos cannot exceed 20 MiB.");
			break;
		}
		totalBytes += file.size;
		attachments.push({
			id: crypto.randomUUID(),
			file,
			previewUrl: URL.createObjectURL(file),
			name: file.name || "photo",
			alt: "",
			orientation: "portrait",
		});
		added++;
	}
	if (added > 0) {
		renderAttachments();
		changed();
	}
});
form.addEventListener("input", (event) => {
	if (event.target === photoInput) return;
	if (event.target instanceof HTMLElement && event.target.closest("#attachments-list")) return;
	changed();
});
form.addEventListener("change", (event) => {
	if (event.target === photoInput) return;
	if (event.target instanceof HTMLElement && event.target.closest("#attachments-list")) return;
	updateNewFields();
	changed();
});
name.addEventListener("input", () => {
	if (!slugEdited) {
		permalink.value = slugify(name.value);
		updateDetails();
	}
});
permalink.addEventListener("input", () => {
	slugEdited = true;
});
collection.addEventListener("change", () => {
	if (collection.value !== "__new__") previousCollection = collection.value;
});
$("add-collection").addEventListener("click", () => {
	if (collection.value === "__new__") collection.value = previousCollection;
	else {
		previousCollection = collection.value;
		collection.value = "__new__";
	}
	updateNewFields();
	changed();
	if (!newFields.hidden) name.focus();
});
$("use-now").addEventListener("click", () => {
	datetime.value = localDateTime();
	changed();
});
$("write-tab").addEventListener("click", () => switchView(false));
$("preview-tab").addEventListener("click", () => switchView(true));
$("refresh-collections").addEventListener("click", () => {
	errorBox.hidden = true;
	void connect();
});
body.addEventListener("invalid", () => switchView(false));
form.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (busy || !authenticated || !head || !navigator.onLine) return;
	if (!body.value.trim() && attachments.length === 0) {
		switchView(false);
		body.focus();
		showError("write a little something or attach at least one photo.");
		return;
	}
	if (attachments.some((item) => !item.alt.trim())) {
		showError("describe every attached photo before publishing.");
		return;
	}
	const totalNewBytes = attachments.reduce((sum, item) => sum + (item.file?.size ?? 0), 0);
	if (totalNewBytes > MAX_TOTAL_IMAGE_BYTES) {
		showError("total newly attached photos cannot exceed 20 MiB.");
		return;
	}
	const epoch = epochFromLocal(datetime.value);
	if (epoch === null) {
		datetime.reportValidity();
		return;
	}
	const creating = collection.value === "__new__";
	const folder = creating ? permalink.value : collection.value;
	if (new TextEncoder().encode(body.value).length > 100_000) {
		showError("this snippet is too large. use at most 100 KB of Markdown.");
		return;
	}
	const wasEditing = editing;
	const payload: Record<string, unknown> = {
		epoch,
		body: body.value,
		collection: folder,
		expectedHead: head,
		requestId,
		...(wasEditing
			? { original: { collection: wasEditing.collection, epoch: wasEditing.epoch } }
			: {}),
		...(creating
			? {
					newCollection: {
						name: name.value,
						description: description.value,
						permalink: permalink.value,
					},
				}
			: {}),
	};
	busy = true;
	form.inert = true;
	form.setAttribute("aria-busy", "true");
	updateState();
	errorBox.hidden = true;
	try {
		if (!wasEditing) await saveDraft();
		if (attachments.length > 0) {
			const encoded: PublishAttachmentInput[] = [];
			for (const item of attachments) {
				if (item.existingFile) {
					encoded.push({ existingFile: item.existingFile, alt: item.alt });
				} else if (item.file) {
					const bytes = new Uint8Array(await item.file.arrayBuffer());
					let binary = "";
					for (let i = 0; i < bytes.length; i += 8192)
						binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
					encoded.push({ base64: btoa(binary), alt: item.alt });
				}
			}
			payload.attachments = encoded;
		}
		const session = await sessionStatus();
		if (!session.authenticated)
			throw new RequestError(
				"sign in with GitHub to publish. your draft is saved on this device.",
				401
			);
		const result = await api<{ commit: PublishedCommit; recovered: boolean }>("/api/publish", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
		const verified = !!result.commit.signature?.isValid;
		success.replaceChildren(
			document.createTextNode(
				verified
					? wasEditing
						? "changes saved. ✓ verified commit. "
						: "out in the world. ✓ verified commit. "
					: wasEditing
						? "updated. check the commit’s signature on GitHub. "
						: "published. check the commit’s signature on GitHub. "
			)
		);
		const commitLink = document.createElement("a");
		commitLink.href = result.commit.url;
		commitLink.textContent = "view commit ↗";
		commitLink.target = "_blank";
		commitLink.rel = "noopener noreferrer";
		success.append(commitLink);
		const colPermalink = creating
			? permalink.value
			: collections.find((c) => c.folder === folder)?.permalink;
		if (colPermalink) {
			const liveLink = document.createElement("a");
			liveLink.href = `https://abhi.now/snippets/${colPermalink}#${epoch}`;
			liveLink.textContent = "view snippet ↗";
			liveLink.target = "_blank";
			liveLink.rel = "noopener noreferrer";
			liveLink.className = "ml-3";
			success.append(liveLink);
		}
		const note = document.createElement("p");
		note.className = "mt-2 text-sm";
		note.textContent = "it’ll appear on abhi.now after the site finishes deploying.";
		success.append(note);
		success.hidden = false;

		if (wasEditing) {
			editing = null;
			clearAttachments();
			await restoreSavedNewDraft();
			setPanel("existing");
		} else {
			await clearSavedDraft();
			body.value = "";
			name.value = "";
			permalink.value = "";
			description.value = "";
			slugEdited = false;
			datetime.value = localDateTime();
			requestId = crypto.randomUUID();
			switchView(false);
			updateDetails();
			draftStatus.textContent = "a fresh page. what’s next?";
		}
		try {
			await loadSnippets();
			if (!wasEditing) {
				collection.value = folder;
				updateNewFields();
			}
		} catch {
			head = "";
			$("refresh-collections").hidden = false;
		}
		success.scrollIntoView({ behavior: "smooth", block: "nearest" });
	} catch (error) {
		if (error instanceof RequestError) {
			showError(error.message, error.link);
			if (error.status === 401) authenticated = false;
			if (error.status === 409) {
				try {
					await loadSnippets();
				} catch {
					head = "";
					$("refresh-collections").hidden = false;
				}
			}
		} else
			showError(
				"couldn’t confirm the save. retry without changing anything to check for the original commit."
			);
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
	body.value = "";
	name.value = "";
	permalink.value = "";
	description.value = "";
	datetime.value = localDateTime();
	slugEdited = false;
	requestId = crypto.randomUUID();
	if (collection.value === "__new__") collection.value = previousCollection;
	errorBox.hidden = true;
	success.hidden = true;
	switchView(false);
	updateNewFields();
	updateDetails();
	draftStatus.textContent = "a fresh page.";
	body.focus();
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
	if (!editing && (body.value || name.value || attachments.length > 0)) void saveDraft();
});
document.addEventListener("visibilitychange", () => {
	if (
		!editing &&
		document.visibilityState === "hidden" &&
		(body.value || name.value || attachments.length > 0)
	)
		void saveDraft();
});
window.addEventListener("beforeunload", (event) => {
	if (busy) event.preventDefault();
});
