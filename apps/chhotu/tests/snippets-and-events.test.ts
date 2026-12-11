import assert from "node:assert/strict";
import { test } from "node:test";
import {
	formatEventDateRange,
	isHttpUrl,
	isValidDateString,
	parseSnippetMarkdown,
} from "../src/lib/editor-utils.ts";
import { buildEventChanges, validateEventInput, type EventsSnapshot } from "../src/lib/events.ts";
import { buildSnippetChanges, type SnippetsSnapshot } from "../src/lib/github.ts";

const HEAD = "a".repeat(40);
const REQUEST_ID = "12345678-1234-4123-8123-123456789abc";

function decodeBase64(b64: string) {
	return Buffer.from(b64, "base64").toString("utf8");
}

function makeSnippetsSnapshot(): SnippetsSnapshot {
	return {
		head: HEAD,
		collections: [
			{
				folder: "mine",
				type: "text",
				name: "my own words",
				description: "words",
				permalink: "thoughts",
			},
			{
				folder: "quotes",
				type: "text",
				name: "saved quotes",
				description: "quotes",
				permalink: "quotes",
			},
			{
				folder: "signs",
				type: "photos",
				name: "there will be signs",
				description: "signs",
				permalink: "signs",
			},
			{
				folder: "frames",
				type: "photos",
				name: "frames",
				description: "other photos",
				permalink: "frames",
			},
		],
		snippets: [
			{
				epoch: 1768006980,
				collection: "mine",
				type: "text",
				body: "hello world",
			},
			{
				epoch: 1795271040,
				collection: "signs",
				type: "photos",
				body: "no honking",
				imagePath: "./images/1795271040.jpg",
				imageFile: "1795271040.jpg",
				imageAlt: 'A "No Honking" sign',
			},
		],
		files: new Set([
			"content/snippets/mine",
			"content/snippets/mine/_collection.json",
			"content/snippets/mine/1768006980.md",
			"content/snippets/quotes",
			"content/snippets/quotes/_collection.json",
			"content/snippets/signs",
			"content/snippets/signs/_collection.json",
			"content/snippets/signs/1795271040.md",
			"content/snippets/signs/images/1795271040.jpg",
			"content/snippets/frames",
			"content/snippets/frames/_collection.json",
		]),
		imageOids: new Map([["content/snippets/signs/images/1795271040.jpg", "b".repeat(40)]]),
	};
}

function makeEventsSnapshot(): EventsSnapshot {
	return {
		head: HEAD,
		events: [
			{
				slug: "indiafoss-2026",
				name: "IndiaFOSS 2026",
				fromDate: "2026-09-26",
				toDate: "2026-09-27",
				link: "https://fossunited.org/indiafoss/2026/",
			},
		],
		files: new Set([
			"content/computer/events/_example.json",
			"content/computer/events/indiafoss-2026.json",
		]),
	};
}

test("parseSnippetMarkdown parses plain text and YAML frontmatter formats", () => {
	assert.deepEqual(parseSnippetMarkdown("just words\n"), { body: "just words" });

	const unquoted = `---
image: ./images/1795271040.jpg
imageAlt: A "No Honking" sign on the footpath.
---

i don't think people were happy about this one.
`;
	assert.deepEqual(parseSnippetMarkdown(unquoted), {
		image: "./images/1795271040.jpg",
		imageAlt: 'A "No Honking" sign on the footpath.',
		body: "i don't think people were happy about this one.",
	});

	const quoted = `---
image: "./images/1795271040.png"
imageAlt: "line 1\\nline 2 \\"quoted\\""
---
`;
	assert.deepEqual(parseSnippetMarkdown(quoted), {
		image: "./images/1795271040.png",
		imageAlt: 'line 1\nline 2 "quoted"',
		body: "",
	});
});

test("date and URL helpers validate properly", () => {
	assert.equal(isValidDateString("2026-10-17"), true);
	assert.equal(isValidDateString("2024-02-29"), true);
	assert.equal(isValidDateString("2026-02-29"), false);
	assert.equal(isValidDateString("2026-13-01"), false);
	assert.equal(isValidDateString("2026-1-1"), false);

	assert.equal(isHttpUrl("https://blr.indiewebclub.org/"), true);
	assert.equal(isHttpUrl("http://example.com"), true);
	assert.equal(isHttpUrl("javascript:alert(1)"), false);
	assert.equal(isHttpUrl("not a url"), false);

	assert.equal(formatEventDateRange("2026-10-17", "2026-10-17"), "Oct 17, 2026");
	assert.equal(formatEventDateRange("2026-09-26", "2026-09-27"), "Sep 26 – Sep 27, 2026");
	assert.equal(formatEventDateRange("2026-12-30", "2027-01-02"), "Dec 30, 2026 – Jan 2, 2027");
});

test("buildSnippetChanges edits a text snippet in-place", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1768006980,
			collection: "mine",
			original: { collection: "mine", epoch: 1768006980 },
			body: "updated words",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.equal(deletions.length, 0);
	assert.equal(additions.length, 1);
	assert.equal(additions[0].path, "content/snippets/mine/1768006980.md");
	assert.equal(decodeBase64(additions[0].contents), "updated words\n");
});

