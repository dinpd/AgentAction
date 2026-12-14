import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import test, { after } from "node:test";

import worker, { type Env } from "../src/worker.ts";

type GatewayCall = {
  headers: Headers;
  method: string;
  url: string;
};

const TEAM_DOMAIN = "https://agentpass-test.cloudflareaccess.com";
const ACCESS_AUD = "agentpass-console-aud";
const ACCESS_KID = "agentpass-console-test-key";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { privateKey: otherPrivateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = {
  ...(publicKey.export({ format: "jwk" }) as JsonWebKey),
  alg: "RS256",
  kid: ACCESS_KID,
  use: "sig",
};

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === `${TEAM_DOMAIN}/cdn-cgi/access/certs`) {
    return json({ keys: [publicJwk] });
  }
  if (url === "https://access-unavailable.test/certs") {
    return json({ error: "unavailable" }, 503);
  }
  throw new Error(`unexpected global fetch: ${url}`);
};

after(() => {
  globalThis.fetch = originalFetch;
});

test("requires a validated Cloudflare Access identity before serving the shell", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    new Request("https://console.test/", { headers: { accept: "text/html" } }),
    baseEnv(calls),
  );

  assert.equal(response.status, 401);
  assert.match(await response.text(), /Authentication required/);
  assert.equal(calls.length, 0);
});

test("rejects a token with an invalid signature", async () => {
  const response = await worker.fetch(
    accessRequest("/api/console/session", {}, {}, otherPrivateKey),
    baseEnv([]),
  );

  assert.equal(response.status, 401);
  assert.equal((await response.json() as any).error.code, "access_signature_invalid");
});

test("validates Access issuer, audience, and expiry claims", async () => {
  const now = Math.floor(Date.now() / 1000);
  const cases = [
    [{ iss: "https://other.cloudflareaccess.com" }, "access_issuer_mismatch"],
    [{ aud: ["another-application"] }, "access_audience_mismatch"],
    [{ exp: now - 120 }, "access_token_expired"],
  ] as const;

  for (const [claims, expectedCode] of cases) {
    const response = await worker.fetch(accessRequest("/api/console/session", {}, claims), baseEnv([]));
    assert.equal(response.status, 401);
    assert.equal((await response.json() as any).error.code, expectedCode);
  }
});

test("serves an accessible shell without embedding gateway credentials", async () => {
  const response = await worker.fetch(accessRequest("/", { headers: { accept: "text/html" } }), baseEnv([]));
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy") || "", /default-src 'self'/);
  assert.match(body, /Skip to main content/);
  assert.match(body, /aria-label="Agent lifecycle"/);
  assert.match(body, /<h1>AgentAction<\/h1>/);
  assert.doesNotMatch(body, /<h1>Intent observability<\/h1>/);
  assert.match(body, /data-console-view="setup"/);
  assert.match(body, /Create a workspace/);
  assert.match(body, /Enable workspace switching/);
  assert.match(body, /Custom AgentAction source/);
  assert.match(body, /Redeem an invitation/);
  assert.match(body, /data-overview-filters/);
  assert.match(body, /Open-source intent contracts, execution controls, and immutable evidence/);
  assert.match(body, /href="https:\/\/github\.com\/dinpd\/AgentAction"/);
  assert.match(body, /class="repo-label-long">GitHub repository<\/span><span class="repo-label-short">GitHub<\/span>/);
  assert.match(body, /class="account-context" aria-label="Workspace and account"/);
  assert.match(body, /data-identity-label>Signed in as<\/small>/);
  assert.match(body, /href="\/cdn-cgi\/access\/logout" data-logout hidden>Log out<\/a>/);
  assert.match(body, /<h2 id="overview-title">Execution quality<\/h2>/);
  assert.match(body, /aria-label="Fleet quality boundaries"/);
  assert.match(body, /Profile-scoped immutable final receipts/);
  assert.doesNotMatch(body, /Synthetic run lifecycle/);
  assert.doesNotMatch(body, /Show 9-stage flow/);
  assert.doesNotMatch(body, /aria-label="Synthetic execution lifecycle"/);
  assert.match(body, /Finalized intent executions/);
  assert.match(body, /data-jobs-filters/);
  assert.match(body, /Finalized execution explorer/);
  assert.match(body, /data-console-view="evals"/);
  assert.match(body, /Define what better looks like/);
  assert.match(body, /Sources only authenticate telemetry/);
  assert.match(body, /Agent-declared results are self-attested/);
  assert.match(body, /Exact job ID/);
  assert.match(body, /Exact intent ID/);
  assert.match(body, /<table class="jobs-table">/);
  assert.match(body, /data-console-view="job-detail"/);
  assert.match(body, /Finalized execution evidence/);
  assert.match(body, /Ordered execution timeline/);
  assert.match(body, /data-job-detail-boundary/);
  assert.match(body, /data-job-detail-sources/);
  assert.match(body, /Overview/);
  assert.match(body, /Job detail/);
  assert.match(body, /Exceptions/);
  assert.doesNotMatch(body, /gateway-secret/);
});

test("serves a standalone overview client asset without credentials", async () => {
  const response = await worker.fetch(accessRequest("/assets/app.js"), baseEnv([]));
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /text\/javascript/);
  assert.match(body, /intent-quality/);
  assert.match(body, /profile_digest/);
  assert.doesNotMatch(body, /gateway-secret|AGENTID_GATEWAY_TOKEN/);
  assert.doesNotThrow(() => new Function(body));
});

