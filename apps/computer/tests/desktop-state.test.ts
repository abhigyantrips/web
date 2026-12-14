import assert from "node:assert/strict";
import { test } from "node:test";
import { belongsToApp, createDesktopState } from "../src/scripts/desktop-state.ts";

function storage() {
	let value: string | null = null;
	return {
		getItem: () => value,
		setItem: (_key: string, next: string) => {
			value = next;
		},
	};
}

test("switching and minimizing preserve location, scroll and filters; close resets the session", () => {
	const saved = storage();
	const desktop = createDesktopState(saved);
	desktop.visit("notes", "/blog/an-article/");
	desktop.remember("notes", "/blog/an-article/", 630, []);
	desktop.visit("calendar", "/calendar/#month=2026-09");
	desktop.remember("calendar", "/calendar/#month=2026-09", 120, [true, false]);
	desktop.minimize("calendar");
	assert.equal(desktop.state.activeApp, null);
	assert.equal(desktop.state.sessions.calendar?.status, "minimized");
	const restored = createDesktopState(saved);
	assert.equal(restored.state.sessions.notes?.href, "/blog/an-article/");
	assert.equal(restored.state.sessions.notes?.scrollByHref["/blog/an-article/"], 630);
	assert.deepEqual(restored.state.sessions.calendar?.checksByHref["/calendar/#month=2026-09"], [
		true,
		false,
	]);
	restored.visit("calendar", restored.state.sessions.calendar!.href);
	assert.equal(restored.state.sessions.calendar?.status, "open");
	restored.close("calendar");
	assert.equal(createDesktopState(saved).state.sessions.calendar, undefined);
});

test("unavailable storage and corrupt data do not prevent opening apps", () => {
	const blocked = createDesktopState({
		getItem() {
			throw Error();
		},
		setItem() {
			throw Error();
		},
	});
	blocked.visit("notes", "/notes/");
	assert.equal(blocked.state.activeApp, "notes");
	assert.deepEqual(createDesktopState({ getItem: () => "{", setItem() {} }).state.sessions, {});
});

test("stored locations cannot redirect outside an app, and invalid offsets are discarded", () => {
	for (const href of [
		"https://evil.test/notes/",
		"//evil.test/notes/",
		"/notes/../../settings/",
		"/notes/../settings/",
		"/calendar/",
		"/weeknotes/",
		"/notes\\..\\settings/",
	])
		assert.equal(belongsToApp(href, "notes"), false, href);
	const desktop = createDesktopState({
		getItem: () =>
			JSON.stringify({
				notes: {
					href: "/notes/",
					scrollByHref: { "/notes/": -4, "/blog/a/": "bad", "/settings/": 100 },
				},
			}),
		setItem() {},
	});
	assert.deepEqual(desktop.state.sessions.notes?.scrollByHref, { "/notes/": 0 });
});

test("notes sessions include blog, tinkering, article, and taxonomy routes", () => {
	for (const href of [
		"/notes/",
		"/tinkering/",
		"/tinkering/a-post/",
		"/blog/",
		"/blog/an-article/",
		"/things/a-post/",
		"/links/",
		"/tech/astro/",
		"/fields/web/",
	]) {
		assert.equal(belongsToApp(href, "notes"), true, href);
	}
	const desktop = createDesktopState();
	desktop.visit("notes", "/tinkering/a-post/");
	assert.equal(desktop.state.sessions.notes?.href, "/tinkering/a-post/");
});

test("calendar sessions include calendar and weeknote routes", () => {
	for (const href of [
		"/calendar/",
		"/calendar/#month=2026-09",
		"/weeknotes/",
		"/weeknotes/2026/44/",
	]) {
		assert.equal(belongsToApp(href, "calendar"), true, href);
	}
	assert.equal(belongsToApp("/notes/", "calendar"), false);
	const desktop = createDesktopState();
	desktop.visit("calendar", "/weeknotes/2026/44/");
	assert.equal(desktop.state.sessions.calendar?.href, "/weeknotes/2026/44/");
});

test("whoami sessions include about me and facet routes", () => {
	for (const href of ["/whoami/", "/whoami/a-software-developer/", "/whoami/an-army-brat/"]) {
		assert.equal(belongsToApp(href, "whoami"), true, href);
	}
	assert.equal(belongsToApp("/notes/", "whoami"), false);
	const desktop = createDesktopState();
	desktop.visit("whoami", "/whoami/a-software-developer/");
	assert.equal(desktop.state.sessions.whoami?.href, "/whoami/a-software-developer/");
});
