---
name: static-hosting-moves
description: Publish and move static sites between GitHub Pages and Netlify without breaking links or user data. Use when a deployed site still shows an old version, when choosing or switching hosts, or when changing a site's URL.
---

# Static hosting: GitHub Pages and Netlify

## Find out how the site is published before changing anything

- GitHub Pages "Deploy from a branch" shows up in Actions as runs named `pages build and deployment` on that branch. In that mode a custom deploy workflow using `actions/deploy-pages` fails, so do not add one; the branch content is the site.
- "Old version on the live link" almost always means the work is on a side branch and the published branch was never merged. Check `git log origin/main` and the latest Pages run's `head_sha`.
- Branch mode runs Jekyll: dot-folders (`.claude/`) are skipped, HTML without front matter is copied as-is.

## Netlify

- `netlify.toml` at the repo root: `[build] publish = "."` (no build step for a plain site), `[[headers]]` for security headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS; `X-Robots-Tag`/`X-Frame-Options` on private tool pages; `Cache-Control: no-cache` on `sw.js`), `[[redirects]]` with `status = 404, force = true` to hide dev files.
- The owner imports the repo in the Netlify UI (Add new project → Import from GitHub); after that every merge to `main` deploys automatically.

## Moving to a new URL

- **User data is per origin.** `localStorage` on `user.github.io` is invisible on `name.netlify.app`: customers lose logins, carts and local balances. Move before real users arrive, and pick one official URL for good.
- Redirect the old host from the page itself, first thing in `<head>`: `if (location.hostname === 'old.host') location.replace('https://new.host/' + location.hash)`. Keeping `location.hash` preserves deep links and hash-carried tokens. Add `<link rel="canonical">`.
- Pages that store their own data (an owner tool) should stay on their original origin, or be migrated by exporting and importing a backup.
- Update every place that builds absolute links (owner tools, Open Graph tags, README), and auto-upgrade a saved old URL in tools so the owner does not have to.

## Verify

Playwright can serve both hosts locally with `context.route('https://old.host/**', ...)` and `context.route('https://new.host/**', ...)` fulfilling the local file, then assert the redirect lands on the new host with the hash intact.

## Cloudflare Pages

- Owner creates it once: Workers & Pages → Create application → Pages → Connect to Git, branch `main`, preset None.
- Pages has no forced-404 redirects like Netlify, so hide dev files with a build step instead: a tiny `sh` script copies only the public files (and `_headers`) into `dist/`; build command `sh tools/build-pages.sh`, output `dist`. Gitignore `dist/`.
- `_headers` (in the output dir) replaces `netlify.toml` `[[headers]]`: a path line, then indented `Name: value` lines. Rules that match stack.
- Rerun the CSP hash script before building, or the copy in `dist/` carries stale hashes and the page script is blocked.
- Deploy the new host first and learn its real URL (a taken `*.pages.dev` name gets a suffix) before turning on any redirect to it.

## Cloudflare Workers (what the dashboard creates now)

- "Create application" now usually opens a **Worker** form with *Build command*, *Deploy command* (`npx wrangler deploy`) and *Preview command*, not the Pages form with an output directory. A static site works there as a Worker with static assets.
- Commit `wrangler.jsonc` with `"name"` equal to the project name typed in the dashboard and `"assets": { "directory": "./dist" }`; set the build command to the copy script. Check locally with `npx --yes wrangler@4 deploy --dry-run --config wrangler.jsonc` (no login needed); it lists the asset count.
- Without a config, `wrangler deploy` may still succeed by publishing the repo root, dev files included. After the config is merged, confirm by opening `<site>/README.md`: it must 404.
- `_headers` in the assets directory works the same as on Pages. The URL is `<name>.<account-subdomain>.workers.dev`.
- A branch that adds a Durable Object (`migrations` / new class) fails its Workers Builds preview (`versions upload` cannot apply DO lifecycle changes); only the production `wrangler deploy` after merge creates it. Expect the red preview check, merge, then confirm the production build. On this project the preview check stayed red on later branches too, with no Durable Object change, so do not assume it recovers: read the build log in the dashboard. Dashboard secrets can only be added once the Worker has code, not while it serves static assets only.
- Merge the config first and confirm the new build before turning on any redirect to it: if that build fails, the old deployment keeps serving and visitors carrying data would land on a page that cannot import it.

## Carrying visitor data to the new origin

When the old host redirects, it can pack the visitor's own `localStorage` keys (a fixed prefix such as `kf.`) into the URL hash, which never reaches a server: `#move=<encodeURIComponent(JSON)>&then=<old hash>`. The new host's first `<head>` script imports it only when it has no data of its own and only whitelisted keys, then `history.replaceState` to the original hash before the app routes. Keep the old host serving that redirect for a few weeks.
