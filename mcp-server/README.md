# AgentAction MCP server

[![MCP Registry](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fregistry.modelcontextprotocol.io%2Fv0.1%2Fservers%3Fsearch%3Ddev.agentaction%2Fmcp&query=%24.servers%5B0%5D.server.version&label=MCP%20Registry&prefix=v&color=blue)](https://registry.modelcontextprotocol.io/v0.1/servers?search=dev.agentaction/mcp)

The hosted server is listed in the official MCP Registry as `dev.agentaction/mcp`.

A Model Context Protocol (MCP) server that lets AI assistants work with
AgentAction evidence:

| Tool | What it does | Credentials |
| --- | --- | --- |
| `verify_receipt` | Checks that an AgentAction provider authorization receipt is genuine, current and untampered, and returns the decoded claims. | None |
| `get_audit_trail` | Reads recent audit events for one workspace, with the gateway's filters and paging. | A read-only workspace audit key |
| `check_mcp_server` | Runs the public, credential-free pre-check on a remote MCP server: reachability, transport, authentication and tool catalog. | None |

The hosted server is at **`https://mcp.agentaction.dev/mcp`** (streamable HTTP).
`https://mcp.agentaction.dev/` shows a short summary and `/health` reports status.
You can also run the same tools yourself over stdio or as your own Worker; see
[Self-hosting](#self-hosting).

The hosted server is a preview. It is stateless, stores nothing, and its tools
are read-only: none of them changes a workspace, approves anything or calls a
tool on another server.

## Connect a client

Use the endpoint `https://mcp.agentaction.dev/mcp` with the **streamable HTTP**
transport. `verify_receipt` and `check_mcp_server` work as soon as you connect.
`get_audit_trail` also needs an audit key (see below).

**Claude (claude.ai and the desktop app).** Add a custom connector under
**Settings > Connectors** and enter the endpoint URL. Connector forms for some
hosted clients have no field for a request header; if yours has none, pass the
audit key in the `audit_key` argument instead (see
[Passing the audit key](#passing-the-audit-key)).

**Claude Code.**

```bash
claude mcp add --transport http agentaction https://mcp.agentaction.dev/mcp
# with an audit key, sent as a header and never visible to the model:
claude mcp add --transport http agentaction https://mcp.agentaction.dev/mcp \
  --header "Authorization: Bearer $AGENTACTION_AUDIT_KEY"
```

**Other MCP clients.** Any client that speaks streamable HTTP works. Clients
that accept a headers map take the same `Authorization` value, for example in a
JSON configuration:

```json
{
  "mcpServers": {
    "agentaction": {
      "url": "https://mcp.agentaction.dev/mcp",
      "headers": { "Authorization": "Bearer aa_audit_..." }
    }
  }
}
```

(The exact keys, such as `url` or `serverUrl` and `type: "http"`, vary by
client; check its documentation.) A client that can only start local stdio
servers can use a bridge such as `npx mcp-remote https://mcp.agentaction.dev/mcp
--header "Authorization: Bearer $AGENTACTION_AUDIT_KEY"`, or the self-hosted
stdio server below.

## Create an audit key

An audit key (`aa_audit_...`) is read-only and bound to one workspace. It can
read that workspace's audit events and nothing else.

1. Open the [operator console](https://observability-console.agentaction.dev/)
   and choose the workspace.
2. Go to **Workspace settings > Audit keys**. Only workspace owners can create
   keys.
3. Enter a label such as `claude-code`, select **Create audit key** and copy the
   key. It is shown once; AgentAction keeps only a hash. Revoke it from the same
   page at any time; revocation applies on the next request.

### Passing the audit key

| Method | How | Trade-off |
| --- | --- | --- |
| **`Authorization` header** (preferred) | `Authorization: Bearer aa_audit_...` on the MCP connection | The key goes to the server only. The model, the conversation and the tool-call log never see it. |
| **`audit_key` argument** | Pass `audit_key` to `get_audit_trail` | For clients that cannot set headers. The key is part of the tool call, so the model and the client's conversation log can see it, and it can end up in transcripts. Use a dedicated key with a label you can recognise and revoke it when you are done. |

If both are present the header wins. The server never logs, stores or returns
the key, and error messages never include it. A key sent to a tool that does not
need it is ignored.

## Tools

### `verify_receipt`

Verifies a provider authorization receipt issued by an AgentAction gateway: the
compact signed token (`header.payload.signature`) that the gateway returns as
`authorization_receipt.jws`.

Input: `receipt`, either the token string, an object with a `jws` field, or the
gateway's `/authorize` response (it reads `authorization_receipt.jws`). Up to
16,384 characters.

The server fetches the gateway's public key set (`/.well-known/jwks.json`)
through a private service binding, caches it for five minutes (an unknown
signing key refreshes it, at most every 30 seconds), and checks:

- the token is a well-formed JWS and its algorithm is exactly `RS256`
  (`none`, HMAC and anything else are refused);
- the signature verifies against the key whose `kid` the token names;
- the issuer is `agentpass-cloudflare` and the audience includes
  `agentpass-provider` (the gateway's defaults);
- the token has an expiry and it has not passed, and its issue and not-before
  times are not in the future;
- the signed claims carry a receipt object whose `decision_id` matches `jti`.

Result (`structuredContent`): `valid` (true or false), `reason` and
`reason_code` (`valid`, `malformed`, `algorithm_not_allowed`, `key_not_found`,
`signature_invalid`, `issuer_mismatch`, `audience_mismatch`, `expired`,
`missing_expiry`, `invalid_timestamp`, `not_yet_valid`, `missing_receipt`, `claims_inconsistent`),
per-check results, the token `header`, the decoded `claims`, `issued_at`,
`expires_at`, and `claims_verified`. **When `claims_verified` is false (a
tampered or foreign receipt) the claims are shown for diagnosis only; do not
trust them.** A malformed or invalid receipt is a normal result with
`valid: false`, not a tool error. A tool error means the key set could not be
fetched.

A valid result means the gateway signed this receipt and it has not expired. It
does not by itself prove the action it authorizes has not already been used;
providers also check the receipt's request digest and idempotency key.

### `get_audit_trail`

Reads recent audit events (decisions, approvals, grants, receipts) for one
workspace, newest first.

| Input | Notes |
| --- | --- |
| `workspace_id` | Required. The workspace the key belongs to. |
| `type`, `agent_id`, `intent_id`, `tool`, `approval_id`, `jit_grant_id` | Optional exact-match filters. |
| `limit` | 1 to 250, default 50. |
| `before` | Cursor: the `next_cursor` of a previous call, to read older events. |
| `audit_key` | Fallback when the client cannot set the header. |

Result: `workspace_id`, `events`, `count` and `next_cursor` (null on the last
page). The gateway retains the newest 1,000 events per workspace. Errors are
clear tool errors: no key, a malformed key, `401` (unknown or revoked key) and
`403` (the key reads a different workspace). A missing or wrong key never
returns events.

### `check_mcp_server`

Runs the same credential-free pre-check as the public
[MCP Readiness Check](../console/README.md#endpoint-pre-check-before-provider-authentication).

Input: `url` (a public `https://` MCP endpoint) and optional `protocol` (the
checker's protocol versions; default is the checker's default). It sends no
credentials and executes no tools. Result: reachability, protocol, server name
and version, whether authentication is required, tool count and names, OAuth
scopes, findings and readiness counts, and a note that this is a limited
assessment and not a safety certification.

Private, local, reserved and non-HTTPS targets are refused, as are hostnames
that resolve to such addresses. The tool imports the checker's own endpoint
policy and probe (`console/src/endpoint-policy.ts`,
`console/src/mcp-precheck.ts`), so it enforces the same rules, and the Worker
runs with `global_fetch_strictly_public` like the checker.

## Limits

| Limit | Value |
| --- | --- |
| Request body | 64 KiB (`413` above it) |
| Receipt | 16,384 characters |
| `verify_receipt` rate | 60 calls per minute per client IP |
| `get_audit_trail` rate | 30 calls per minute per client IP (the gateway also authenticates every call) |
| `check_mcp_server` rate | 5 calls per minute per client IP, and 3 checks at once per Worker instance |
| Audit page size | 250 events (default 50) |
| Gateway response read | 1 MiB; key set 64 KiB and 20 keys |
| `check_mcp_server` | Up to 16 requests and 30 seconds per check, as in the checker |

Rate limits use a Workers rate limiter per client IP address and are
approximate and local to a Cloudflare location. If the limiter or the client
address is unavailable, the tools refuse rather than run unlimited. There is no
daily total for `check_mcp_server` on this server (the web checker has one);
treat the limits as preview defaults that may change.

## Self-hosting

The same tool code runs outside Cloudflare.

**stdio (Node 22 or later).** Build the package, then point your MCP client at
`agentaction-mcp`:

```bash
cd mcp-server && npm ci && npm run build
AGENTACTION_GATEWAY_URL=https://your-gateway.example.com \
AGENTACTION_AUDIT_KEY=aa_audit_... \
node dist/stdio.js
```

| Variable | Purpose |
| --- | --- |
| `AGENTACTION_GATEWAY_URL` | Base URL of your gateway. Required for `verify_receipt` and `get_audit_trail`. Must be `https://` (`http://` only for localhost). |
| `AGENTACTION_AUDIT_KEY` | Audit key for `get_audit_trail` (stdio has no request headers; the `audit_key` argument also works). |
| `AGENTACTION_RECEIPT_ISSUER`, `AGENTACTION_RECEIPT_AUDIENCE` | Expected receipt issuer and audience when your gateway sets `AGENTID_RECEIPT_ISSUER` or `AGENTID_RECEIPT_AUDIENCE`. Defaults: `agentpass-cloudflare` and `agentpass-provider`. |

stdio has no rate limits, since only you use it. `check_mcp_server` there makes
requests from your own machine: it applies the same hostname and DNS policy, but
not Cloudflare's strictly-public network boundary, so a DNS answer that changes
between the check and the request is not blocked. Run it in an environment where
that is acceptable.

The npm package (`@agentaction/mcp-server`) is prepared so it can be published
later (`bin`, `files`, `mcpName`). It is not published yet; until then build it
from this repository.

**Docker.** The image runs the stdio server. Build from the repository root
(the build reuses `console/src`) and keep stdin open with `-i`:

```bash
docker build -f mcp-server/Dockerfile -t agentaction-mcp .
docker run -i --rm \
  -e AGENTACTION_GATEWAY_URL=https://your-gateway.example.com \
  -e AGENTACTION_AUDIT_KEY=aa_audit_... \
  agentaction-mcp
```

**Your own Worker.** `wrangler.jsonc` is the hosted configuration: change the
`GATEWAY` service binding, the custom domain, the rate limiter namespace IDs
(unique per Cloudflare account) and `RECEIPT_ISSUER` / `RECEIPT_AUDIENCE`, then
`npx wrangler deploy`. See [`DEPLOY.md`](DEPLOY.md).

## Development

```bash
npm ci
npm test            # tool, Worker and stdio tests, plus a conformance test against the real gateway code
npm run typecheck
npm run smoke       # starts the Worker with wrangler dev and a stub gateway; checks /health, initialize, tools/list
npm run build       # bundles dist/stdio.js
```

`npm test` includes `tests/gateway-conformance.test.ts`, which runs the gateway
Worker in memory, has it sign a real receipt and verifies it with this server's
verifier, so a change to the receipt format fails here.

Related: [`DEPLOY.md`](DEPLOY.md) (what a deploy changes, rollback),
[`PUBLISHING.md`](PUBLISHING.md) (listing in the official MCP Registry),
[`server.json`](server.json) (Registry metadata).