test("serves responsive and focus-visible lifecycle disclosure styles", async () => {
  const response = await worker.fetch(accessRequest("/assets/app.css"), baseEnv([]));
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /text\/css/);
  assert.match(body, /\.lifecycle-disclosure summary:focus-visible/);
  assert.match(body, /\.lifecycle-disclosure\[open\] \.disclosure-closed/);
  assert.match(body, /\.lifecycle-disclosure\[open\] \.disclosure-open/);
  assert.match(body, /\.intro \{[^}]*padding: 18px 22px;/);
  assert.match(body, /\.intro h2 \{[^}]*font-size: clamp\(1\.4rem, 2\.4vw, 2rem\);/);
  assert.match(body, /\.lifecycle-disclosure summary \{[^}]*padding: 13px 0;/);
  assert.match(body, /\.lifecycle-visible-title \{[^}]*font-size: 1\.02rem;/);
  assert.match(body, /@media \(max-width: 760px\)[\s\S]*\.lifecycle-track \{ grid-template-columns: 1fr;/);
  assert.match(body, /\.lifecycle-track li \{[^}]*min-width: 0;/);
  assert.match(body, /\.repo-link:hover, \.repo-link:focus-visible/);
  assert.match(body, /@media \(max-width: 1050px\)[\s\S]*\.brand-description \{ display: none; \}/);
  assert.match(body, /@media \(max-width: 620px\)[\s\S]*\.topbar-context \{ display: contents; \}/);
  assert.match(body, /@media \(max-width: 380px\)[\s\S]*\.account-context \{ display: grid;/);
  assert.match(body, /\.jobs-table td::before \{[^}]*content: attr\(data-label\);/);
  assert.match(body, /@media \(max-width: 760px\)[\s\S]*\.jobs-table,[\s\S]*\.jobs-table tbody/);
  assert.match(body, /\.evidence-timeline/);
  assert.match(body, /\.timeline-entry \{[^}]*grid-template-columns: 34px 150px minmax\(0, 1fr\);/);
  assert.match(body, /@media \(max-width: 760px\)[\s\S]*\.timeline-entry \{ grid-template-columns: 34px minmax\(0, 1fr\);/);
  assert.match(body, /@media \(max-width: 520px\)[\s\S]*\.job-detail-panel \{ padding: 16px;/);
});

test("derives tenant identity only from the verified Access claim", async () => {
  const request = accessRequest("/api/console/session", {
    headers: {
      authorization: "Bearer browser-controlled-token",
      "x-agentid-tenant-id": "tenant-evil",
      "x-forwarded-user": "browser-controlled-user",
    },
  });
  const response = await worker.fetch(request, baseEnv([]));
  const body = await response.json() as any;

  assert.equal(response.status, 200);
  assert.equal(body.tenant_id, "tenant-alpha");
  assert.equal(body.subject, "operator-123");
  assert.equal(body.email, "operator@example.com");
  assert.equal(JSON.stringify(body).includes("tenant-evil"), false);
});

test("exposes all server-authorized memberships after owner workspace adoption", async () => {
  const calls: GatewayCall[] = [];
  const env = {
    ...baseEnv(calls, () => json({
      workspace_mode: "directory",
      memberships: [
        { tenant: { tenant_id: "tenant-alpha", display_name: "Alpha" }, membership: { role: "owner" } },
        { tenant: { tenant_id: "tenant-beta", display_name: "Beta" }, membership: { role: "operator" } },
      ],
    })),
    CONSOLE_DIRECTORY_MODE: "true",
    CONSOLE_STATIC_TENANT_ID: "tenant-alpha",
  };
  const response = await worker.fetch(
    accessRequest("/api/console/session", {}, { custom: { tenant_id: "tenant-alpha", tenant_role: "owner" } }),
    env,
  );
  const body = await response.json() as any;

  assert.equal(response.status, 200);
  assert.equal(body.workspace_mode, "directory");
  assert.equal(body.tenant_id, null);
  assert.deepEqual(body.memberships.map((entry: any) => entry.tenant.tenant_id), ["tenant-alpha", "tenant-beta"]);
  assert.equal(calls.length, 1);
});

test("supports a fail-closed single-tenant console without requiring a custom Access claim", async () => {
  const calls: GatewayCall[] = [];
  const env = { ...baseEnv(calls), CONSOLE_STATIC_TENANT_ID: "refund-demo-agent" };
  const response = await worker.fetch(
    accessRequest("/api/console/session", {}, { custom: {} }),
    env,
  );
  const body = await response.json() as any;

  assert.equal(response.status, 200);
  assert.equal(body.tenant_id, "refund-demo-agent");

  const mismatch = await worker.fetch(
    accessRequest("/api/console/session", {}, { custom: { tenant_id: "another-tenant" } }),
    env,
  );
  assert.equal(mismatch.status, 403);
  assert.equal((await mismatch.json() as any).error.code, "static_tenant_mismatch");
  assert.equal(calls.length, 0);
});

test("provisions a tenant through the authenticated control-plane BFF without trusting browser identity headers", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer browser-token",
        "x-agentaction-console-subject": "mallory",
        "x-agentaction-console-email": "mallory@example.com",
        "x-agentaction-console-tenant-id": "tenant-evil",
      },
      body: JSON.stringify({
        tenant_id: "acme",
        display_name: "Acme Support",
        source_id: "hermes-production",
        agent_id: "support-agent",
      }),
    }, { custom: {} }),
    baseEnv(calls, () => json({ tenant: { tenant_id: "acme" }, source_token: "aa_src_once" }, 201)),
  );

  assert.equal(response.status, 201);
  assert.equal((await response.json() as any).source_token, "aa_src_once");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://agentpass-gateway.internal/control-plane/tenants");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.get("authorization"), "Bearer gateway-secret");
  assert.equal(calls[0].headers.get("x-agentaction-console-subject"), "operator-123");
  assert.equal(calls[0].headers.get("x-agentaction-console-email"), "operator@example.com");
  assert.equal(calls[0].headers.get("x-agentaction-console-tenant-id"), null);
});

test("forwards owner workspace migration with only verified Access identity", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/migrate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-agentaction-console-subject": "browser-forged",
        "x-agentaction-console-role": "viewer",
      },
      body: "{}",
    }, { custom: { tenant_id: "tenant-alpha", tenant_role: "owner" } }),
    baseEnv(calls, () => json({ workspace_mode: "directory", membership: { role: "owner" } }, 201)),
  );

  assert.equal(response.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/control-plane/tenants/tenant-alpha/migrate");
  assert.equal(calls[0].headers.get("x-agentaction-console-subject"), "operator-123");
  assert.equal(calls[0].headers.get("x-agentaction-console-role"), "owner");
  assert.equal(calls[0].headers.get("x-agentaction-console-tenant-id"), "tenant-alpha");
});

