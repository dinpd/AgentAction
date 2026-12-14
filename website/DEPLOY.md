# Deploying the website

The workflow `.github/workflows/agentaction-site-deploy.yml` builds this site
and deploys it to the Cloudflare Worker `agentaction-site`. For now the site is
served only from <https://agentaction-site.drisw.workers.dev>. No route or
custom domain is configured, so `agentaction.dev` is unaffected.

## What gets deployed

`npm run build` (vinext + `@cloudflare/vite-plugin`) writes the Worker and
static assets to `dist/` and a `.wrangler/deploy/config.json` redirect to
`dist/server/wrangler.json`. That generated config comes from
`localBindingConfig` in `vite.config.ts` (name `agentaction-site`,
`workers_dev: true`, `ASSETS` and `IMAGES` bindings, no D1/R2). The workflow
runs `npm ci`, `npm run lint`, `npm test` and then `npx wrangler deploy
--keep-vars`, and finally polls the workers.dev URL for `/` and `/whats-new`.

## Triggers

- push to `main` touching `website/**`, `recipes/**` or the workflow file;
- a release being published or edited, so the homepage card and `/whats-new`
  pick up new or corrected highlights (the release job always checks out
  `main`, never the tag). Releases made by the Release AgentAction workflow use
  `GITHUB_TOKEN`, which raises no `release` event, so the site also rebuilds
  when that workflow completes successfully (`workflow_run`);
- manual `workflow_dispatch` (only deploys from `main`).

## Repository secrets (GitHub Actions)

- `CLOUDFLARE_API_TOKEN`: token that can edit Workers scripts in the account.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID.

## Worker secrets (project inquiry and research download forms)

The Worker sends mail from `website@agentaction.dev` to `info@agentaction.dev`
through the Cloudflare Email API and reads both values from `env`. Without them
the endpoints return `503 {"error":"Project inquiries are temporarily
unavailable"}`; nothing crashes. Set them once; deploys keep them:

```sh
npx wrangler secret put CLOUDFLARE_EMAIL_API_TOKEN --name agentaction-site
npx wrangler secret put CLOUDFLARE_ACCOUNT_ID --name agentaction-site
```

`CLOUDFLARE_ACCOUNT_ID` is set as a secret rather than a var because the
generated config has an empty `vars` block (`--keep-vars` also protects
dashboard vars). It must be the 32-character hex account ID.

## Domain cutover (not yet done)

1. Verify the workers.dev deployment (pages, `/whats-new`, `/blog`, forms).
2. Replace the apex `agentaction.dev` DNS record (and `www.agentaction.dev` if
   it exists) that points to OpenAI Sites with Worker custom domains for those
   hostnames.
3. Add them as `custom_domain` routes in `localBindingConfig` in
   `vite.config.ts` (`routes: [{ pattern: "agentaction.dev", custom_domain: true }]`)
   so later deploys keep them.

Rollback: remove the custom domains and restore the previous DNS record.
