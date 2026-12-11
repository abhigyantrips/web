import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { clearSession, requireSession } from "../../../lib/auth";
import { AppError, errorResponse } from "../../../lib/errors";
import { getSnippetImage } from "../../../lib/github";

export const GET: APIRoute = async (context) => {
	try {
		const { token } = await requireSession(context, env);
		const collection = context.url.searchParams.get("collection") ?? "";
		const file = context.url.searchParams.get("file") ?? "";
		const { bytes, contentType } = await getSnippetImage(token, collection, file);
		return new Response(bytes, {
			status: 200,
			headers: {
				"Content-Type": contentType,
				"Cache-Control": "no-store",
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch (error) {
		if (error instanceof AppError && error.status === 401) clearSession(context);
		return errorResponse(error);
	}
};
