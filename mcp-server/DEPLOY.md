# Deploying the hosted MCP server

The server runs as the Cloudflare Worker `agentaction-mcp` at
`https://mcp.agentaction.dev/` and is deployed by the hand-started workflow
[`.github/workflows/mcp-server-deploy.yml`](../.github/workflows/mcp-server-deploy.yml).
Nothing deploys on merge or on a tag.

## What a deploy changes

| Area | Change |
| --- | --- |
| Worker | Creates or replaces the Worker `agentaction-mcp` in the account. `workers_dev` and preview URLs are off, so the only public address is the custom domain. |
| Custom domain | Creates `mcp.agentaction.dev` as a custom domain for the Worker: a proxied DNS record and a certificate in the `agentaction.dev` zone. The preflight job refuses to run if `mcp.agentaction.dev` already has a DNS record that is not this Worker's custom domain. |
| Gateway access | Adds a service binding `GATEWAY` to the existing Worker `agentid-gateway`. The gateway is not redeployed, reconfigured or given new secrets, and receives no new public route. The server reads only `/.well-known/jwks.json` and `GET /tenants/<workspace>/audit/events` through the binding. |
| Rate limits | Creates three rate limiter namespaces (`6201`, `6202`, `6203`) used by `VERIFY_LIMITER`, `AUDIT_LIMITER` and `CHECK_LIMITER`. Namespace IDs are unique per Cloudflare account: the MCP checker already uses `247`. Change ours in `wrangler.jsonc` if the account already uses one. |
| Variables | `RECEIPT_ISSUER` and `RECEIPT_AUDIENCE` (defaults `agentpass-cloudflare` and `agentpass-provider`). |
| Data and secrets | None. The Worker is stateless, has no Durable Object, KV, D1 or R2, and holds no secret. An audit key exists only for the duration of a request. |
| Not changed | The gateway, the console, the readiness checker, audit keys, workspace data, DNS records other than `mcp`. |

Because the Worker holds nothing and the gateway is untouched, a deploy is
reversible by removing the Worker.

## Before the first deploy

1. **Cloudflare access.** The repository secrets `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID` must exist. The token needs to edit Workers scripts and
   custom domains, read the `agentaction.dev` zone and edit its DNS (the custom
   domain creates the record). The preflight job checks the token, the gateway
   Worker, zone visibility and the hostname.
2. **Receipt settings must match the gateway.** Receipts carry the issuer and
   audience the gateway was configured with. `wrangler.jsonc` assumes the
   gateway defaults. If the production gateway sets `AGENTID_RECEIPT_ISSUER` or
   `AGENTID_RECEIPT_AUDIENCE` to other values, set `RECEIPT_ISSUER` and
   `RECEIPT_AUDIENCE` to the same values before deploying, or every real receipt
   will report `issuer_mismatch` or `audience_mismatch`.
3. **The gateway must publish a key set.** `AGENTID_RECEIPT_PRIVATE_JWK` or
   `AGENTID_RECEIPT_PUBLIC_JWKS` must be set on the gateway. With neither,
   `/.well-known/jwks.json` has no keys and `verify_receipt` reports
   `key_not_found` for every receipt.
4. **Gateway release.** The gateway must be running 0.61.0 or later, so audit
   keys exist and `GET /tenants/<workspace>/audit/events` accepts them.

## Deploy

1. Run **Deploy MCP Server** from the Actions tab on `main` with **deploy
   unchecked**. It runs the preflight only and changes nothing.
2. Run it again with **deploy** checked. The deploy job installs, runs
   `npm test`, `npm run typecheck` and `npm run smoke`, runs
   `npx wrangler deploy`, then polls `https://mcp.agentaction.dev/health` until
   it returns `ok: true` and `audit_trail_configured: true`.
3. Verify the live server before tagging a release:

```bash
curl -s https://mcp.agentaction.dev/health
curl -s https://mcp.agentaction.dev/mcp -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

   `tools/list` should show `verify_receipt`, `get_audit_trail` and
   `check_mcp_server`. Then, from an MCP client:
   - `verify_receipt` with a receipt from the gateway returns `valid: true`, and
     the same receipt with one character of the payload changed returns
     `valid: false`.
   - `get_audit_trail` with a workspace audit key (as an `Authorization` header)
     returns that workspace's events; without a key it returns an error.
   - `check_mcp_server` with `https://10.0.0.1/mcp` is refused.

## Roll back

Choose the smallest step that works.

1. **Previous Worker version.** With the same Cloudflare credentials as the
   workflow, run `npx wrangler versions list` and then
   `npx wrangler rollback <version-id>` in `mcp-server/`. This restores the
   previous code, bindings and variables within seconds. It is not available
   after the very first deploy, because there is no earlier version.
2. **Take the endpoint offline.** In the Cloudflare dashboard open the Worker
   `agentaction-mcp`, then **Settings > Domains & Routes**, and remove
   `mcp.agentaction.dev`. Requests then stop reaching the Worker. Check the
   `agentaction.dev` DNS tab afterwards and delete the `mcp` record if it
   remains.
3. **Remove the Worker.** `npx wrangler delete agentaction-mcp` deletes the
   Worker and its bindings. Nothing else depends on it.
4. **Ship a fix.** The workflow deploys only from `main`, so revert the commit on
   `main` and run the workflow again.

None of these touch the gateway, the console or any workspace data, and audit
keys keep working because they live in the gateway. If the server was listed in
the MCP Registry, see [`PUBLISHING.md`](PUBLISHING.md) for withdrawing or
updating that listing; the listing points at the URL, so it keeps working or
not as the endpoint does.

## Operating notes

- `GET /health` is public and cheap; use it for uptime checks.
- The code logs nothing about requests, and Workers observability is turned off
  in `wrangler.jsonc`. Do not add logging of request headers or tool arguments:
  the `Authorization` header and the `audit_key` argument can carry an audit key.
- Raise or lower the per-IP limits in `wrangler.jsonc` (`ratelimits`) and
  redeploy. Limits are documented in [`README.md`](README.md#limits).
