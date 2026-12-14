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

The production workflow runs on pushes to `main`, applies pending D1 migrations, and deploys to Cloudflare Pages. To enable it, add the GitHub Actions repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Create the token in Cloudflare with Account-level **Cloudflare Pages: Edit** and **D1: Edit** permissions for this account. Do not commit the token to the repository. You can also trigger the workflow manually from GitHub Actions.

Until those secrets are configured, or if the workflow fails, deploy manually after applying pending remote migrations:

```sh
npx wrangler pages deploy . --project-name commonplace-timeline --branch main
```

## Footer build timestamp

The footer timestamp is refreshed automatically before every commit by the repository's pre-commit hook. Enable it once after cloning:

```sh
git config core.hooksPath .githooks
```

Commits pushed to GitHub then include their UTC commit-build timestamp in the footer. A push only deploys automatically when the workflow credentials are configured.

GitHub Pages is no longer the recommended host because this app uses Cloudflare Pages Functions and D1.

## Timeline entry types

Entries can be people, events, or places. People have a birth year, optional end year (blank means present), birth location, and place of rest. Events have a start year, optional end year, and optional location. Places have an optional built/opened/established year and optional location; undated places appear separately without a position on the Gantt axis. Tags are shared across all entry types, and each type has an independent visibility toggle. History and Personal categories also have separate visibility toggles, remembered on each device.

Each location and linked place has a "Visited" tickbox, shown as a ✓ on the timeline.

Create a place entry first to select it as a person's birth or resting place, or as the specific place for an event. Location text can still be entered separately, including for existing entries. Linked place names and addresses update when the place changes; to delete a place or change its type, first remove its links from other entries. Place fields are searchable pickers (type part of a name; up to 8 matches shown; use the × button to unlink), independent of timeline visibility filters.

Dates use year precision, consistent with the existing timeline and D1 schema. Existing buildings are shown as places after migration `0003_place_references.sql`; existing location text is retained.
