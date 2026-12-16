function updateStoreFilters(root: HTMLElement) {
	const activePlaceBtn = root.querySelector<HTMLButtonElement>(
		".store-folder[data-store-place][aria-pressed='true']"
	);
	const activePlace = activePlaceBtn?.dataset.storePlace ?? "all";
	const checkedTags = Array.from(
		root.querySelectorAll<HTMLInputElement>("input[data-store-tag]:checked")
	).map((input) => input.value);

	const cards = Array.from(root.querySelectorAll<HTMLElement>(".store-card"));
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

	const heading = root.querySelector<HTMLElement>("[data-store-heading]");
	const mention = root.querySelector<HTMLElement>("[data-store-mention]");
	const countEl = root.querySelector<HTMLElement>("[data-store-count]");
	const emptyEl = root.querySelector<HTMLElement>("[data-store-empty]");
	const clearButtons = root.querySelectorAll<HTMLButtonElement>("[data-store-clear]");
	const tagBanner = root.querySelector<HTMLElement>("[data-store-tag-banner]");

	if (heading && activePlaceBtn) {
		heading.textContent =
			activePlace === "all"
				? "All Projects"
				: (activePlaceBtn.dataset.storePlaceLabel ?? activePlace);
	}
	if (mention) {
		if (activePlace === "all") {
			mention.textContent = "";
			mention.hidden = true;
		} else {
			mention.textContent = `@${activePlace}`;
			mention.hidden = false;
		}
	}
	if (countEl) {
		countEl.textContent =
			visibleCount === cards.length
				? `${cards.length} ${cards.length === 1 ? "app" : "apps"}`
				: `${visibleCount} of ${cards.length} apps`;
	}
	if (emptyEl) {
		emptyEl.hidden = visibleCount > 0;
	}

	const hasActiveFilters = activePlace !== "all" || checkedTags.length > 0;
	for (const btn of clearButtons) {
		btn.hidden = !hasActiveFilters;
	}

	if (tagBanner) {
		if (checkedTags.length === 1) {
			const input = root.querySelector<HTMLInputElement>(
				`input[data-store-tag][value="${CSS.escape(checkedTags[0])}"]`
			);
			const desc = input?.dataset.tagDesc ?? "";
			const slug = input?.dataset.tagSlug ?? checkedTags[0];
			if (desc) {
				tagBanner.innerHTML = "";
				const strong = document.createElement("strong");
				strong.textContent = `#${slug}`;
				tagBanner.append(strong, ` — ${desc}`);
				tagBanner.hidden = false;
			} else {
				tagBanner.hidden = true;
			}
		} else {
			tagBanner.hidden = true;
		}
	}

	const url = new URL(window.location.href);
	url.searchParams.delete("place");
	url.searchParams.delete("tag");
	if (activePlace !== "all") url.searchParams.set("place", activePlace);
	for (const tag of checkedTags) url.searchParams.append("tag", tag);
	history.replaceState(history.state, "", url);
}

