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
				name: "my own words",
				description: "words",
				permalink: "thoughts",
			},
			{
				folder: "quotes",
				name: "saved quotes",
				description: "quotes",
				permalink: "quotes",
			},
			{
				folder: "signs",
				name: "there will be signs",
				description: "signs",
				permalink: "signs",
			},
			{
				folder: "frames",
				name: "frames",
				description: "other photos",
				permalink: "frames",
			},
		],
		snippets: [
			{
				epoch: 1768006980,
				collection: "mine",
				body: "hello world",
				attachments: [],
			},
			{
				epoch: 1795271040,
				collection: "signs",
				body: "no honking",
				attachments: [
					{
						path: "./images/1795271040.jpg",
						file: "1795271040.jpg",
						alt: 'A "No Honking" sign',
					},
				],
			},
			{
				epoch: 1795271500,
				collection: "signs",
				body: "two signs",
				attachments: [
					{
						path: "./images/1795271500-1.jpg",
						file: "1795271500-1.jpg",
						alt: "First sign",
					},
					{
						path: "./images/1795271500-2.jpg",
						file: "1795271500-2.jpg",
						alt: "Second sign",
					},
				],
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
			"content/snippets/signs/1795271500.md",
			"content/snippets/signs/images/1795271500-1.jpg",
			"content/snippets/signs/images/1795271500-2.jpg",
			"content/snippets/frames",
			"content/snippets/frames/_collection.json",
		]),
		imageOids: new Map([
			["content/snippets/signs/images/1795271040.jpg", "b".repeat(40)],
			["content/snippets/signs/images/1795271500-1.jpg", "c".repeat(40)],
			["content/snippets/signs/images/1795271500-2.jpg", "d".repeat(40)],
		]),
	};
}

// 1x1 transparent PNG
const TINY_PNG_BASE64 =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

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

test("parseSnippetMarkdown parses plain text and attachments YAML frontmatter", () => {
	assert.deepEqual(parseSnippetMarkdown("just words\n"), { attachments: [], body: "just words" });

	const unquoted = `---
attachments:
  - src: ./images/1795271040.jpg
    alt: A "No Honking" sign on the footpath.
---

i don't think people were happy about this one.
`;
	assert.deepEqual(parseSnippetMarkdown(unquoted), {
		attachments: [
			{
				src: "./images/1795271040.jpg",
				alt: 'A "No Honking" sign on the footpath.',
			},
		],
		body: "i don't think people were happy about this one.",
	});

	const multiQuoted = `---
attachments:
  - src: "./images/1795271040-1.png"
    alt: "line 1\\nline 2 \\"quoted\\""
  - src: './images/1795271040-2.jpg'
    alt: 'it''s another photo'
---
`;
	assert.deepEqual(parseSnippetMarkdown(multiQuoted), {
		attachments: [
			{
				src: "./images/1795271040-1.png",
				alt: 'line 1\nline 2 "quoted"',
			},
			{
				src: "./images/1795271040-2.jpg",
				alt: "it's another photo",
			},
		],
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
			attachments: [{ existingFile: "1795271040.jpg", alt: "Updated alt description" }],
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.equal(deletions.length, 0);
	assert.equal(additions.length, 1);
	assert.equal(additions[0].path, "content/snippets/signs/1795271040.md");
	const md = decodeBase64(additions[0].contents);
	assert.match(
		md,
		/attachments:\n  - src: "\.\/images\/1795271040\.jpg"\n    alt: "Updated alt description"/
	);
	assert.match(md, /\n\nupdated caption\n$/);
});

test("buildSnippetChanges allows attaching multiple photos in any collection", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1795273000,
			collection: "mine",
			body: "notes with photos",
			attachments: [
				{ base64: TINY_PNG_BASE64, alt: "First photo" },
				{ base64: TINY_PNG_BASE64, alt: "Second photo" },
			],
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.equal(deletions.length, 0);
	assert.deepEqual(
		additions.map((a) => a.path),
		[
			"content/snippets/mine/images/1795273000-1.png",
			"content/snippets/mine/images/1795273000-2.png",
			"content/snippets/mine/1795273000.md",
		]
	);
	const md = decodeBase64(additions[2].contents);
	assert.match(md, /src: "\.\/images\/1795273000-1\.png"/);
	assert.match(md, /src: "\.\/images\/1795273000-2\.png"/);
});

test("buildSnippetChanges moves a multi-photo snippet and copies kept image blobs", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1795272000,
			collection: "frames",
			original: { collection: "signs", epoch: 1795271500 },
			body: "",
			attachments: [
				{ existingFile: "1795271500-2.jpg", alt: "Reordered second" },
				{ existingFile: "1795271500-1.jpg", alt: "Reordered first" },
			],
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot,
		new Map([
			["1795271500-1.jpg", "ZmFrZS0x"],
			["1795271500-2.jpg", "ZmFrZS0y"],
		])
	);
	assert.deepEqual(
		additions.map((a) => a.path),
		[
			"content/snippets/frames/images/1795272000-1.jpg",
			"content/snippets/frames/images/1795272000-2.jpg",
			"content/snippets/frames/1795272000.md",
		]
	);
	assert.deepEqual(deletions, [
		{ path: "content/snippets/signs/images/1795271500-1.jpg" },
		{ path: "content/snippets/signs/images/1795271500-2.jpg" },
		{ path: "content/snippets/signs/1795271500.md" },
	]);
});

test("buildSnippetChanges deletes removed images when converting photo snippet to text-only", () => {
	const snapshot = makeSnippetsSnapshot();
	const { additions, deletions } = buildSnippetChanges(
		{
			epoch: 1795271040,
			collection: "mine",
			original: { collection: "signs", epoch: 1795271040 },
			body: "converted to text",
			attachments: [],
			expectedHead: HEAD,
			requestId: REQUEST_ID,
		},
		snapshot
	);
	assert.deepEqual(
		additions.map((a) => a.path),
		["content/snippets/mine/1795271040.md"]
	);
	assert.equal(decodeBase64(additions[0].contents), "converted to text\n");
	assert.deepEqual(deletions, [
		{ path: "content/snippets/signs/images/1795271040.jpg" },
		{ path: "content/snippets/signs/1795271040.md" },
	]);
});

test("buildSnippetChanges rejects >4 attachments and empty snippets", () => {
	const snapshot = makeSnippetsSnapshot();
	assert.throws(
		() =>
			buildSnippetChanges(
				{
					epoch: 1795274000,
					collection: "mine",
					body: "   ",
					attachments: [],
					expectedHead: HEAD,
					requestId: REQUEST_ID,
				},
				snapshot
			),
		/write something or attach at least one photo/
	);
	assert.throws(
		() =>
			buildSnippetChanges(
				{
					epoch: 1795274000,
					collection: "mine",
					body: "too many",
					attachments: Array.from({ length: 5 }, (_, i) => ({
						base64: TINY_PNG_BASE64,
						alt: `Photo ${i + 1}`,
					})),
					expectedHead: HEAD,
					requestId: REQUEST_ID,
				},
				snapshot
			),
		/at most 4 photos/
	);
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