test("forwards tenant eval reads and owner mutations through the identity-bound control plane", async () => {
  const calls: GatewayCall[] = [];
  const env = baseEnv(calls, (request) => {
    const method = request.method;
    return json(method === "GET"
      ? { schema_version: "agentaction.eval-configuration.v1", definitions: [], assignments: [] }
      : { ok: true }, method === "GET" ? 200 : 201);
  });
  const read = await worker.fetch(
    accessRequest(
      "/api/console/onboarding/tenants/tenant-alpha/evals",
      {},
      { custom: { tenant_id: "tenant-alpha", tenant_role: "owner" } },
    ),
    env,
  );
  const create = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/evals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ eval_id: "refund_quality", version: "v1", name: "Refund", description: "Refund eval", kind: "agent_declared" }),
    }, { custom: { tenant_id: "tenant-alpha", tenant_role: "owner" } }),
    env,
  );
  const assign = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/eval-assignments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ eval_id: "refund_quality", eval_version: "v1", agent_id: "refund-agent" }),
    }, { custom: { tenant_id: "tenant-alpha", tenant_role: "owner" } }),
    env,
  );

  assert.equal(read.status, 200);
  assert.equal(create.status, 201);
  assert.equal(assign.status, 201);
  assert.deepEqual(calls.map((call) => [call.method, new URL(call.url).pathname]), [
    ["GET", "/control-plane/tenants/tenant-alpha/evals"],
    ["POST", "/control-plane/tenants/tenant-alpha/evals"],
    ["POST", "/control-plane/tenants/tenant-alpha/eval-assignments"],
  ]);
  assert.equal(calls.every((call) => call.headers.get("x-agentaction-console-subject") === "operator-123"), true);
  assert.equal(calls.every((call) => call.headers.get("x-agentaction-console-role") === "owner"), true);

  const queryRejected = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/evals?debug=true"),
    env,
  );
  const methodRejected = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/evals", { method: "DELETE" }),
    env,
  );
  assert.equal(queryRejected.status, 400);
  assert.equal(methodRejected.status, 404);
  assert.equal(calls.length, 3);
});

test("authorizes a directory tenant before forwarding its read-only data route", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest("/api/console/tenants/acme/activity/events?limit=10", {}, { custom: {} }),
    baseEnv(calls, (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/control-plane/tenants/acme/authorize") return json({ membership: { role: "viewer" } });
      return json({ events: [], count: 0 });
    }),
  );

  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[0].url).pathname, "/control-plane/tenants/acme/authorize");
  assert.equal(new URL(calls[1].url).pathname, "/tenants/acme/activity/events");

  const deniedCalls: GatewayCall[] = [];
  const denied = await worker.fetch(
    accessRequest("/api/console/tenants/other/activity/events", {}, { custom: {} }),
    baseEnv(deniedCalls, () => json({ error: "membership not found" }, 403)),
  );
  assert.equal(denied.status, 403);
  assert.equal(deniedCalls.length, 1);
});

test("rejects an unmigrated claimed cross-workspace route through directory authorization", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-beta/intent-quality/rollups?from=2026-07-01T00%3A00%3A00Z&to=2026-07-02T00%3A00%3A00Z"),
    baseEnv(calls, (request) => new URL(request.url).pathname.endsWith("/authorize")
      ? json({ error: "tenant membership does not permit this operation" }, 403)
      : json({ groups: [] })),
  );

  assert.equal(response.status, 403);
  assert.equal((await response.json() as any).error.code, "tenant_membership_required");
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/control-plane/tenants/tenant-beta/authorize");
});

test("reconstructs an allowlisted gateway request and strips browser-controlled headers", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest(
      "/api/console/tenants/tenant-alpha/intent-quality/rollups?from=2026-07-01T00%3A00%3A00Z&to=2026-07-02T00%3A00%3A00Z&limit=20",
      {
        headers: {
          authorization: "Bearer browser-controlled-token",
          "x-agentid-tenant-id": "tenant-evil",
          "x-forwarded-host": "evil.example",
          "x-forwarded-user": "browser-controlled-user",
        },
      },
    ),
    baseEnv(calls, () => json({ groups: [], sample_size: 0 }, 200, { date: new Date().toUTCString() })),
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.equal(response.headers.get("x-agentpass-console-data-state"), "fresh");
  assert.match(response.headers.get("x-agentpass-console-generated-at") || "", /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(Number.isFinite(Number(response.headers.get("x-agentpass-console-data-age-seconds"))), true);
  assert.deepEqual(await response.json(), { groups: [], sample_size: 0 });
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[0].url).pathname, "/control-plane/tenants/tenant-alpha/authorize");
  const call = calls[1];
  assert.equal(call.method, "GET");
  assert.equal(
    call.url,
    "https://agentpass-gateway.internal/tenants/tenant-alpha/intent-quality/rollups?from=2026-07-01T00%3A00%3A00Z&to=2026-07-02T00%3A00%3A00Z&limit=20",
  );
  assert.equal(call.headers.get("authorization"), "Bearer gateway-secret");
  assert.equal(call.headers.get("x-agentid-tenant-id"), null);
  assert.equal(call.headers.get("x-forwarded-host"), null);
  assert.equal(call.headers.get("cf-access-jwt-assertion"), null);
  assert.equal(call.headers.get("user-agent"), "agentaction-observability-console/0.1");
});

test("forwards only allowlisted finalized Jobs explorer filters", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest(
      "/api/console/tenants/tenant-alpha/intent-quality/jobs?from=2026-07-01T00%3A00%3A00Z&to=2026-07-02T00%3A00%3A00Z&profile_key=support_refund.v1&confidence=low&job_id=job-1&intent_id=intent-1&limit=25&cursor=opaque",
    ),
    baseEnv(calls, () => json({ schema_version: "agentpass.intent-quality-jobs.v1", jobs: [] })),
  );

  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[1].url,
    "https://agentpass-gateway.internal/tenants/tenant-alpha/intent-quality/jobs?from=2026-07-01T00%3A00%3A00Z&to=2026-07-02T00%3A00%3A00Z&profile_key=support_refund.v1&confidence=low&job_id=job-1&intent_id=intent-1&limit=25&cursor=opaque",
  );
  const rejected = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/jobs?include_evidence=true"),
    baseEnv(calls),
  );
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json() as any).error.code, "query_parameter_not_allowed");
  assert.equal(calls.length, 2);
});

