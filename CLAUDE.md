# خلاصة الفكرة — agent guide

Arabic RTL static site for student/knowledge services. Customers build a custom order, it is sent over WhatsApp, and the owner sets the price per order. No backend: each visitor's login, cart, orders and points live in their own browser (localStorage).

`README.md` (Arabic, for the owner) is the source of truth for publishing steps, the points system, daily use and known limits. Read it before changing any of those.

## Talking with the owner

- Reply in Arabic, in the owner's Saudi dialect, plain and short. The owner is not a developer: give click-by-click steps for anything they must do (GitHub, Netlify, phone).
- When you learn a reusable technique, save it as a project skill in `.claude/skills/<name>/SKILL.md` (English, model-invoked). One skill = one focused idea; put an unrelated technique in its own skill.

## Map

| Path | What |
|---|---|
| `index.html` | The whole site: markup, CSS, JS in one file. Hash routes `#about #order #orders #points #faq`. |
| `tools/points-signer.html` | Owner-only tool that signs points/status links. Holds the private key in the owner's browser. |
| `tools/update-csp.py` | Recomputes CSP script hashes for both HTML files. |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA (installable app, offline). |
| `netlify.toml` | Netlify headers, and 404s for dev files. |
| `_headers`, `tools/build-pages.sh` | Cloudflare Pages: security headers, and a build that copies only site files to `dist/` (gitignored). |

## Links and hosting

- Official site: https://zubdat-alafkar.netlify.app/ — Netlify deploys `main` automatically on every merge.
- GitHub Pages still publishes `main` at https://mff593396-gif.github.io/-/ . It hosts the points tool at `/tools/points-signer.html`, and the site redirects its visitors to Netlify with `location.hash` kept. The tool stays on the GitHub origin because the owner's key and ledger are stored there.
- **Moving to Cloudflare Pages (in progress).** Step 1 (this branch): `_headers` and `tools/build-pages.sh`; the owner creates the Pages project (build command `sh tools/build-pages.sh`, output `dist`). Step 2, once the owner sends the real `*.pages.dev` URL: make it the official URL (canonical, og tags, `SITE` in the points tool), redirect github.io there, and redirect the Netlify host there while carrying the visitor's `kf.*` localStorage in the hash so logins, orders and points survive (see skill `static-hosting-moves`). Keep the Netlify site alive for a few weeks after.
- Workflow: commit on the session branch, open a PR to `main`, and merge only after the owner asks to publish.

## Invariants

- **CSP:** both pages allow only hashed inline scripts. After editing any `<script>`, run `python3 tools/update-csp.py` (check with `--check`). Editing the `kf-points-key` meta needs no rehash.
- **Points key:** `<meta name="kf-points-key">` in `index.html` holds the owner's real public key (ECDSA P-256). Keep it as is. Points are granted only by signed links verified against it (see skill `signed-links`). Private keys and backup files stay out of the repo.
- **Orders and prices:** custom orders only. Prices start from 20 SAR (`CONFIG.MIN_PRICE`, also written in page text: search `20 ريال`). The order form has a delivery-speed choice (`URGENCY`): عادي +0% (by size), مستعجل +10% (within 1 to 1.5 days), ضروري +30% (same day). It is stored per order and shown in cart, preview, WhatsApp message and order cards; it resets to عادي after sending. The owner still sends the final price on WhatsApp. Default theme is light (white); dark only when chosen.
- **Logo:** inline SVG `<symbol id="logo-mark">` (purple single-stroke «خ» via `currentColor`, gold drop). Icons in `icons/` are rendered from it (skill `logo-to-svg`). When cached files change, bump `VERSION` in `sw.js`.
- **Preview-safe:** storage falls back to memory, forms work by button click, intro re-measures on resize (skill `preview-safe-pages`).

## Testing

Serve locally with `python3 -m http.server 8765 --bind 127.0.0.1` (background) and drive it with Node Playwright (`NODE_PATH="$(npm root -g)"`, Chromium is preinstalled). Contexts that use `page.route` need `serviceWorkers: 'block'`. Before a PR: `update-csp.py --check` passes, no console errors, order → WhatsApp preview, login persists, a signed points link is accepted once and a forged one is rejected, PWA installable (`Page.getInstallabilityErrors` empty).

## graphify (code knowledge graph)

Project skill in `.claude/skills/graphify/` (from Graphify-Labs/graphify v0.9.127, Apache-2.0). CLI install: `uv tool install graphifyy==0.9.127` (puts `graphify` in `~/.local/bin`).

- Build or refresh the AST graph: `graphify update .` (about 1 s, no LLM). Output goes to `graphify-out/`, which is gitignored; `.graphifyignore` skips `.claude/`, `icons/` and `skills-lock.json`.
- Lookups: `graphify outline FILE`, `graphify def NAME`, `graphify callers NAME`, `graphify query "<question>"`.
- Limit: the AST pass does not parse the inline `<script>` in `index.html` or `tools/points-signer.html`, so for the site's JS read the file directly. A full `/graphify` run (semantic, uses the model) covers them.
- `graphify-out/` must never be committed: Netlify publishes the repo root.

## Status (2026-12-05)

Live and working on Netlify: custom orders, login, signed points links (owner tested successfully), new logo, installable PWA. Last merged PR: #6.

Open: prices from 20 SAR and the delivery-speed bar (done on branch, awaiting publish); Cloudflare Pages move (step 1 done, step 2 waits for the owner's URL); a redesign from reference sites the owner will send.
