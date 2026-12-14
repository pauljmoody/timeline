# Commonplace Timeline

A simple personal history timeline built with plain HTML, CSS, and JavaScript. Events are stored in Cloudflare D1 and synchronized across devices.

## Cloudflare setup

The repository includes:

- D1 migrations in `migrations/`
- Pages Functions under `functions/api/`
- A D1 binding in `wrangler.toml`
- Password protection using the `TIMELINE_PASSWORD` Pages secret

The app is deployed at:

- https://commonplace-timeline.pages.dev
- https://f769c411.commonplace-timeline.pages.dev

## Run locally

Install Wrangler and run the local Pages environment:

```sh
npx wrangler pages dev . --port 4173
```

The local password is stored in the ignored `.dev.vars` file. Open `http://localhost:4173`.

## Database commands

```sh
npx wrangler d1 migrations apply commonplace-timeline --local
npx wrangler d1 migrations apply commonplace-timeline --remote
npx wrangler d1 execute commonplace-timeline --remote --command "SELECT * FROM events"
```

## Deploy

```sh
npx wrangler pages deploy . --project-name commonplace-timeline --branch main
```

## Footer build timestamp

The footer timestamp is refreshed automatically before every commit by the repository's pre-commit hook. Enable it once after cloning:

```sh
git config core.hooksPath .githooks
```

Commits pushed to Cloudflare then include their UTC commit-build timestamp in the footer.

GitHub Pages is no longer the recommended host because this app uses Cloudflare Pages Functions and D1.

## Timeline entry types

Entries can be people, events, or buildings/structures. People have a birth year, optional end year (blank means present), birth location, and place of rest. Events have a start year, optional end year, and optional location. Buildings/structures have a built/opened year and location. Tags are shared across all entry types, and each type has an independent visibility toggle.

Dates use year precision, consistent with the existing timeline and D1 schema. Existing rows remain events when migration `0002_add_entry_types.sql` is applied.