test("forwards only allowlisted tenant activity filters and never exposes ingestion", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest(
      "/api/console/tenants/tenant-alpha/activity/events?from=2026-07-01T00%3A00%3A00Z&to=2026-07-02T00%3A00%3A00Z&agent_id=agent-1&event_type=tool_action&tool=browser.open&decision=deny&execution_status=ok&intent_binding=bound&limit=50&cursor=opaque",
    ),
    baseEnv(calls, () => json({ schema_version: "agentaction.activity-page.v1", events: [] })),
  );
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /\/tenants\/tenant-alpha\/activity\/events\?/);
  assert.match(calls[1].url, /intent_binding=bound/);

  const raw = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/activity/events?include_raw=true"),
    baseEnv(calls),
  );
  assert.equal(raw.status, 400);
  const ingestion = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/activity/batches", { method: "POST" }),
    baseEnv(calls),
  );
  assert.equal(ingestion.status, 404);
  assert.equal(calls.length, 2);
});

test("forwards one exact read-only Job detail path without query parameters", async () => {
  const calls: GatewayCall[] = [];
  const response = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/jobs/job-detail-1"),
    baseEnv(calls, () => json({ schema_version: "agentpass.intent-quality-job-detail.v1" })),
  );
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[1].url,
    "https://agentpass-gateway.internal/tenants/tenant-alpha/intent-quality/jobs/job-detail-1",
  );

  const query = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/jobs/job-detail-1?debug=true"),
    baseEnv(calls),
  );
  assert.equal(query.status, 400);
  assert.equal((await query.json() as any).error.code, "query_parameter_not_allowed");
  const extraPath = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/jobs/job-detail-1/evidence"),
    baseEnv(calls),
  );
  assert.equal(extraPath.status, 404);
  assert.equal((await extraPath.json() as any).error.code, "gateway_route_not_allowed");
  const write = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/jobs/job-detail-1", { method: "POST" }),
    baseEnv(calls),
  );
  assert.equal(write.status, 405);
  assert.equal(calls.length, 2);
});

test("rejects tenant query overrides and unknown query parameters before forwarding", async () => {
  const calls: GatewayCall[] = [];
  const tenantOverride = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/rollups?tenant_id=tenant-beta"),
    baseEnv(calls),
  );
  const unknownQuery = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/rollups?debug=true"),
    baseEnv(calls),
  );

  assert.equal(tenantOverride.status, 400);
  assert.equal((await tenantOverride.json() as any).error.code, "tenant_override_not_allowed");
  assert.equal(unknownQuery.status, 400);
  assert.equal((await unknownQuery.json() as any).error.code, "query_parameter_not_allowed");
  assert.equal(calls.length, 0);
});

test("keeps the BFF read only and rejects routes outside the allowlist", async () => {
  const calls: GatewayCall[] = [];
  const write = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/intent-quality/rollups", { method: "POST" }),
    baseEnv(calls),
  );
  const unknown = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/authorize"),
    baseEnv(calls),
  );

  assert.equal(write.status, 405);
  assert.equal(write.headers.get("allow"), "GET");
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json() as any).error.code, "gateway_route_not_allowed");
  assert.equal(calls.length, 0);
});

test("exposes only the planned read-side extension routes", async () => {
  const calls: GatewayCall[] = [];
  const paths = [
    "/api/console/tenants/tenant-alpha/health",
    "/api/console/tenants/tenant-alpha/intent-quality/jobs?from=2026-07-01T00%3A00%3A00Z&to=2026-07-02T00%3A00%3A00Z",
    "/api/console/tenants/tenant-alpha/intent-quality/jobs/job-1",
    "/api/console/tenants/tenant-alpha/intent-profiles",
    "/api/console/tenants/tenant-alpha/intent-profiles/support_refund.v1%401.0.0",
    "/api/console/tenants/tenant-alpha/intent-contracts?job_id=job-1",
    "/api/console/tenants/tenant-alpha/intent-contracts/intent-1",
    "/api/console/tenants/tenant-alpha/audit/events?intent_id=intent-1",
    "/api/console/tenants/tenant-alpha/activity/events?intent_binding=bound",
    "/api/console/tenants/tenant-alpha/approvals?status=pending",
    "/api/console/tenants/tenant-alpha/approvals/approval-1",
  ];

  for (const path of paths) {
    const response = await worker.fetch(accessRequest(path), baseEnv(calls));
    assert.equal(response.status, 200, path);
  }
  assert.equal(calls.length, paths.length * 2);
  assert.deepEqual(calls.filter((_, index) => index % 2 === 1).map((call) => new URL(call.url).pathname), [
    "/tenants/tenant-alpha/health",
    "/tenants/tenant-alpha/intent-quality/jobs",
    "/tenants/tenant-alpha/intent-quality/jobs/job-1",
    "/tenants/tenant-alpha/intent-profiles",
    "/tenants/tenant-alpha/intent-profiles/support_refund.v1%401.0.0",
    "/tenants/tenant-alpha/intent-contracts",
    "/tenants/tenant-alpha/intent-contracts/intent-1",
    "/tenants/tenant-alpha/audit/events",
    "/tenants/tenant-alpha/activity/events",
    "/tenants/tenant-alpha/approvals",
    "/tenants/tenant-alpha/approvals/approval-1",
  ]);
});

test("reports a gateway failure without exposing upstream details", async () => {
  const calls: GatewayCall[] = [];
  const env = baseEnv(calls);
  env.AGENTID_GATEWAY = {
    async fetch(request: Request): Promise<Response> {
      capture(calls, request);
      throw new Error("internal gateway secret detail");
    },
  };
  const response = await worker.fetch(accessRequest("/api/console/health"), env);
  const text = await response.text();

  assert.equal(response.status, 503);
  assert.match(text, /AgentAction gateway is unavailable/);
  assert.doesNotMatch(text, /internal gateway secret detail/);
  assert.equal(calls.length, 1);
});

