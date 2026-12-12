export const MAX_ATTACHMENTS = 4;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_BASE64 = 4 * Math.ceil(MAX_IMAGE_BYTES / 3);
export const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
// JSON escaping can expand 100 KB of Markdown sixfold. Include metadata and alt text too.
export const MAX_PUBLISH_BYTES = 4 * Math.ceil(MAX_TOTAL_IMAGE_BYTES / 3) + 650_000;
