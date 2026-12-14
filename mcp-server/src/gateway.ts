import { MAX_GATEWAY_RESPONSE_BYTES } from "./limits.ts";

/**
 * How the tools reach the AgentAction gateway. The Worker implements it with a service
 * binding (never the public internet); the stdio server implements it with a configured URL.
 */
export interface Gateway {
  fetch(path: string, init?: { headers?: Record<string, string> }): Promise<Response>;
}

/** Read a response body as text, refusing anything over `limit` bytes. */
export async function boundedBody(response: Response, limit = MAX_GATEWAY_RESPONSE_BYTES): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel();
    throw new ToolFailure("The gateway response was larger than this server accepts.");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new ToolFailure("The gateway response was larger than this server accepts.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

/** An error whose message is safe to show the caller. Never put a credential in one. */
export class ToolFailure extends Error {
  constructor(message: string) { super(message); this.name = "ToolFailure"; }
}