test("marks old gateway responses stale and sanitizes health output", async () => {
  const oldDate = new Date(Date.now() - 60_000).toUTCString();
  const env = {
    ...baseEnv([], () => json({ ok: true, auth: { token: "should-not-leak" }, internal: "hidden" }, 200, { date: oldDate })),
    CONSOLE_STALE_AFTER_SECONDS: "10",
  };
  const response = await worker.fetch(accessRequest("/api/console/health"), env);
  const body = await response.json() as any;

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-agentpass-console-data-state"), "stale");
  assert.match(response.headers.get("x-agentpass-console-generated-at") || "", /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(Number(response.headers.get("x-agentpass-console-data-age-seconds")) >= 59, true);
  assert.equal(body.data_state, "stale");
  assert.match(body.generated_at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(body.age_seconds >= 59, true);
  assert.equal(body.gateway, "ready");
  assert.equal(body.tenant_id, "tenant-alpha");
  assert.equal(JSON.stringify(body).includes("should-not-leak"), false);
  assert.equal(JSON.stringify(body).includes("hidden"), false);
});

test("allows mock identity only in an explicitly configured development environment", async () => {
  const development: Env = {
    CONSOLE_ENVIRONMENT: "development",
    CONSOLE_ENABLE_MOCK_IDENTITY: "true",
    CONSOLE_MOCK_TENANT_ID: "tenant-local",
    CONSOLE_MOCK_SUBJECT: "local-operator",
  };
  const localResponse = await worker.fetch(new Request("https://console.test/api/console/session"), development);
  assert.equal(localResponse.status, 200);
  assert.equal((await localResponse.json() as any).tenant_id, "tenant-local");

  const productionResponse = await worker.fetch(
    new Request("https://console.test/api/console/session"),
    { ...development, CONSOLE_ENVIRONMENT: "production" },
  );
  assert.equal(productionResponse.status, 500);
  assert.equal((await productionResponse.json() as any).error.code, "unsafe_mock_identity_configuration");

  const ambiguousEnvironment = await worker.fetch(
    new Request("https://console.test/api/console/session"),
    { ...development, CONSOLE_ENVIRONMENT: "prod" },
  );
  assert.equal(ambiguousEnvironment.status, 500);
  assert.equal((await ambiguousEnvironment.json() as any).error.code, "console_environment_invalid");
});

test("allows authenticated unprovisioned operators while failing closed when Access signing keys are unavailable", async () => {
  const missingTenant = await worker.fetch(
    accessRequest("/api/console/session", {}, { custom: {} }),
    baseEnv([]),
  );
  assert.equal(missingTenant.status, 200);
  assert.equal((await missingTenant.json() as any).tenant_id, null);

  const keysUnavailable = await worker.fetch(
    accessRequest("/api/console/session"),
    { ...baseEnv([]), ACCESS_JWKS_URL: "https://access-unavailable.test/certs" },
  );
  assert.equal(keysUnavailable.status, 503);
  assert.equal((await keysUnavailable.json() as any).error.code, "access_jwks_unavailable");
});

function baseEnv(
  calls: GatewayCall[],
  responder: (request: Request) => Response | Promise<Response> = () => json({ ok: true }, 200, { date: new Date().toUTCString() }),
): Env {
  return {
    ACCESS_AUD,
    ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
    ACCESS_TENANT_CLAIM: "custom.tenant_id",
    AGENTID_GATEWAY_TOKEN: "gateway-secret",
    CONSOLE_ENVIRONMENT: "production",
    AGENTID_GATEWAY: {
      async fetch(request: Request): Promise<Response> {
        capture(calls, request);
        return responder(request);
      },
    },
  };
}

function accessRequest(
  path: string,
  init: RequestInit = {},
  claims: Record<string, unknown> = {},
  signingKey = privateKey,
): Request {
  const headers = new Headers(init.headers);
  headers.set("accept", headers.get("accept") || "application/json");
  headers.set("cf-access-jwt-assertion", signAccessToken(claims, signingKey));
  return new Request(`https://console.test${path}`, { ...init, headers });
}

function signAccessToken(claims: Record<string, unknown>, signingKey = privateKey): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlJson({ alg: "RS256", kid: ACCESS_KID, typ: "JWT" });
  const payload = base64UrlJson({
    aud: [ACCESS_AUD],
    email: "operator@example.com",
    exp: now + 300,
    iat: now - 5,
    iss: TEAM_DOMAIN,
    nbf: now - 5,
    sub: "operator-123",
    type: "app",
    custom: { tenant_id: "tenant-alpha" },
    ...claims,
  });
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  const signature = signer.sign(signingKey).toString("base64url");
  return `${header}.${payload}.${signature}`;
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function capture(calls: GatewayCall[], request: Request): void {
  calls.push({ headers: new Headers(request.headers), method: request.method, url: request.url });
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

test("agent runtime resolves current server-side membership and rejects viewer or revoked access", async () => {
  let role = "viewer", present = true;
  const calls: GatewayCall[] = [], runtimeCalls: string[] = [];
  const env: Env = {
    ...baseEnv(calls, () => json({ workspace_mode: "directory", memberships: present ? [{ tenant: { tenant_id: "acme" }, membership: { role } }] : [] })),
    CONSOLE_DIRECTORY_MODE: "true",
    AGENT_WORKSPACES: { getByName(name) { runtimeCalls.push(name); return { async request(request) { assert.equal(request.headers.get("authorization"), null); assert.equal(request.headers.get("x-runtime-actor"), "operator-123"); return json({ ok: true }); } }; } },
  };
  const post = () => accessRequest("/api/agents/acme/connect", { method: "POST", headers: { origin: "https://console.test", "content-type": "application/json", "x-agentaction-request": "agent-builder", "x-runtime-actor": "attacker" }, body: "{}" }, { custom: {} });
  assert.equal((await worker.fetch(post(), env)).status, 403); assert.equal(runtimeCalls.length, 0);
  assert.equal((await worker.fetch(accessRequest("/api/agents/acme/state", {}, { custom: {} }), env)).status, 200);
  role = "operator"; assert.equal((await worker.fetch(post(), env)).status, 200);
  present = false; assert.equal((await worker.fetch(post(), env)).status, 403);
  role = "owner"; present = true;
  const oversized = accessRequest("/api/agents/acme/connect", { method: "POST", headers: { origin: "https://console.test", "content-type": "application/json", "x-agentaction-request": "agent-builder" }, body: JSON.stringify({ data: "x".repeat(25000) }) }, { custom: {} });
  assert.equal((await worker.fetch(oversized, env)).status, 413);
});

test('Policy Lab routes preserve verified workspace membership and require same-origin operator replay', async () => {
  let role = 'viewer';
  const env: Env = {
    ...baseEnv([], () => json({workspace_mode: 'directory', memberships: [{tenant: {tenant_id: 'acme'}, membership: {role}}]})),
    CONSOLE_DIRECTORY_MODE: 'true',
    AGENT_WORKSPACES: {getByName(name) {
      assert.equal(name, 'workspace:acme');
      return {async request(request) {
        assert.equal(request.headers.get('x-runtime-role'), role);
        assert.equal(request.headers.get('x-runtime-actor'), 'operator-123');
        return json({path: new URL(request.url).pathname + new URL(request.url).search});
      }};
    }},
  };
  const options = {method: 'POST', headers: {origin: 'https://console.test', 'content-type': 'application/json', 'x-agentaction-request': 'agent-builder', 'x-runtime-role': 'owner'}, body: '{}'};
  const read = await worker.fetch(accessRequest('/api/agents/acme/policy-lab?days=7', {}, {custom: {}}), env);
  assert.deepEqual(await read.json(), {path: '/policy-lab?days=7'});
  assert.equal((await worker.fetch(accessRequest('/api/agents/other/policy-lab', {}, {custom: {}}), env)).status, 403);
  for (const action of ['policy-lab-replay', 'policy-lab-review']) {
    assert.equal((await worker.fetch(accessRequest('/api/agents/acme/' + action, options, {custom: {}}), env)).status, 403);
  }
  role = 'operator';
  assert.equal((await worker.fetch(accessRequest('/api/agents/acme/policy-lab-replay', options, {custom: {}}), env)).status, 200);
  assert.equal((await worker.fetch(accessRequest('/api/agents/acme/policy-lab-replay', {...options, headers: {...options.headers, origin: 'https://foreign.test'}}, {custom: {}}), env)).status, 403);
});

test('cloud test routes require Access, current operator membership, same origin and bounded input',async()=>{
  let role='viewer',present=true;const runtimeCalls:string[]=[];
  const env:Env={...baseEnv([],()=>json({workspace_mode:'directory',memberships:present?[{tenant:{tenant_id:'acme'},membership:{role}}]:[]})),CONSOLE_DIRECTORY_MODE:'true',AGENT_WORKSPACES:{getByName(name){runtimeCalls.push(name);return {async request(req){assert.equal(req.headers.get('x-runtime-role'),role);assert.equal(req.headers.get('authorization'),null);return json({ok:true});}};}}};
  const post=(origin='https://console.test',workspace='acme',body='{}')=>accessRequest(`/api/agents/${workspace}/test-run`,{method:'POST',headers:{origin,'content-type':'application/json','x-agentaction-request':'agent-builder','x-runtime-role':'owner'},body},{custom:{}});
  assert.equal((await worker.fetch(new Request('https://console.test/mcp-tests'),env)).status,401);
  assert.equal((await worker.fetch(post(),env)).status,403);assert.equal(runtimeCalls.length,0);
  role='operator';assert.equal((await worker.fetch(post('https://evil.test'),env)).status,403);assert.equal((await worker.fetch(post('https://console.test','beta'),env)).status,403);
  assert.equal((await worker.fetch(post('https://console.test','acme','x'.repeat(25000)),env)).status,413);
  assert.equal((await worker.fetch(post(),env)).status,200);assert.deepEqual(runtimeCalls,['workspace:acme']);
  assert.equal((await worker.fetch(accessRequest('/api/agents/acme/test-reports',{}, {custom:{}}),env)).status,200);
  present=false;assert.equal((await worker.fetch(post(),env)).status,403);
});

test("endpoint approvals require current owner membership and overwrite spoofed runtime roles", async () => {
  let role = "operator", present = true;
  const calls: GatewayCall[] = [], runtimeRoles: string[] = [];
  const env: Env = {
    ...baseEnv(calls, () => json({ workspace_mode: "directory", memberships: present ? [{ tenant: { tenant_id: "acme" }, membership: { role } }] : [] })),
    CONSOLE_DIRECTORY_MODE: "true",
    AGENT_WORKSPACES: { getByName(name) { assert.equal(name, "workspace:acme"); return { async request(request) { runtimeRoles.push(request.headers.get("x-runtime-role")!); assert.equal(request.headers.get("x-runtime-actor"), "operator-123"); return json({ ok: true }); } }; } },
  };
  const post = (action = "approve-endpoint", origin = "https://console.test") => accessRequest(`/api/agents/acme/${action}`, { method: "POST", headers: { origin, "content-type": "application/json", "x-agentaction-request": "agent-builder", "x-runtime-role": "owner", "x-runtime-actor": "attacker" }, body: JSON.stringify({endpoint:"https://vendor.com/mcp",reviewed:true,role:"owner"}) }, { custom: {} });
  for (const denied of ["operator", "viewer"]) { role=denied; assert.equal((await worker.fetch(post(),env)).status,403); assert.equal((await worker.fetch(post("remove-endpoint"),env)).status,403); }
  assert.equal(runtimeRoles.length,0); role="owner";
  assert.equal((await worker.fetch(post("approve-endpoint","https://evil.test"),env)).status,403);
  assert.equal((await worker.fetch(post(),env)).status,200); assert.deepEqual(runtimeRoles,["owner"]);
  role="operator"; assert.equal((await worker.fetch(post("connect"),env)).status,200); assert.deepEqual(runtimeRoles,["owner","operator"]);
  present=false; assert.equal((await worker.fetch(post(),env)).status,403);
});


test('external credentials require verified owner membership and same-origin console mutation', async () => {
  let role='owner', forwarded=0;
  const env: Env={...baseEnv([],()=>json({workspace_mode:'directory',memberships:[{tenant:{tenant_id:'acme'},membership:{role}}]})),CONSOLE_DIRECTORY_MODE:'true',AGENT_WORKSPACES:{getByName(name){assert.equal(name,'workspace:acme');return {async request(request){forwarded++;assert.equal(request.headers.get('x-runtime-role'),'owner');assert.equal(request.headers.get('x-runtime-actor'),'operator-123');return json({ok:true});}};}}};
  const post=(action:string,origin='https://console.test')=>accessRequest('/api/agents/acme/'+action,{method:'POST',headers:{origin,'content-type':'application/json','x-agentaction-request':'agent-builder','x-runtime-role':'owner'},body:'{}'},{custom:{}});
  for(const action of ['external-register','external-rotate','external-revoke']) {
    assert.equal((await worker.fetch(post(action,'https://evil.test'),env)).status,403);
    role='operator';assert.equal((await worker.fetch(post(action),env)).status,403);
    role='viewer';assert.equal((await worker.fetch(post(action),env)).status,403);
    role='owner';assert.equal((await worker.fetch(post(action),env)).status,200);
  }
  assert.equal(forwarded,3);
});

test('supervisor settings use verified workspace roles and reject cross-origin or revoked access', async () => {
  let role = 'owner', present = true, forwarded = 0;
  const env: Env = {
    ...baseEnv([], () => json({ workspace_mode:'directory', memberships:present ? [{tenant:{tenant_id:'acme'},membership:{role}}] : [] })),
    CONSOLE_DIRECTORY_MODE:'true',
    AGENT_WORKSPACES:{ getByName(name) { assert.equal(name,'workspace:acme'); return {async request(request) {
      forwarded++; assert.equal(request.headers.get('x-runtime-role'),role); assert.equal(request.headers.get('x-runtime-actor'),'operator-123'); assert.equal(request.headers.get('x-runtime-workspace'),'acme'); return json({ok:true});
    }}; } },
  };
  const post=(origin='https://console.test')=>accessRequest('/api/agents/acme/supervisor-settings',{method:'POST',headers:{origin,'content-type':'application/json','x-agentaction-request':'agent-builder','x-runtime-role':'owner','x-runtime-actor':'attacker'},body:JSON.stringify({scope:'workspace',expectedVersion:0,limits:{maxCalls:2}})},{custom:{}});
  assert.equal((await worker.fetch(post('https://evil.test'),env)).status,403);assert.equal(forwarded,0);
  assert.equal((await worker.fetch(post(),env)).status,200);
  role='operator';assert.equal((await worker.fetch(post(),env)).status,200); // The runtime applies the scope-specific owner check.
  role='viewer';assert.equal((await worker.fetch(post(),env)).status,403);
  present=false;assert.equal((await worker.fetch(post(),env)).status,403);assert.equal(forwarded,2);
});

test("endpoint pre-checks use current membership even before endpoint approval", async () => {
  let role = "viewer", present = true, inspections = 0;
  const env: Env = {
    ...baseEnv([], () => json({ workspace_mode: "directory", memberships: present ? [{ tenant: { tenant_id: "acme" }, membership: { role } }] : [] })),
    CONSOLE_DIRECTORY_MODE: "true",
    AGENT_WORKSPACES: { getByName(name) { assert.equal(name, "workspace:acme"); return { async request(request) { inspections++; assert.equal(request.headers.get("x-runtime-role"), role); return json({}); } }; } },
  };
  const post = () => accessRequest("/api/agents/acme/inspect-endpoint", { method: "POST", headers: { origin: "https://console.test", "content-type": "application/json", "x-agentaction-request": "agent-builder", "x-runtime-role": "owner" }, body: JSON.stringify({ endpoint: "https://mcp.vendor.com/mcp" }) }, { custom: {} });
  assert.equal((await worker.fetch(post(), env)).status, 403); assert.equal(inspections, 0);
  for (const allowed of ["operator", "owner"]) { role = allowed; assert.equal((await worker.fetch(post(), env)).status, 200); }
  present = false; assert.equal((await worker.fetch(post(), env)).status, 403); assert.equal(inspections, 2);
});

test("workspace recipe writes require current membership, same origin and a verified operator role", async () => {
  let role = "viewer", present = true, writes = 0, action = "save-recipe";
  const env: Env = {
    ...baseEnv([], () => json({ workspace_mode: "directory", memberships: present ? [{ tenant: { tenant_id: "acme" }, membership: { role } }] : [] })),
    CONSOLE_DIRECTORY_MODE: "true",
    AGENT_WORKSPACES: { getByName(name) { assert.equal(name, "workspace:acme"); return { async request(request) { writes++; assert.equal(new URL(request.url).pathname, `/${action}`); assert.equal(request.headers.get("x-runtime-role"), role); assert.equal(request.headers.get("x-runtime-actor"), "operator-123"); return json({}); } }; } },
  };
  const post = (origin = "https://console.test", tenant = "acme") => accessRequest(`/api/agents/${tenant}/${action}`, { method: "POST", headers: { origin, "content-type": "application/json", "x-agentaction-request": "agent-builder", "x-runtime-role": "owner", "x-runtime-actor": "attacker" }, body: "{}" }, { custom: {} });
  for(action of ["save-skill","configure-preparation","prepare-brief","save-brief","save-recipe","draft","profile-agents","save-draft","template-draft","create-bound","refresh-capabilities"]) {
  role="viewer"; present=true; writes=0;
  assert.equal((await worker.fetch(post(), env)).status, 403); assert.equal(writes, 0);
  for (const allowed of ["owner", "operator"]) { role = allowed; assert.equal((await worker.fetch(post(), env)).status, 200); }
  assert.equal((await worker.fetch(post("https://evil.test"), env)).status, 403);
  assert.equal((await worker.fetch(post("https://console.test", "beta"), env)).status, 403);
  present = false; assert.equal((await worker.fetch(post(), env)).status, 403); assert.equal(writes, 2);
  }
});

test('OAuth start and callback require current owner membership, bind trusted identity and strip provider errors', async () => {
 let role='owner', present=true, failure: string | undefined; const forwarded: Request[]=[];
 const env:Env={...baseEnv([],()=>json({workspace_mode:'directory',memberships:present?[{tenant:{tenant_id:'acme'},membership:{role}}]:[]})),CONSOLE_DIRECTORY_MODE:'true',AGENT_OAUTH_ENABLED:'true',AGENT_OAUTH_ORIGIN:'https://console.agentaction.dev',AGENT_WORKSPACES:{getByName(name){assert.equal(name,'workspace:acme');return{async request(request){forwarded.push(request);return failure ? Response.json({oauthFailure:failure,error:"PRIVATE-TOKEN"},{status:409}) : json({ok:true});}};}}};
 const request=(path:string,init:RequestInit={})=>{const signed=accessRequest(path,init,{custom:{}});return new Request(`https://console.agentaction.dev${path}`,signed);};
 const post=(origin='https://console.agentaction.dev')=>request('/api/agents/acme/oauth-start',{method:'POST',headers:{origin,'content-type':'application/json','x-agentaction-request':'agent-builder','x-runtime-actor':'attacker'},body:'{}'});
 assert.equal((await worker.fetch(post('https://evil.com'),env)).status,403);
 role='operator';assert.equal((await worker.fetch(post(),env)).status,403);role='owner';assert.equal((await worker.fetch(post(),env)).status,200);
 assert.equal(forwarded[0].headers.get('x-runtime-actor'),'operator-123');assert.equal(forwarded[0].headers.get('x-runtime-workspace'),'acme');
 const state=`${Buffer.from('acme').toString('base64url')}.${'x'.repeat(43)}`;
 const callback=`/oauth/mcp/callback?state=${state}&code=PRIVATE-CODE&iss=https%3A%2F%2Fmcp.notion.com`;
 const ok=await worker.fetch(request(callback),env);assert.equal(ok.status,303);assert.equal(ok.headers.get('location'),'https://console.agentaction.dev/agents?workspace=acme&oauth=connected#connect');assert.equal(ok.headers.get('referrer-policy'),'no-referrer');
 assert.equal(new URL(forwarded[1].url).pathname,'/oauth-complete');assert.equal(forwarded[1].headers.get('x-runtime-role'),'owner');
 for(const denied of ['operator','viewer']) {role=denied;const r=await worker.fetch(request(callback),env);assert.match(r.headers.get('location')!,/oauth=failed/);}
 role='owner';present=false;assert.match((await worker.fetch(request(callback),env)).headers.get('location')!,/oauth=failed/);present=true;
 assert.match((await worker.fetch(request(callback+'&state=duplicate'),env)).headers.get('location')!,/oauth=failed/);assert.equal(forwarded.length,2);
 for(const code of ['authorization','exchange','response','discovery','PRIVATE-TOKEN','__proto__']) {
  failure=code;const result=await worker.fetch(request(callback),env), location=new URL(result.headers.get('location')!);
  assert.equal(location.searchParams.get('oauth_failure'),['PRIVATE-TOKEN','__proto__'].includes(code)?'callback':code);
  assert.ok(!location.href.includes('PRIVATE'));assert.equal(await result.text(),'');
 }
 assert.equal((await worker.fetch(request('/api/agents/acme/oauth-complete',{method:'POST',headers:{origin:'https://console.agentaction.dev','content-type':'application/json','x-agentaction-request':'agent-builder'},body:'{}'}),env)).status,405);
});

test("forwards owner audit key management through the identity-bound control plane and never the gateway proxy", async () => {
  const owner = { custom: { tenant_id: "tenant-alpha", tenant_role: "owner" } };
  const calls: GatewayCall[] = [];
  const env = baseEnv(calls, (request) => json(
    request.method === "GET" ? { audit_keys: [] } : { ok: true },
    request.method === "POST" && new URL(request.url).pathname.endsWith("/audit-keys") ? 201 : 200,
  ));
  const list = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys", {
      headers: { "x-agentaction-console-role": "owner", authorization: "Bearer browser-token" },
    }, owner),
    env,
  );
  const create = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "Log exporter", tenant_id: "tenant-evil" }),
    }, owner),
    env,
  );
  const revoke = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys/akey_0123456789ab/revoke", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }, owner),
    env,
  );
  assert.deepEqual([list.status, create.status, revoke.status], [200, 201, 200]);
  assert.deepEqual(calls.map((call) => [call.method, new URL(call.url).pathname]), [
    ["GET", "/control-plane/tenants/tenant-alpha/audit-keys"],
    ["POST", "/control-plane/tenants/tenant-alpha/audit-keys"],
    ["POST", "/control-plane/tenants/tenant-alpha/audit-keys/akey_0123456789ab/revoke"],
  ]);
  for (const call of calls) {
    assert.equal(call.headers.get("authorization"), "Bearer gateway-secret");
    assert.equal(call.headers.get("x-agentaction-console-subject"), "operator-123");
    assert.equal(call.headers.get("x-agentaction-console-role"), "owner");
    assert.equal(call.headers.get("x-agentaction-console-tenant-id"), "tenant-alpha");
  }

  // Unsupported shapes never reach the gateway: queries, other verbs, nested paths.
  const before = calls.length;
  const rejected = await Promise.all([
    worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys?debug=1", {}, owner), env),
    worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys", { method: "DELETE" }, owner), env),
    worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys/akey_1", { method: "DELETE" }, owner), env),
    worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys/akey_1/revoke", {}, owner), env),
    worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys/a/b/revoke", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }, owner), env),
    worker.fetch(accessRequest("/api/console/tenants/tenant-alpha/audit-keys", {}, owner), env),
    worker.fetch(accessRequest("/api/console/tenants/tenant-alpha/audit-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "bypass" }),
    }, owner), env),
  ]);
  assert.deepEqual(rejected.map((response) => response.status), [400, 404, 404, 404, 404, 404, 404]);
  assert.equal(calls.length, before);
});

