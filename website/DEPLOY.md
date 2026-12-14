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

## Custom domain

`agentaction.dev` is the Worker's custom domain (`routes` in
`localBindingConfig` in `vite.config.ts`), so every deploy keeps it. It
previously pointed to OpenAI Sites. The deploy job's "Free agentaction.dev" step
did the one-time cutover: when the hostname is not yet this Worker's custom
domain, it logs the apex `A`/`AAAA`/`CNAME` records, uploads them as the
`previous-apex-dns-records` artifact (90 days) and deletes them, and
`wrangler deploy` then creates the custom domain. It refuses to take the
hostname from another Worker. Once the domain is attached the step does nothing.
There is no `www` record.

Rollback: remove the custom domain from the Worker (dashboard: Workers &
Pages > agentaction-site > Settings > Domains & Routes), remove the `routes`
entry, and recreate the records listed in the artifact or run log.
