import assert from "node:assert/strict";
import test from "node:test";
import { handleResearchDownload, default as worker } from "../dist/server/index.js";

const bindingEnv = (send) => ({ EMAIL: { send } });
const valid = () => ({ email: "reader@example.com", name: "", organization: "", website: "", startedAt: Date.now() - 5000 });
const request = (body = valid(), headers = {}, method = "POST") => new Request("https://agentaction.dev/api/research-download", {
  method, headers: { origin: "https://agentaction.dev", "content-type": "application/json", ...headers },
  ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
});

test("registers email-only readers privately with fixed destination and paper identity", async () => {
  let message;
  const response = await handleResearchDownload(request({ ...valid(), to: "attacker@example.com", paper: "fake" }), bindingEnv(async (m) => {
    message = m;
    return { messageId: "id-1" };
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { received: true });
  assert.equal(message.to, "info@agentaction.dev");
  assert.deepEqual(message.from, { email: "website@agentaction.dev", name: "AgentAction website" });
  assert.deepEqual(message.replyTo, { email: "reader@example.com", name: "Research reader" });
  assert.match(message.text, /Name: Not provided/);
  assert.match(message.text, /No mailing-list subscription/);
  assert.doesNotMatch(message.text, /attacker|fake/);
  assert.equal(message.subject, "[Research reader] Can We Trust 'Done'?");
});

test("optional reader details are plain text, not rendered HTML", async () => {
  let message;
  const response = await handleResearchDownload(request({ ...valid(), name: "A <script>", organization: "Lab & Partners" }), bindingEnv(async (m) => {
    message = m; return { messageId: "id-2" };
  }));
  assert.equal(response.status, 200);
  assert.match(message.text, /Name: A <script>/);
  assert.match(message.text, /Organization: Lab & Partners/);
  assert.equal(message.html, undefined);
});

test("invalid and abusive reader requests never invoke the email provider", async () => {
  let calls = 0;
  const abusiveEnv = bindingEnv(async () => { calls++; throw new Error("must not send"); });
  const cases = [
    [request(valid(), {}, "GET"), 405],
    [request(valid(), { origin: "https://other.example" }), 403],
    [request(valid(), { "content-type": "text/plain" }), 415],
    [request(valid(), { "content-type": "application/json-evil" }), 415],
    [request("{"), 400], [request("null"), 400], [request("[]"), 400],
    [request({ ...valid(), email: "bad" }), 400],
    [request({ ...valid(), email: "reader@example.com\nBcc: bad@example.com" }), 400],
    [request({ ...valid(), name: "x".repeat(81) }), 400],
    [request({ ...valid(), organization: "x".repeat(121) }), 400],
    [request({ ...valid(), name: "Injected\nSubject: x" }), 400],
    [request({ ...valid(), website: "https://bot.example" }), 400],
    [request({ ...valid(), startedAt: Date.now() }), 400],
    [request({ ...valid(), startedAt: Date.now() - 86_500_000 }), 400],
    [request({ ...valid(), startedAt: "5000" }), 400],
    [request({ ...valid(), organization: "x".repeat(4100) }), 413],
    [request(valid(), { "content-length": "4100" }), 413],
  ];
  for (const [req, status] of cases) assert.equal((await handleResearchDownload(req, abusiveEnv)).status, status);
  assert.equal(calls, 0);
});

test("reader registration fails honestly on a missing binding or a failing send", async () => {
  const response = await handleResearchDownload(request(), {});
  assert.equal(response.status, 503);
  assert.match(await response.text(), /download the paper directly/);
  const failed = await handleResearchDownload(request(), bindingEnv(async () => {
    throw Object.assign(new Error("private provider error"), { code: "E_SENDER_NOT_VERIFIED" });
  }));
  assert.equal(failed.status, 503);
  const body = await failed.text();
  assert.match(body, /download the paper directly/);
  assert.doesNotMatch(body, /reader@example.com|private provider error|E_SENDER_NOT_VERIFIED/);
  const routed = await worker.fetch(request(), {}, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(routed.status, 503);
});