function hydrateFiltersFromUrl(root: HTMLElement) {
	const params = new URLSearchParams(window.location.search);
	const placeParam = params.get("place");
	const tagParams = new Set(params.getAll("tag"));

	if (placeParam) {
		const target = root.querySelector<HTMLButtonElement>(
			`.store-folder[data-store-place="${CSS.escape(placeParam)}"]`
		);
		if (target) {
			for (const btn of root.querySelectorAll<HTMLButtonElement>(
				".store-folder[data-store-place]"
			)) {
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

function enhanceStorySection(root: HTMLElement) {
	const body = root.querySelector<HTMLElement>("[data-store-body]");
	if (!body || body.dataset.storyEnhanced === "true") return;
	body.dataset.storyEnhanced = "true";

	const headings = Array.from(body.querySelectorAll<HTMLElement>("h2, h3"));
	const storyHeading = headings.find((h) => /^\s*(the\s+)?story\s*$/i.test(h.textContent ?? ""));
	if (!storyHeading || storyHeading.parentElement !== body) return;

	// Only wrap when there is actual content following the Story heading.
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
	card.className = "store-story-card";
	card.setAttribute("aria-label", "Developer's Story");

	const eyebrow = document.createElement("p");
	eyebrow.className = "store-story-eyebrow";
	eyebrow.textContent = "Developer's Note";
	card.appendChild(eyebrow);

	const nodesToMove: ChildNode[] = [];
	let node: ChildNode | null = storyHeading;
	while (node) {
		nodesToMove.push(node);
		node = node.nextSibling;
	}
	body.appendChild(card);
	for (const n of nodesToMove) {
		card.appendChild(n);
	}
}

function initializeCarousel(root: HTMLElement) {
	const carousel = root.querySelector<HTMLElement>("[data-store-carousel]");
	if (!carousel || carousel.dataset.bound === "true") return;
	carousel.dataset.bound = "true";

	const track = carousel.querySelector<HTMLElement>("[data-carousel-track]");
	const slides = Array.from(carousel.querySelectorAll<HTMLElement>("[data-carousel-slide]"));
	const prevBtn = carousel.querySelector<HTMLButtonElement>("[data-carousel-prev]");
	const nextBtn = carousel.querySelector<HTMLButtonElement>("[data-carousel-next]");
	const counter = carousel.querySelector<HTMLElement>("[data-carousel-counter]");
	const thumbs = Array.from(carousel.querySelectorAll<HTMLButtonElement>("[data-carousel-thumb]"));
	const lightbox = root.querySelector<HTMLDialogElement>("[data-store-lightbox]");
	const lightboxImg = lightbox?.querySelector<HTMLImageElement>("[data-lightbox-img]");
	const lightboxCaption = lightbox?.querySelector<HTMLElement>("[data-lightbox-caption]");

	if (!track || slides.length === 0) return;
	let currentIndex = 0;

	function syncUI(index: number) {
		currentIndex = Math.max(0, Math.min(slides.length - 1, index));
		if (counter) counter.textContent = `${currentIndex + 1} / ${slides.length}`;
		if (prevBtn) prevBtn.disabled = currentIndex === 0;
		if (nextBtn) nextBtn.disabled = currentIndex === slides.length - 1;
		thumbs.forEach((thumb, i) => {
			if (i === currentIndex) thumb.setAttribute("aria-current", "true");
			else thumb.removeAttribute("aria-current");
		});
	}

	function goTo(index: number) {
		const target = Math.max(0, Math.min(slides.length - 1, index));
		track!.scrollTo({ left: target * track!.clientWidth, behavior: "smooth" });
		syncUI(target);
	}

	prevBtn?.addEventListener("click", () => goTo(currentIndex - 1));
	nextBtn?.addEventListener("click", () => goTo(currentIndex + 1));
	thumbs.forEach((thumb, i) => {
		thumb.addEventListener("click", () => goTo(i));
	});

	let scrollTimer: number | undefined;
	track.addEventListener(
		"scroll",
		() => {
			window.clearTimeout(scrollTimer);
			scrollTimer = window.setTimeout(() => {
				if (track.clientWidth > 0) {
					syncUI(Math.round(track.scrollLeft / track.clientWidth));
				}
			}, 60);
		},
		{ passive: true }
	);

	carousel.addEventListener("keydown", (event) => {
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			goTo(currentIndex - 1);
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			goTo(currentIndex + 1);
		}
	});

	for (const frame of carousel.querySelectorAll<HTMLButtonElement>("[data-lightbox-trigger]")) {
		frame.addEventListener("click", () => {
			if (!lightbox || !lightboxImg) return;
			lightboxImg.src = frame.dataset.src ?? "";
			lightboxImg.alt = frame.dataset.alt ?? "";
			if (lightboxCaption) lightboxCaption.textContent = frame.dataset.alt ?? "Screenshot preview";
			lightbox.showModal();
		});
	}

	lightbox?.addEventListener("click", (event) => {
		if (event.target === lightbox) lightbox.close();
	});

	syncUI(0);
}

export function initializeProjectsStore() {
	const root = document.querySelector<HTMLElement>("[data-projects-store]");
	if (!root) return;

	enhanceStorySection(root);
	initializeCarousel(root);

	if (root.dataset.storeMode !== "browse" || root.dataset.bound === "true") return;
	root.dataset.bound = "true";

	const placeButtons = Array.from(
		root.querySelectorAll<HTMLButtonElement>(".store-folder[data-store-place]")
	);
	for (const btn of placeButtons) {
		btn.addEventListener("click", () => {
			for (const other of placeButtons) {
				other.setAttribute("aria-pressed", other === btn ? "true" : "false");
			}
			updateStoreFilters(root);
		});
	}

	for (const input of root.querySelectorAll<HTMLInputElement>("input[data-store-tag]")) {
		input.addEventListener("change", () => updateStoreFilters(root));
	}

	for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-store-clear]")) {
		btn.addEventListener("click", () => {
			for (const folder of placeButtons) {
				folder.setAttribute("aria-pressed", folder.dataset.storePlace === "all" ? "true" : "false");
			}
			for (const input of root.querySelectorAll<HTMLInputElement>("input[data-store-tag]")) {
				input.checked = false;
			}
			updateStoreFilters(root);
		});
	}

	hydrateFiltersFromUrl(root);
	updateStoreFilters(root);
}
