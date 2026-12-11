import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { clearSession, requireOrigin, requireSession } from "../../lib/auth";
import { AppError, errorResponse, json } from "../../lib/errors";
import { getEventsSnapshot, saveEvent, validateEventInput } from "../../lib/events";

const MAX_EVENT_BYTES = 16_384;

export const GET: APIRoute = async (context) => {
	try {
		const { token } = await requireSession(context, env);
		const { head, events } = await getEventsSnapshot(token);
		return json({ head, events });
	} catch (error) {
		if (error instanceof AppError && error.status === 401) clearSession(context);
		return errorResponse(error);
	}
};

export const POST: APIRoute = async (context) => {
	try {
		requireOrigin(context.request, env);
		const { token } = await requireSession(context, env);
		if (!context.request.headers.get("Content-Type")?.startsWith("application/json"))
			throw new AppError(415, "send your event as JSON.");
		const reader = context.request.body?.getReader();
		if (!reader) throw new AppError(400, "missing event.");
		const chunks: Uint8Array[] = [];
		let size = 0;
		while (true) {
			const { value, done } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > MAX_EVENT_BYTES) {
				await reader.cancel();
				throw new AppError(413, "event payload is too large.");
			}
			chunks.push(value);
		}
		const bytes = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		let raw: unknown;
		try {
			raw = JSON.parse(new TextDecoder().decode(bytes));
		} catch {
			throw new AppError(400, "invalid event.");
		}
		return json(await saveEvent(token, validateEventInput(raw)));
	} catch (error) {
		if (error instanceof AppError && error.status === 401) clearSession(context);
		return errorResponse(error);
	}
};
