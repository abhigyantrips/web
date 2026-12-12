import { BRANCH, CONTENT_ROOT, OWNER, REPO, SLUG } from "./config.ts";
import { parseSnippetMarkdown } from "./editor-utils.ts";
import { AppError } from "./errors.ts";
import { validatePhoto } from "./photo.ts";
import { MAX_ATTACHMENTS, MAX_TOTAL_IMAGE_BYTES } from "./publish-limits.ts";

export interface Collection {
	folder: string;
	name: string;
	description: string;
	permalink: string;
}
export interface ExistingAttachment {
	path: string;
	file?: string;
	alt: string;
}
export interface ExistingSnippet {
	epoch: number;
	collection: string;
	body: string;
	attachments: ExistingAttachment[];
}
export interface Snapshot {
	head: string;
	collections: Collection[];
	files: Set<string>;
}
export interface SnippetsSnapshot extends Snapshot {
	snippets: ExistingSnippet[];
	imageOids: Map<string, string>;
}
export type PublishAttachmentInput =
	| { existingFile: string; alt: string }
	| { base64: string; alt: string };
export interface PublishInput {
	epoch: number;
	body: string;
	collection: string;
	original?: { collection: string; epoch: number };
	newCollection?: { name: string; description: string; permalink: string };
	attachments?: PublishAttachmentInput[];
	expectedHead: string;
	requestId: string;
}
export interface PublishedCommit {
	oid: string;
	url: string;
	signature: { isValid: boolean; state: string; wasSignedByGitHub: boolean } | null;
}
export interface FileAddition {
	path: string;
	contents: string;
}
export interface FileDeletion {
	path: string;
}
export const repoPath = `/repos/${OWNER}/${REPO}`;
export const SAFE_IMAGE_FILE = /^[a-zA-Z0-9._-]+\.(?:jpg|jpeg|png)$/i;

