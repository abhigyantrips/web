import assert from "node:assert/strict";
import { test } from "node:test";
import {
	formatPlaceLabel,
	formatProjectDateRange,
	formatProjectDuration,
	getProjectPlaceFolders,
	projectTagSlug,
	resolveProjectIcon,
	sortProjects,
} from "../src/projects.ts";

test("resolveProjectIcon maps known legacy iconUrl paths and falls back safely", () => {
	assert.equal(resolveProjectIcon("/icons/pizza.svg"), "pizza");
	assert.equal(resolveProjectIcon("/icons/paint-bucket.svg"), "paint-bucket");
	assert.equal(resolveProjectIcon("/icons/grinning-squinting-emoji.svg"), "smiley");
	assert.equal(resolveProjectIcon("/icons/unknown.svg"), "default");
	assert.equal(resolveProjectIcon(undefined), "default");
});

test("getProjectPlaceFolders returns only populated places with Personal first", () => {
	const folders = getProjectPlaceFolders([
		{ data: { place: "university" } },
		{ data: { place: "personal" } },
		{ data: { place: "university" } },
		{ data: { place: "peacefulfoundation.org" } },
	]);
	assert.deepEqual(
		folders.map((f) => [f.id, f.label, f.count]),
		[
			["personal", "Personal", 1],
			["university", "University", 2],
			["peacefulfoundation.org", "peacefulfoundation.org", 1],
		]
	);
	assert.equal(formatPlaceLabel("personal"), "Personal");
});

test("sortProjects sorts by endDate descending, then startDate descending", () => {
	const items = [
		{ id: "older", data: { startDate: new Date("2024-01-01"), endDate: new Date("2024-06-01") } },
		{
			id: "same-end-earlier-start",
			data: { startDate: new Date("2024-09-01"), endDate: new Date("2025-03-01") },
		},
		{
			id: "same-end-later-start",
			data: { startDate: new Date("2025-03-01"), endDate: new Date("2025-03-01") },
		},
	];
	assert.deepEqual(
		sortProjects(items).map((i) => i.id),
		["same-end-later-start", "same-end-earlier-start", "older"]
	);
});

test("formatProjectDateRange and formatProjectDuration format spans cleanly", () => {
	assert.equal(
		formatProjectDateRange(new Date("2025-03-01"), new Date("2025-03-01")),
		"somewhere in March 2025"
	);
	assert.equal(
		formatProjectDateRange(new Date("2024-09-01"), new Date("2025-03-01")),
		"September 2024 – March 2025"
	);
	assert.equal(formatProjectDuration(new Date("2025-03-01"), new Date("2025-03-01")), "1 mo");
	assert.equal(formatProjectDuration(new Date("2024-09-01"), new Date("2025-03-01")), "7 mos");
	assert.equal(formatProjectDuration(new Date("2022-10-01"), new Date("2024-02-01")), "1 yr 5 mos");
	assert.equal(projectTagSlug("projects/full-stack"), "full-stack");
});
