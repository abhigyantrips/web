function updateMobileFilters(root: HTMLElement) {
	const activePlaceBtn = root.querySelector<HTMLButtonElement>(
		".m-store-place-btn[aria-pressed='true']"
	);
	const activePlace = activePlaceBtn?.dataset.storePlace ?? "all";
	const checkedTags = Array.from(
		root.querySelectorAll<HTMLInputElement>("input[data-store-tag]:checked")
	).map((input) => input.value);

	const cards = Array.from(root.querySelectorAll<HTMLElement>(".m-store-card"));
	let visibleCount = 0;

	for (const card of cards) {
		const cardPlace = card.dataset.place ?? "";
		const cardTags = (card.dataset.tags ?? "").split(/\s+/).filter(Boolean);
		const placeMatch = activePlace === "all" || cardPlace === activePlace;
		const tagsMatch = checkedTags.every((tag) => cardTags.includes(tag));
		const visible = placeMatch && tagsMatch;
		card.hidden = !visible;
		if (visible) visibleCount += 1;
	}

	const countEl = root.querySelector<HTMLElement>("[data-store-count]");
	const emptyEl = root.querySelector<HTMLElement>("[data-store-empty]");
	const clearButtons = root.querySelectorAll<HTMLButtonElement>("[data-store-clear]");

	if (countEl) {
		countEl.textContent =
			visibleCount === cards.length
				? `${cards.length} ${cards.length === 1 ? "app" : "apps"}`
				: `${visibleCount} of ${cards.length} apps`;
	}
	if (emptyEl) emptyEl.hidden = visibleCount > 0;

	const hasActive = activePlace !== "all" || checkedTags.length > 0;
	for (const btn of clearButtons) btn.hidden = !hasActive;

	const url = new URL(window.location.href);
	url.searchParams.delete("place");
	url.searchParams.delete("tag");
	if (activePlace !== "all") url.searchParams.set("place", activePlace);
	for (const tag of checkedTags) url.searchParams.append("tag", tag);
	history.replaceState(history.state, "", url);
}

function hydrateMobileFilters(root: HTMLElement) {
	const params = new URLSearchParams(window.location.search);
	const placeParam = params.get("place");
	const tagParams = new Set(params.getAll("tag"));

	if (placeParam) {
		const target = root.querySelector<HTMLButtonElement>(
			`.m-store-place-btn[data-store-place="${CSS.escape(placeParam)}"]`
		);
		if (target) {
			for (const btn of root.querySelectorAll<HTMLButtonElement>(".m-store-place-btn")) {
				btn.setAttribute("aria-pressed", btn === target ? "true" : "false");
			}
		}
	}

	if (tagParams.size > 0) {
		for (const input of root.querySelectorAll<HTMLInputElement>("input[data-store-tag]")) {
			input.checked = tagParams.has(input.value) || tagParams.has(input.dataset.tagSlug ?? "");
		}
	}
}

function enhanceMobileStory(root: HTMLElement) {
	const body = root.querySelector<HTMLElement>("[data-store-body]");
	if (!body || body.dataset.storyEnhanced === "true") return;
	body.dataset.storyEnhanced = "true";

	const headings = Array.from(body.querySelectorAll<HTMLElement>("h2, h3"));
	const storyHeading = headings.find((h) => /^\s*(the\s+)?story\s*$/i.test(h.textContent ?? ""));
	if (!storyHeading || storyHeading.parentElement !== body) return;

	let hasContent = false;
	let cursor = storyHeading.nextSibling;
	while (cursor) {
		if (
			(cursor.nodeType === Node.ELEMENT_NODE && (cursor as HTMLElement).textContent?.trim()) ||
			(cursor.nodeType === Node.TEXT_NODE && cursor.textContent?.trim())
		) {
			hasContent = true;
			break;
		}
		cursor = cursor.nextSibling;
	}
	if (!hasContent) {
		storyHeading.remove();
		return;
	}

	const card = document.createElement("section");
	card.className = "m-store-story-card";
	card.setAttribute("aria-label", "Developer's Story");

	const eyebrow = document.createElement("p");
	eyebrow.className = "m-store-story-eyebrow";
	eyebrow.textContent = "Developer's Note";
	card.appendChild(eyebrow);

	const nodes: ChildNode[] = [];
	let node: ChildNode | null = storyHeading;
	while (node) {
		nodes.push(node);
		node = node.nextSibling;
	}
	body.appendChild(card);
	for (const n of nodes) card.appendChild(n);
}

function initializeMobileCarousel(root: HTMLElement) {
	const carousel = root.querySelector<HTMLElement>("[data-store-carousel]");
	if (!carousel || carousel.dataset.bound === "true") return;
	carousel.dataset.bound = "true";

	const track = carousel.querySelector<HTMLElement>("[data-carousel-track]");
	const slides = Array.from(carousel.querySelectorAll<HTMLElement>("[data-carousel-slide]"));
	const counter = carousel.querySelector<HTMLElement>("[data-carousel-counter]");
	const dots = Array.from(carousel.querySelectorAll<HTMLButtonElement>("[data-carousel-dot]"));
	if (!track || slides.length === 0) return;

	function sync(index: number) {
		const idx = Math.max(0, Math.min(slides.length - 1, index));
		if (counter) counter.textContent = `${idx + 1} / ${slides.length}`;
		dots.forEach((dot, i) => {
			if (i === idx) dot.setAttribute("aria-current", "true");
			else dot.removeAttribute("aria-current");
		});
	}

	dots.forEach((dot, i) => {
		dot.addEventListener("click", () => {
			track.scrollTo({ left: i * track.clientWidth, behavior: "smooth" });
			sync(i);
		});
	});

	let timer: number | undefined;
	track.addEventListener(
		"scroll",
		() => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				if (track.clientWidth > 0) sync(Math.round(track.scrollLeft / track.clientWidth));
			}, 60);
		},
		{ passive: true }
	);

	sync(0);
}

export function initializeMobileProjectsStore() {
	const root = document.querySelector<HTMLElement>("[data-mobile-projects-store]");
	if (!root) return;

	enhanceMobileStory(root);
	initializeMobileCarousel(root);

	if (root.dataset.storeMode !== "browse" || root.dataset.bound === "true") return;
	root.dataset.bound = "true";

	const placeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>(".m-store-place-btn"));
	for (const btn of placeButtons) {
		btn.addEventListener("click", () => {
			for (const other of placeButtons) {
				other.setAttribute("aria-pressed", other === btn ? "true" : "false");
			}
			updateMobileFilters(root);
		});
	}

	for (const input of root.querySelectorAll<HTMLInputElement>("input[data-store-tag]")) {
		input.addEventListener("change", () => updateMobileFilters(root));
	}

	for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-store-clear]")) {
		btn.addEventListener("click", () => {
			for (const folder of placeButtons) {
				folder.setAttribute("aria-pressed", folder.dataset.storePlace === "all" ? "true" : "false");
			}
			for (const input of root.querySelectorAll<HTMLInputElement>("input[data-store-tag]")) {
				input.checked = false;
			}
			updateMobileFilters(root);
		});
	}

	hydrateMobileFilters(root);
	updateMobileFilters(root);
}
