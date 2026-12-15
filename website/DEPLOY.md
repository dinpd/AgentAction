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

## Email (project inquiry and research download forms)

The Worker sends mail from `website@agentaction.dev` to `info@agentaction.dev`
through the Cloudflare Email Service `send_email` Workers binding (`env.EMAIL`,
declared in `localBindingConfig` in `vite.config.ts`). The binding is locked to
the single destination `info@agentaction.dev` and the sender
`website@agentaction.dev`. `agentaction.dev` is onboarded for Email Sending.
No secrets are needed. If the binding is missing the endpoints return
`503 {"error":"Project inquiries are temporarily unavailable"}`; nothing
crashes.

If `CLOUDFLARE_EMAIL_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` secrets were ever set
on the Worker, they are unused and can be deleted:

```sh
npx wrangler secret delete CLOUDFLARE_EMAIL_API_TOKEN --name agentaction-site
npx wrangler secret delete CLOUDFLARE_ACCOUNT_ID --name agentaction-site
```

## Custom domain

`agentaction.dev` is the Worker's custom domain (`routes` in
`localBindingConfig` in `vite.config.ts`), so every deploy keeps it. It
previously pointed to OpenAI Sites. The one-time cutover was finished by hand in the Cloudflare dashboard: the two apex `A` records were
deleted and the custom domain was added to the Worker, because the CI token
lacks DNS edit permission. The deploy job's "Free agentaction.dev" step is now a
no-op guard that confirms the hostname is attached to this Worker (it refuses
to take it from another Worker). There is no `www` record.

Rollback: remove the custom domain from the Worker (dashboard: Workers &
Pages > agentaction-site > Settings > Domains & Routes), remove the `routes`
entry, and recreate the records listed in the artifact or run log.
