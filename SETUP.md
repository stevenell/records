# Dust & Stars records — dynamic setup

This site runs as **Astro SSR on Cloudflare Workers** backed by the shared **D1**
database `dustandstars` (the `records` table) and the shared **R2** bucket
`dustandstars-covers`. `/admin` and `/api/*` are protected by Cloudflare Access.

The full, shared setup guide (creating D1/R2/KV, Access, secrets) lives in the
**books** repo: `../books/SETUP.md`. Records-specific notes:

- Seed this site's table into the shared DB:
  ```
  npm run db:remote     # remote D1   (npm run db:local for dev)
  ```
- `wrangler.jsonc` already points at the shared `dustandstars` database and the
  `SESSION` KV namespace used by the Astro adapter.
- `EMILY_EMAIL` / `STEVEN_EMAIL` are **Worker secrets**, not committed vars,
  since this repo is public. Set them with `npx wrangler secret put`; `.dev.vars`
  (gitignored) supplies them locally.
- Add a Cloudflare Access application over `records.dustandstars.space` paths
  `admin` and `api`. Until that exists the admin is unreachable rather than
  open: the app returns 403 for any request without an allowlisted Access
  identity.

## Local development

```
npm run db:local
npm run dev
```
