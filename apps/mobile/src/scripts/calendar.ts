let cleanup: (() => void) | undefined;

export function initializeCalendar() {
	cleanup?.();
	cleanup = undefined;

	const calendar = document.querySelector<HTMLElement>("[data-weeknote-calendar]");
	if (!calendar) return;

	const panels = [...calendar.querySelectorAll<HTMLElement>("[data-calendar-panel]")];
	const links = [...calendar.querySelectorAll<HTMLAnchorElement>("[data-calendar-month]")];
	const heading = calendar.querySelector<HTMLElement>("[data-calendar-heading]");
	const prev = calendar.querySelector<HTMLButtonElement>('[data-calendar-step="-1"]');
	const next = calendar.querySelector<HTMLButtonElement>('[data-calendar-step="1"]');
	const latestButton = calendar.querySelector<HTMLButtonElement>("[data-calendar-latest]");
	if (!panels.length || !heading) return;

	const months = panels.map((panel) => panel.dataset.calendarPanel!);
	const latest = months.at(-1)!;
	let current = latest;

	// Mark today's date in local time.
	const now = new Date();
	const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
	for (const el of calendar.querySelectorAll<HTMLTimeElement>("time[datetime]")) {
		if (el.dateTime === today) el.setAttribute("aria-current", "date");
		else el.removeAttribute("aria-current");
	}

	function show(month: string, updateHash = false) {
		if (!months.includes(month)) month = latest;
		current = month;
		const index = months.indexOf(month);
		for (const panel of panels) {
			const active = panel.dataset.calendarPanel === month;
			panel.hidden = !active;
			if (active) {
				const name = panel.dataset.monthName ?? "";
				const year = month.slice(0, 4);
				heading!.innerHTML = `${name} <span>${year}</span>`;
			}
		}
		for (const link of links) {
			const active = link.dataset.calendarMonth === month;
			if (active) {
				link.setAttribute("aria-current", "date");
				link.scrollIntoView({ block: "nearest", inline: "center" });
			} else {
				link.removeAttribute("aria-current");
			}
		}
		if (prev) prev.disabled = index <= 0;
		if (next) next.disabled = index >= months.length - 1;
		if (latestButton) latestButton.disabled = month === latest;
		if (updateHash && location.hash !== `#month=${month}`) {
			history.replaceState(null, "", `#month=${month}`);
		}
	}

	const controller = new AbortController();
	const { signal } = controller;

	calendar.addEventListener(
		"click",
		(event) => {
			const target = event.target instanceof Element ? event.target : null;
			const monthLink = target?.closest<HTMLAnchorElement>("[data-calendar-month]");
			if (monthLink) {
				event.preventDefault();
				show(monthLink.dataset.calendarMonth!, true);
				return;
			}
			const stepBtn = target?.closest<HTMLButtonElement>("[data-calendar-step]");
			if (stepBtn && !stepBtn.disabled) {
				const delta = Number(stepBtn.dataset.calendarStep);
				const nextMonth = months[months.indexOf(current) + delta];
				if (nextMonth) show(nextMonth, true);
				return;
			}
			if (target?.closest("[data-calendar-latest]")) {
				show(latest, true);
			}
		},
		{ signal }
	);

	function syncFromHash() {
		const match = location.hash.match(/^#month=(\d{4}-\d{2})$/);
		show(match?.[1] ?? latest, false);
	}

	window.addEventListener("hashchange", syncFromHash, { signal });
	syncFromHash();

	cleanup = () => controller.abort();
}
