# خلاصة الفكرة — agent guide

Arabic RTL static site for student/knowledge services. Customers build a custom order, it is sent over WhatsApp, and the owner sets the price per order. No backend: each visitor's login, cart, orders and points live in their own browser (localStorage).

`README.md` (Arabic, for the owner) is the source of truth for publishing steps, the points system, daily use and known limits. Read it before changing any of those.

## Talking with the owner

- Reply in Arabic, in the owner's Saudi dialect, plain and short. The owner is not a developer: give click-by-click steps for anything they must do (GitHub, Netlify, phone).
- When you learn a reusable technique, save it as a project skill in `.claude/skills/<name>/SKILL.md` (English, model-invoked). One skill = one focused idea; put an unrelated technique in its own skill.

## Map

| Path | What |
|---|---|
| `index.html` | The whole site: markup, CSS, JS in one file. Hash routes `#about #order #orders #points #faq`. `#about` is the home page: hero with an example order slip, services, steps, prices by delivery speed, why us, FAQ teaser, closing CTA. |
| `tools/points-signer.html` | Owner-only tool that signs points/status links. Holds the private key in the owner's browser. |
| `tools/update-csp.py` | Recomputes CSP script hashes for both HTML files. |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA (installable app, offline). |
| `netlify.toml` | Netlify headers, and 404s for dev files. |
| `_headers`, `tools/build-pages.sh`, `wrangler.jsonc` | Cloudflare: security headers, a build that copies only site files to `dist/` (gitignored), and the Worker config that serves `dist/` as static assets. |

## Links and hosting

- Official site: https://zubdat-alafkar.mff593396.workers.dev/ — a Cloudflare Worker (static assets from `dist/`, see `wrangler.jsonc`) that Cloudflare Workers Builds deploys from `main` on every merge.
- Netlify (https://zubdat-alafkar.netlify.app/) still deploys `main` and keeps deploy previews for PRs, but its page now redirects visitors to the official site, carrying their `kf.*` localStorage in the hash (`#kf-move=…&then=<old hash>`); the new origin imports it only if it has no `kf.users`/`kf.orders` yet, then restores the old hash. Keep the Netlify site alive for a few weeks.
- GitHub Pages still publishes `main` at https://mff593396-gif.github.io/-/ . It hosts the points tool at `/tools/points-signer.html`, and the site redirects its visitors to the official site with `location.hash` kept. The tool's `SITE` is the official URL and it auto-upgrades a saved GitHub or Netlify URL. The tool stays on the GitHub origin because the owner's key and ledger are stored there.
- **Moving to Cloudflare (in progress).** Cloudflare's dashboard now creates a Worker by default (Workers Builds: build command + deploy command), so the site is served as a Worker with static assets: `wrangler.jsonc` (`name` must equal the project name in the dashboard, `zubdat-alafkar`), build command `sh tools/build-pages.sh`, deploy command `npx wrangler deploy`. A Pages project (output `dist`) also works with the same build. `_headers` applies in both. Step 1 merged. Step 2, once the owner sends the real `*.workers.dev` / `*.pages.dev` URL: make it the official URL (canonical, og tags, `SITE` in the points tool), redirect github.io there, and redirect the Netlify host there while carrying the visitor's `kf.*` localStorage in the hash so logins, orders and points survive (see skill `static-hosting-moves`). Keep the Netlify site alive for a few weeks after.
- Workflow: commit on the session branch, open a PR to `main`, and merge only after the owner asks to publish.

## Invariants

- **CSP:** both pages allow only hashed inline scripts. After editing any `<script>`, run `python3 tools/update-csp.py` (check with `--check`). Editing the `kf-points-key` meta needs no rehash.
- **Points key:** `<meta name="kf-points-key">` in `index.html` holds the owner's real public key (ECDSA P-256). Keep it as is. Points are granted only by signed links verified against it (see skill `signed-links`). Private keys and backup files stay out of the repo.
- **Orders and prices:** custom orders only. Prices start from 20 SAR (`CONFIG.MIN_PRICE`, also written in page text: search `20 ريال`). The order form has a delivery-speed choice (`URGENCY`): عادي +0% (by size), مستعجل +10% (within 1 to 1.5 days), ضروري +30% (same day). It is stored per order and shown in cart, preview, WhatsApp message and order cards; it resets to عادي after sending. The owner still sends the final price on WhatsApp. Default theme is light (white); dark only when chosen.
- **Design (Dec 2026 redesign, from the owner's reference screenshots):** paper `#F7F4EE`, deep plum `--plum #2B1858` for featured surfaces (slip, featured cards, footer), gold `--gold #F2AC17` (the logo drop) as accent. Fonts: Alexandria (headings) + Readex Pro (body). Floating pill top bar with inline nav on desktop (`.topnav`, kept in sync by `route()`), drawer on mobile. Line icons are SVG symbols (`i-sum i-cap i-image i-book i-bulb i-tag i-clock i-shield i-bolt i-flame`, `drop-mark`); emojis remain only in the WhatsApp message. Owner asked that it must not look AI-made: no invented stats or claims, no eyebrow labels, numbers only on the real 4-step sequence.
- **Hero motion:** one CSS-only load sequence (skill `css-load-sequence`): the head script adds `hero-anim` unless reduced motion; headline lines rise, then the slip prints in when 30% visible (IntersectionObserver adds `.play`), the logo drop falls onto the price, `.done` stops replays. Slip speed buttons and price-tier buttons set `state.urgency` (`pick-speed`, `slip-order`). Prices shown from `startPrice()` via `data-price-of`.
- **Scroll motion (owner asked for it):** `setupReveal()` marks home sections and cards `data-reveal`; an IntersectionObserver adds `.in` once, staggering items that enter together (`--rd`); the steps line draws after its step. Uses the individual `translate`/`opacity` properties so it never fights the price tiers' hover, which uses `scale`/`rotate`: on fine pointers `.tier:hover` grows 5% and tilts 2deg clockwise with a spring ease; on touch screens `setupTierLift()` gives the tier crossing the middle of the screen `.lift` (3%, 1.5deg). All off under reduced motion (no `hero-anim` class).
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

Merged: PR #8 (prices from 20 SAR, delivery-speed bar, Cloudflare build files).

Merged: PR #9 (redesign), PR #10 (scroll reveal, tilted price tiers).

Open: Cloudflare move. Owner is creating the Worker project; step 2 waits for its URL.