test("buildSnippetChanges moves a text snippet across collections and timestamps", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1768007000,
			collection: "quotes",
			original: { collection: "mine", epoch: 1768006980 },
			body: "moved quote",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.deepEqual(
		additions.map((a) => a.path),
		["content/snippets/quotes/1768007000.md"]
	);
	assert.deepEqual(deletions, [{ path: "content/snippets/mine/1768006980.md" }]);
});

test("buildSnippetChanges rejects timestamp collision with another snippet when editing", () => {
	const snapshot = makeSnippetsSnapshot();
	assert.throws(
		() =>
			buildSnippetChanges(
				{
					epoch: 1795271040,
					collection: "mine",
					original: { collection: "mine", epoch: 1768006980 },
					body: "colliding",
					expectedHead: HEAD,
					requestId: REQUEST_ID,
				},
				snapshot
			),
		/already uses this timestamp/
	);
});

test("buildSnippetChanges edits a photo snippet in-place without re-uploading photo", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1795271040,
			collection: "signs",
			original: { collection: "signs", epoch: 1795271040 },
			body: "updated caption",
			imageAlt: "Updated alt description",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.equal(deletions.length, 0);
	assert.equal(additions.length, 1);
	assert.equal(additions[0].path, "content/snippets/signs/1795271040.md");
	const md = decodeBase64(additions[0].contents);
	assert.match(md, /image: "\.\/images\/1795271040\.jpg"/);
	assert.match(md, /imageAlt: "Updated alt description"/);
	assert.match(md, /\n\nupdated caption\n$/);
});

test("buildSnippetChanges moves a photo snippet and copies its existing image blob", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1795272000,
			collection: "frames",
			original: { collection: "signs", epoch: 1795271040 },
			body: "",
			imageAlt: "Moved photo alt",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot,
		"ZmFrZS1pbWFnZQ=="
	);
	assert.deepEqual(
		additions.map((a) => a.path),
		["content/snippets/frames/images/1795272000.jpg", "content/snippets/frames/1795272000.md"]
	);
	assert.deepEqual(deletions, [
		{ path: "content/snippets/signs/images/1795271040.jpg" },
		{ path: "content/snippets/signs/1795271040.md" },
	]);
});

test("buildSnippetChanges removes old image when moving photo snippet to text collection", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1795271040,
			collection: "mine",
			original: { collection: "signs", epoch: 1795271040 },
			body: "converted to text",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.deepEqual(
		additions.map((a) => a.path),
		["content/snippets/mine/1795271040.md"]
	);
	assert.deepEqual(deletions, [
		{ path: "content/snippets/signs/images/1795271040.jpg" },
		{ path: "content/snippets/signs/1795271040.md" },
	]);
});

test("event validation and buildEventChanges create, edit, rename, and reject conflicts", () => {
	const snapshot = makeEventsSnapshot();

	const created = buildEventChanges(
		{
			slug: "indiewebclub-2026-10-17",
			name: "IndieWebClub",
			fromDate: "2026-10-17",
			toDate: "2026-10-17",
			link: "https://blr.indiewebclub.org/",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.equal(created.deletions.length, 0);
	assert.equal(created.additions[0].path, "content/computer/events/indiewebclub-2026-10-17.json");
	assert.equal(
		decodeBase64(created.additions[0].contents),
		'{\n\t"name": "IndieWebClub",\n\t"fromDate": "2026-10-17",\n\t"toDate": "2026-10-17",\n\t"link": "https://blr.indiewebclub.org/"\n}\n'
	);

	const editedInPlace = buildEventChanges(
		{
			slug: "indiafoss-2026",
			originalSlug: "indiafoss-2026",
			name: "IndiaFOSS 2026 (BLR)",
			fromDate: "2026-09-26",
			toDate: "2026-09-27",
			link: "https://fossunited.org/indiafoss/2026/",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.equal(editedInPlace.deletions.length, 0);
	assert.equal(editedInPlace.additions[0].path, "content/computer/events/indiafoss-2026.json");

	const renamed = buildEventChanges(
		{
			slug: "indiafoss-2026-bengaluru",
			originalSlug: "indiafoss-2026",
			name: "IndiaFOSS 2026",
			fromDate: "2026-09-26",
			toDate: "2026-09-27",
			link: "https://fossunited.org/indiafoss/2026/",
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.deepEqual(
		renamed.additions.map((a) => a.path),
		["content/computer/events/indiafoss-2026-bengaluru.json"]
	);
	assert.deepEqual(renamed.deletions, [{ path: "content/computer/events/indiafoss-2026.json" }]);

	assert.throws(
		() =>
			buildEventChanges(
				{
					slug: "indiafoss-2026",
					name: "Duplicate",
					fromDate: "2026-09-26",
					toDate: "2026-09-26",
					link: "https://example.com",
					expectedHead: HEAD,
					requestId: REQUEST_ID,
				},
				snapshot
			),
		/already exists/
	);

	assert.throws(
		() =>
			validateEventInput({
				slug: "bad-range",
				name: "Bad Range",
				fromDate: "2026-10-17",
				toDate: "2026-10-16",
				link: "https://example.com",
				expectedHead: HEAD,
				requestId: REQUEST_ID,
			}),
		/on or after/
	);

	assert.throws(
		() =>
			validateEventInput({
				slug: "_template",
				name: "Template",
				fromDate: "2026-10-17",
				toDate: "2026-10-17",
				link: "https://example.com",
				expectedHead: HEAD,
				requestId: REQUEST_ID,
			}),
		/lowercase filename slug/
	);
});