export async function github<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
	const response = await fetch(`https://api.github.com${path}`, {
		...init,
		signal: AbortSignal.timeout(20_000),
		headers: {
			Accept: "application/vnd.github+json",
			Authorization: `Bearer ${token}`,
			"User-Agent": "chhotu",
			"X-GitHub-Api-Version": "2022-11-28",
			...init.headers,
		},
	});
	if (response.status === 401)
		throw new AppError(401, "your GitHub session expired. sign in again; your draft is safe.");
	if (response.status === 403 || response.status === 429)
		throw new AppError(
			403,
			"GitHub refused this request. check app permissions or rate limits, then try again."
		);
	if (!response.ok)
		throw new AppError(
			502,
			"GitHub couldn’t complete this request. your draft is safe; please try again."
		);
	return response.json() as Promise<T>;
}
export async function getBranchHead(token: string): Promise<string> {
	const ref = await github<{ object: { sha: string } }>(
		token,
		`${repoPath}/git/ref/heads/${BRANCH}`
	);
	return ref.object.sha;
}
export function toBase64(value: string) {
	const bytes = new TextEncoder().encode(value);
	let binary = "";
	for (let i = 0; i < bytes.length; i += 8192)
		binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(binary);
}
function yamlScalar(text: string) {
	// JSON double-quoted scalars are valid YAML; escape Unicode line separators too.
	return JSON.stringify(text).replace(
		/[\u0085\u2028\u2029]/g,
		(c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`
	);
}
function extractImageFile(imagePath: string | undefined): string | undefined {
	if (!imagePath) return undefined;
	const match = imagePath.match(/^(?:\.\/)?images\/([^/]+)$/);
	if (!match || !SAFE_IMAGE_FILE.test(match[1])) return undefined;
	return match[1];
}
interface GraphQLTreeEntry {
	name: string;
	type: string;
	oid: string;
	object?: {
		text?: string | null;
		entries?: GraphQLTreeEntry[];
	} | null;
}
export async function getSnippetsSnapshot(token: string): Promise<SnippetsSnapshot> {
	const head = await getBranchHead(token);
	const result = await github<{
		data?: {
			repository?: {
				object?: {
					entries?: GraphQLTreeEntry[];
				} | null;
			} | null;
		};
		errors?: { message: string }[];
	}>(token, "/graphql", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			query: `query SnippetsSnapshot($owner: String!, $repo: String!, $expr: String!) {
				repository(owner: $owner, name: $repo) {
					object(expression: $expr) {
						... on Tree {
							entries {
								name
								type
								oid
								object {
									... on Tree {
										entries {
											name
											type
											oid
											object {
												... on Blob { text }
												... on Tree {
													entries {
														name
														type
														oid
													}
												}
											}
										}
									}
								}
							}
						}
					}
				}
			}`,
			variables: {
				owner: OWNER,
				repo: REPO,
				expr: `${head}:${CONTENT_ROOT}`,
			},
		}),
	});
	if (result.errors?.length)
		throw new AppError(
			502,
			"GitHub couldn’t read the snippets folder. your draft is safe; please try again."
		);
	const rootEntries = result.data?.repository?.object?.entries ?? [];
	const files = new Set<string>();
	const imageOids = new Map<string, string>();
	const collections: Collection[] = [];
	const rawSnippets: { folder: string; epoch: number; text: string }[] = [];

	for (const entry of rootEntries) {
		const folderPath = `${CONTENT_ROOT}/${entry.name}`;
		files.add(folderPath);
		if (entry.type !== "tree") continue;
		const folderEntries = entry.object?.entries ?? [];
		for (const item of folderEntries) {
			const itemPath = `${folderPath}/${item.name}`;
			files.add(itemPath);
			if (item.type === "blob" && item.name === "_collection.json") {
				if (typeof item.object?.text !== "string")
					throw new AppError(502, "couldn’t read collection metadata.");
				let data: Record<string, unknown>;
				try {
					data = JSON.parse(item.object.text);
				} catch {
					throw new AppError(
						502,
						"a collection has invalid metadata. fix it in the main site before publishing."
					);
				}
				if (
					typeof data.name !== "string" ||
					!data.name.trim() ||
					typeof data.description !== "string" ||
					!data.description.trim() ||
					typeof data.permalink !== "string" ||
					!SLUG.test(data.permalink)
				)
					throw new AppError(
						502,
						"a collection has invalid metadata. fix it in the main site before publishing."
					);
				collections.push({
					folder: entry.name,
					name: data.name,
					description: data.description,
					permalink: data.permalink,
				});
			} else if (item.type === "blob" && /^\d{10}\.md$/.test(item.name)) {
				if (typeof item.object?.text === "string") {
					rawSnippets.push({
						folder: entry.name,
						epoch: Number(item.name.slice(0, -3)),
						text: item.object.text,
					});
				}
			} else if (item.type === "tree" && item.name === "images") {
				for (const img of item.object?.entries ?? []) {
					const imgPath = `${itemPath}/${img.name}`;
					files.add(imgPath);
					if (img.type === "blob") imageOids.set(imgPath, img.oid);
				}
			}
		}
	}

	if (new Set(collections.map((c) => c.permalink)).size !== collections.length)
		throw new AppError(
			502,
			"duplicate collection permalinks found. fix them in the main site first."
		);

	const collectionMap = new Map(collections.map((c) => [c.folder, c]));
	const snippets: ExistingSnippet[] = [];
	for (const raw of rawSnippets) {
		const col = collectionMap.get(raw.folder);
		if (!col) continue;
		const parsed = parseSnippetMarkdown(raw.text);
		snippets.push({
			epoch: raw.epoch,
			collection: raw.folder,
			body: parsed.body,
			attachments: parsed.attachments.map((attachment) => {
				const file = extractImageFile(attachment.src);
				return {
					path: attachment.src,
					...(file ? { file } : {}),
					alt: attachment.alt,
				};
			}),
		});
	}

	return {
		head,
		collections: collections.sort((a, b) => a.name.localeCompare(b.name)),
		snippets: snippets.sort((a, b) => b.epoch - a.epoch),
		files,
		imageOids,
	};
}
export async function getSnapshot(token: string): Promise<Snapshot> {
	const { head, collections, files } = await getSnippetsSnapshot(token);
	return { head, collections, files };
}
export async function getSnippetImage(
	token: string,
	collection: string,
	file: string
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
	if (!SLUG.test(collection) || collection.length > 80 || !SAFE_IMAGE_FILE.test(file))
		throw new AppError(400, "invalid image path.");
	const path = `${CONTENT_ROOT}/${collection}/images/${file}`;
	const response = await fetch(
		`https://api.github.com${repoPath}/contents/${encodeURIComponent(path).replaceAll("%2F", "/")}?ref=${encodeURIComponent(BRANCH)}`,
		{
			signal: AbortSignal.timeout(20_000),
			headers: {
				Accept: "application/vnd.github.raw+json",
				Authorization: `Bearer ${token}`,
				"User-Agent": "chhotu",
				"X-GitHub-Api-Version": "2022-11-28",
			},
		}
	);
	if (response.status === 401)
		throw new AppError(401, "your GitHub session expired. sign in again; your draft is safe.");
	if (response.status === 404) throw new AppError(404, "photo not found.");
	if (!response.ok) throw new AppError(502, "couldn’t load that photo from GitHub.");
	const contentType = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
	return { bytes: await response.arrayBuffer(), contentType };
}
export function validatePublish(value: unknown): PublishInput {
	if (!value || typeof value !== "object") throw new AppError(400, "invalid snippet.");
	const input = value as PublishInput;
	if (!Number.isInteger(input.epoch) || !/^\d{10}$/.test(String(input.epoch)))
		throw new AppError(400, "choose a valid date with a 10-digit epoch timestamp.");
	if (
		typeof input.body !== "string" ||
		new TextEncoder().encode(input.body).length > 100_000 ||
		input.body.includes("\0")
	)
		throw new AppError(400, "write something first, using at most 100 KB of Markdown.");
	// Content must remain a Markdown body: Astro's frontmatter may not redefine collection/date.
	if (/^\s*---(?:\r?\n|$)/.test(input.body))
		throw new AppError(400, "start with your words rather than a YAML frontmatter block.");
	if (
		typeof input.collection !== "string" ||
		!SLUG.test(input.collection) ||
		input.collection.length > 80
	)
		throw new AppError(400, "choose a valid collection.");
	if (typeof input.expectedHead !== "string" || !/^[a-f0-9]{40}$/.test(input.expectedHead))
		throw new AppError(400, "refresh your collections before publishing.");
	if (typeof input.requestId !== "string" || !/^[a-f0-9-]{36}$/.test(input.requestId))
		throw new AppError(400, "invalid publish request. reload and try again.");
	if (input.original !== undefined) {
		const orig = input.original;
		if (
			!orig ||
			typeof orig !== "object" ||
			typeof orig.collection !== "string" ||
			!SLUG.test(orig.collection) ||
			orig.collection.length > 80 ||
			!Number.isInteger(orig.epoch) ||
			!/^\d{10}$/.test(String(orig.epoch))
		)
			throw new AppError(400, "invalid original snippet reference.");
	}
	if (input.newCollection !== undefined) {
		const c = input.newCollection;
		if (
			!c ||
			typeof c.name !== "string" ||
			!c.name.trim() ||
			c.name.trim().length > 120 ||
			typeof c.description !== "string" ||
			!c.description.trim() ||
			c.description.trim().length > 500 ||
			typeof c.permalink !== "string" ||
			!SLUG.test(c.permalink) ||
			c.permalink.length > 80 ||
			input.collection !== c.permalink ||
			c.name.trim().startsWith("@")
		)
			throw new AppError(400, "give your collection a name, description, and lowercase permalink.");
	}
	if (input.attachments !== undefined) {
		if (!Array.isArray(input.attachments) || input.attachments.length > MAX_ATTACHMENTS)
			throw new AppError(400, `attach at most ${MAX_ATTACHMENTS} photos.`);
		const seenExisting = new Set<string>();
		for (const item of input.attachments) {
			if (!item || typeof item !== "object") throw new AppError(400, "invalid photo attachment.");
			if (
				typeof item.alt !== "string" ||
				!item.alt.trim() ||
				item.alt.length > 4000 ||
				item.alt.includes("\0")
			)
				throw new AppError(
					400,
					"describe every photo with nonempty alt text (at most 4,000 characters)."
				);
			const hasExisting = "existingFile" in item && item.existingFile !== undefined;
			const hasBase64 = "base64" in item && item.base64 !== undefined;
			if (hasExisting === hasBase64) throw new AppError(400, "invalid photo attachment.");
			if (hasExisting) {
				if (typeof item.existingFile !== "string" || !SAFE_IMAGE_FILE.test(item.existingFile))
					throw new AppError(400, "invalid existing photo reference.");
				if (seenExisting.has(item.existingFile))
					throw new AppError(400, "duplicate existing photo attachment.");
				seenExisting.add(item.existingFile);
			}
		}
	}
	return input;
}
function allocateImageFilename(
	collection: string,
	epoch: number,
	extension: string,
	totalAttachments: number,
	blockedPaths: Set<string>
): { filename: string; path: string } {
	const candidates: string[] = [];
	if (totalAttachments === 1) candidates.push(`${epoch}.${extension}`);
	for (let index = 1; index <= 99; index++) candidates.push(`${epoch}-${index}.${extension}`);
	for (const filename of candidates) {
		const path = `${CONTENT_ROOT}/${collection}/images/${filename}`;
		if (!blockedPaths.has(path)) {
			blockedPaths.add(path);
			return { filename, path };
		}
	}
	throw new AppError(409, "an image already uses this timestamp.");
}
export function buildSnippetChanges(
	input: PublishInput,
	snapshot: SnippetsSnapshot,
	existingImageBlobs: Map<string, string> = new Map()
): { additions: FileAddition[]; deletions: FileDeletion[] } {
	validatePublish(input);
	const additions: FileAddition[] = [];
	const deletions: FileDeletion[] = [];
	const isEdit = input.original !== undefined;
	const oldMdPath = isEdit
		? `${CONTENT_ROOT}/${input.original!.collection}/${input.original!.epoch}.md`
		: undefined;
	const newMdPath = `${CONTENT_ROOT}/${input.collection}/${input.epoch}.md`;

	let oldSnippet: ExistingSnippet | undefined;
	const oldImageByFile = new Map<string, { path: string; repoPath: string }>();
	if (isEdit) {
		oldSnippet = snapshot.snippets.find(
			(s) => s.collection === input.original!.collection && s.epoch === input.original!.epoch
		);
		if (!oldMdPath || !snapshot.files.has(oldMdPath) || !oldSnippet)
			throw new AppError(409, "that snippet no longer exists. the list has been refreshed.");
		for (const attachment of oldSnippet.attachments) {
			if (!attachment.file) continue;
			const repoPathCandidate = `${CONTENT_ROOT}/${input.original!.collection}/images/${attachment.file}`;
			if (snapshot.files.has(repoPathCandidate)) {
				oldImageByFile.set(attachment.file, {
					path: attachment.path,
					repoPath: repoPathCandidate,
				});
			}
		}
	}

	if (
		snapshot.files.has(`${CONTENT_ROOT}/${input.collection}`) &&
		!snapshot.collections.some((c) => c.folder === input.collection)
	)
		throw new AppError(409, "that folder already exists. choose another permalink.");

	const hasEpochCollision = [...snapshot.files].some(
		(path) => path.endsWith(`/${input.epoch}.md`) && path !== oldMdPath
	);
	if (hasEpochCollision)
		throw new AppError(
			409,
			"a snippet already uses this timestamp. check it before choosing another time.",
			`https://github.com/${OWNER}/${REPO}/search?q=${input.epoch}`
		);

	if (input.newCollection) {
		if (
			snapshot.collections.some(
				(c) => c.folder === input.collection || c.permalink === input.newCollection!.permalink
			)
		)
			throw new AppError(
				409,
				"that collection or permalink already exists. choose it from the list or use another permalink."
			);
		const { name, description, permalink } = input.newCollection;
		additions.push({
			path: `${CONTENT_ROOT}/${input.collection}/_collection.json`,
			contents: toBase64(
				JSON.stringify({ name: name.trim(), description: description.trim(), permalink }, null, 2) +
					"\n"
			),
		});
	} else if (!snapshot.collections.some((c) => c.folder === input.collection))
		throw new AppError(400, "that collection no longer exists. refresh and choose another.");

	const attachmentsInput = input.attachments ?? [];
	const trimmedBody = input.body.trim();
	if (!trimmedBody && attachmentsInput.length === 0)
		throw new AppError(400, "write something or attach at least one photo.");

	const sameLocation =
		isEdit &&
		input.collection === input.original!.collection &&
		input.epoch === input.original!.epoch;
	const oldRepoPaths = new Set([...oldImageByFile.values()].map((item) => item.repoPath));
	const keptInPlacePaths = new Set<string>();
	for (const item of attachmentsInput) {
		if ("existingFile" in item) {
			const existing = oldImageByFile.get(item.existingFile);
			if (!isEdit || !existing)
				throw new AppError(400, "that existing photo no longer belongs to this snippet.");
			if (sameLocation) keptInPlacePaths.add(existing.repoPath);
		}
	}

	// Block any path in the repo that is not being vacated by this edit, plus kept-in-place files.
	const blockedPaths = new Set<string>();
	for (const filePath of snapshot.files) {
		if (!oldRepoPaths.has(filePath) || keptInPlacePaths.has(filePath)) {
			blockedPaths.add(filePath);
		}
	}

	const frontmatterAttachments: { src: string; alt: string }[] = [];
	const addedPaths = new Set<string>();
	let totalUploadedBytes = 0;

	for (const item of attachmentsInput) {
		if ("existingFile" in item) {
			const existing = oldImageByFile.get(item.existingFile)!;
			if (sameLocation) {
				frontmatterAttachments.push({ src: existing.path, alt: item.alt.trim() });
			} else {
				const blobBase64 = existingImageBlobs.get(item.existingFile);
				if (!blobBase64)
					throw new AppError(502, "couldn’t copy an existing photo to the new location.");
				const extMatch = item.existingFile.match(/\.(jpg|jpeg|png)$/i);
				const extension = extMatch ? extMatch[1].toLowerCase() : "jpg";
				const { filename, path } = allocateImageFilename(
					input.collection,
					input.epoch,
					extension,
					attachmentsInput.length,
					blockedPaths
				);
				additions.push({ path, contents: blobBase64 });
				addedPaths.add(path);
				frontmatterAttachments.push({ src: `./images/${filename}`, alt: item.alt.trim() });
			}
		} else {
			const photo = validatePhoto({ base64: item.base64 });
			totalUploadedBytes += photo.byteLength;
			if (totalUploadedBytes > MAX_TOTAL_IMAGE_BYTES)
				throw new AppError(413, "total photo upload size exceeds 20 MiB.");
			const { filename, path } = allocateImageFilename(
				input.collection,
				input.epoch,
				photo.extension,
				attachmentsInput.length,
				blockedPaths
			);
			additions.push({ path, contents: photo.contents });
			addedPaths.add(path);
			frontmatterAttachments.push({ src: `./images/${filename}`, alt: item.alt.trim() });
		}
	}

	for (const oldPath of oldRepoPaths) {
		if (!keptInPlacePaths.has(oldPath) && !addedPaths.has(oldPath)) {
			deletions.push({ path: oldPath });
		}
	}

	let markdown = trimmedBody ? `${trimmedBody}\n` : "";
	if (frontmatterAttachments.length > 0) {
		const lines = ["---", "attachments:"];
		for (const item of frontmatterAttachments) {
			lines.push(`  - src: ${yamlScalar(item.src)}`);
			lines.push(`    alt: ${yamlScalar(item.alt)}`);
		}
		lines.push("---", "");
		const header = lines.join("\n");
		markdown = markdown ? `${header}\n${markdown}` : header;
	}

	additions.push({
		path: newMdPath,
		contents: toBase64(markdown),
	});
	if (oldMdPath && oldMdPath !== newMdPath) deletions.push({ path: oldMdPath });

	return { additions, deletions };
}
// The UUID lives in the commit body. Retrying a lost response can recover the original commit.
export async function recoverCommitByPath(
	token: string,
	path: string,
	requestId: string
): Promise<PublishedCommit | null> {
	const commits = await github<
		{
			sha: string;
			html_url: string;
			commit: { message: string; verification: { verified: boolean; reason: string } };
		}[]
	>(token, `${repoPath}/commits?sha=${BRANCH}&path=${encodeURIComponent(path)}&per_page=1`);
	const commit = commits[0];
	if (!commit?.commit.message.endsWith(`Chhotu-Publish-Id: ${requestId}`)) return null;
	return {
		oid: commit.sha,
		url: commit.html_url,
		signature: {
			isValid: commit.commit.verification.verified,
			state: commit.commit.verification.reason,
			wasSignedByGitHub: true,
		},
	};
}
export async function createCommit(
	token: string,
	expectedHeadOid: string,
	headline: string,
	body: string,
	additions: FileAddition[],
	deletions: FileDeletion[] = []
): Promise<PublishedCommit> {
	const fileChanges: { additions: FileAddition[]; deletions?: FileDeletion[] } = { additions };
	if (deletions.length > 0) fileChanges.deletions = deletions;
	const result = await github<{
		data?: { createCommitOnBranch?: { commit: PublishedCommit } };
		errors?: { type?: string; message: string }[];
	}>(token, "/graphql", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			query: `mutation Publish($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid url signature { isValid state wasSignedByGitHub } } } }`,
			variables: {
				input: {
					branch: { repositoryNameWithOwner: `${OWNER}/${REPO}`, branchName: BRANCH },
					expectedHeadOid,
					message: { headline, body },
					fileChanges,
				},
			},
		}),
	});
	if (result.errors?.length || !result.data?.createCommitOnBranch?.commit) {
		if (result.errors?.some((e) => /expected|head|oid/i.test(e.message)))
			throw new AppError(409, "another commit arrived while saving. review and try again.");
		throw new AppError(
			422,
			"GitHub couldn’t create the commit. check repository permissions and branch rules. your draft is safe."
		);
	}
	return result.data.createCommitOnBranch.commit;
}
export async function publishSnippet(token: string, input: PublishInput) {
	validatePublish(input);
	const snapshot = await getSnippetsSnapshot(token);
	const targetPath = `${CONTENT_ROOT}/${input.collection}/${input.epoch}.md`;
	if (snapshot.files.has(targetPath)) {
		const recovered = await recoverCommitByPath(token, targetPath, input.requestId);
		if (recovered) return { commit: recovered, recovered: true };
	}
	if (snapshot.head !== input.expectedHead)
		throw new AppError(
			409,
			"the repository changed. snippets have been refreshed; review and try again."
		);

	const existingImageBlobs = new Map<string, string>();
	if (input.original && input.attachments?.length) {
		const moved =
			input.collection !== input.original.collection || input.epoch !== input.original.epoch;
		if (moved) {
			const orig = snapshot.snippets.find(
				(s) => s.collection === input.original!.collection && s.epoch === input.original!.epoch
			);
			const origFiles = new Set(orig?.attachments.map((a) => a.file).filter(Boolean));
			for (const item of input.attachments) {
				if (!("existingFile" in item) || !origFiles.has(item.existingFile)) continue;
				const oldImagePath = `${CONTENT_ROOT}/${input.original.collection}/images/${item.existingFile}`;
				const oid = snapshot.imageOids.get(oldImagePath);
				if (!oid) continue;
				const blob = await github<{ encoding: string; content: string }>(
					token,
					`${repoPath}/git/blobs/${oid}`
				);
				if (blob.encoding === "base64") {
					existingImageBlobs.set(item.existingFile, blob.content.replace(/\s/g, ""));
				}
			}
		}
	}

	const { additions, deletions } = buildSnippetChanges(input, snapshot, existingImageBlobs);
	const headline = input.original
		? `content(snippet): edit #${input.epoch}`
		: `content(snippet): #${input.epoch}`;
	const commit = await createCommit(
		token,
		snapshot.head,
		headline,
		`Chhotu-Publish-Id: ${input.requestId}`,
		additions,
		deletions
	);
	return { commit, recovered: false };
}