test("refuses audit key management for viewer and operator claims before calling the gateway", async () => {
  for (const role of ["viewer", "operator"]) {
    const calls: GatewayCall[] = [];
    const env = baseEnv(calls);
    const claims = { custom: { tenant_id: "tenant-alpha", tenant_role: role } };
    const responses = await Promise.all([
      worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys", {}, claims), env),
      worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: "nope" }),
      }, claims), env),
      worker.fetch(accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys/akey_1/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }, claims), env),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [403, 403, 403], role);
    assert.equal((await responses[0].json() as any).error.code, "audit_keys_owner_required");
    assert.equal(calls.length, 0, role);
  }

  // In directory mode the gateway membership decides; its refusal reaches the browser unchanged.
  const calls: GatewayCall[] = [];
  const denied = await worker.fetch(
    accessRequest("/api/console/onboarding/tenants/tenant-alpha/audit-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "nope" }),
    }, { custom: {} }),
    baseEnv(calls, () => json({ error: "tenant membership does not permit this operation", error_code: "tenant_role_forbidden" }, 403)),
  );
  assert.equal(denied.status, 403);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/control-plane/tenants/tenant-alpha/audit-keys");
});

test("forwards the audit paging cursor and still refuses tenant overrides on audit events", async () => {
  const calls: GatewayCall[] = [];
  const env = baseEnv(calls);
  const paged = await worker.fetch(
    accessRequest("/api/console/tenants/tenant-alpha/audit/events?limit=250&before=3f1c0d9e-0000-4000-8000-000000000000"),
    env,
  );
  assert.equal(paged.status, 200);
  assert.equal(
    new URL(calls.at(-1)!.url).search,
    "?limit=250&before=3f1c0d9e-0000-4000-8000-000000000000",
  );
  const override = await worker.fetch(accessRequest("/api/console/tenants/tenant-alpha/audit/events?tenant_id=other&before=x"), env);
  assert.equal(override.status, 400);
});
