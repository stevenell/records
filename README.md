# Dust & Stars — Records

Private vinyl collection flip-through for [records.dustandstars.space](https://records.dustandstars.space).

## Stack

- Astro static site
- Cover art stored in `public/records/covers/`
- Enrichment scripts talk to iTunes / Deezer



## Local dev

```powershell
npm install
npm run dev
```

## Enrichment

```powershell
npm run enrich           # metadata from APIs
npm run localize-covers  # download artwork locally
npm run refresh-genres   # overwrite genres from Deezer
```

Source spreadsheet dump: `../album_listing.json` (see `scripts/enrich_records.mjs`).

## Deploy

Cloudflare Pages — pushes to `main` auto-deploy. Custom domain: `records.dustandstars.space`.
