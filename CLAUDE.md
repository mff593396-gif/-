# خلاصة الفكرة — agent guide

Arabic RTL site for student/knowledge services. Customers build a custom order, it is saved to their account on the server and sent over WhatsApp, and the owner sets the price per order. Accounts (phone + 4-digit PIN), orders, points and coupons live on a Cloudflare Worker with SQLite (Durable Object). The owner runs everything from a private Telegram bot. Only theme, cart and draft stay in the browser.

`README.md` (Arabic, for the owner) is the source of truth for publishing steps, the points system, daily use and known limits. Read it before changing any of those.

## Talking with the owner

- Reply in Arabic, in the owner's Saudi dialect, plain and short. The owner is not a developer: give click-by-click steps for anything they must do (GitHub, Netlify, phone).
- When you learn a reusable technique, save it as a project skill in `.claude/skills/<name>/SKILL.md` (English, model-invoked). One skill = one focused idea; put an unrelated technique in its own skill.

## Map

| Path | What |
|---|---|
| `index.html` | The whole site: markup, CSS, JS in one file. Hash routes `#about #order #orders #points #faq`. `#about` is the home page: hero with an example order slip, services, steps, prices by delivery speed, why us, FAQ teaser, closing CTA. |
| `worker/index.js` | Server: `/api/*` (status, login, logout, me, orders, redeem) and `/tg/webhook` (owner bot). One Durable Object `Store` with SQLite tables customers, sessions, orders, ledger, coupons, kv, hits. |
| `tools/update-csp.py` | Recomputes CSP script hashes for `index.html`. |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA (installable app, offline). |
| `netlify.toml` | Netlify headers, and 404s for dev files. |
| `_headers`, `tools/build-pages.sh`, `wrangler.jsonc` | Cloudflare: security headers, a build that copies only site files to `dist/` (gitignored), and the Worker config (static assets from `dist/`, `main` = `worker/index.js`, Durable Object `STORE` with migration `v1`, vars `OWNER_PHONE`, `SITE_HOST`). |

## Links and hosting

- Official site: https://zubdat-alafkar.mff593396.workers.dev/ — a Cloudflare Worker (static assets from `dist/`, see `wrangler.jsonc`) that Cloudflare Workers Builds deploys from `main` on every merge.
- Netlify (https://zubdat-alafkar.netlify.app/) still deploys `main` and keeps deploy previews for PRs, but its page now redirects visitors to the official site, carrying their `kf.*` localStorage in the hash (`#kf-move=…&then=<old hash>`); the new origin imports it only if it has no `kf.users`/`kf.orders` yet, then restores the old hash. Keep the Netlify site alive for a few weeks.
- GitHub Pages still publishes `main` at https://mff593396-gif.github.io/-/ . Its page redirects visitors to the official site with `location.hash` kept.
- Netlify deploy previews have no server, so accounts, orders and points can only be tried on the official site (or locally with `wrangler dev`, see Testing).
- Workflow: commit on the session branch, open a PR to `main`, and merge only after the owner asks to publish.

## Invariants

- **CSP:** both pages allow only hashed inline scripts. After editing any `<script>`, run `python3 tools/update-csp.py` (check with `--check`). Editing the `kf-points-key` meta needs no rehash.
- **Accounts and points (server):** login = phone + 4-digit PIN (PBKDF2, 5 wrong → 15 min lock, owner can reset from the bot so the next login picks a new PIN). Session is an HttpOnly SameSite=Strict cookie `kf_s`; every POST needs header `x-kf: 1` and same Origin. Points = a quarter point per riyal from the first riyal, whole points only (`floor(paid / 4)`), added only when the owner marks an order delivered with the paid amount in the bot; the 5 welcome points are pending until the first delivered order. Rewards: 10 → 2 SAR, 25 → 6, 50 → 15. The old 10-per-riyal points were wiped once (kv flag `wipe_points_2026_12`, ledger cleared, coupons kept). Use `ptsTxt(n)` for «نقطة/نقطتان/نقاط» with numbers. Coupons are created and validated by the server. Daily limit 15 orders is global (Saudi day). Signed points links and `tools/points-signer.html` are retired; old `#points?c=` links show a notice. Constants live in both `worker/index.js` and `CONFIG` in `index.html`: keep them equal.
- **Owner bot:** secret `TELEGRAM_TOKEN` (dashboard). The webhook registers itself on the first `/api/status` on `SITE_HOST`, with a random secret token checked on every update. The owner claims the bot by sharing their own Telegram contact; it must equal `OWNER_PHONE`, and only one owner can be linked (`kv.owner_chat`). Buttons: status steps, delivered → amount buttons or typed amount, menu for open orders, customer lookup, today summary. The customer card shows registration date, last activity, balance, orders and total paid, unused coupons, last 5 orders, lock state; buttons for WhatsApp, +/- points, set a new PIN typed by the owner (then a WhatsApp button that sends it), or let the customer pick one. PINs are never shown: only their PBKDF2 hash is stored. Tests can point `TG_API` at a fake server.
- **Orders and prices:** custom orders only. Prices start from 20 SAR (`CONFIG.MIN_PRICE`, also written in page text: search `20 ريال`). The order form has a delivery-speed choice (`URGENCY`): عادي +0% (by size), مستعجل +10% (within 1 to 1.5 days), ضروري +30% (same day). It is stored per order and shown in cart, preview, WhatsApp message and order cards; it resets to عادي after sending. The owner still sends the final price on WhatsApp. Default theme is light (white); dark only when chosen.
- **Design (Dec 2026 redesign, from the owner's reference screenshots):** paper `#F7F4EE`, deep plum `--plum #2B1858` for featured surfaces (slip, featured cards, footer), gold `--gold #F2AC17` (the logo drop) as accent. Fonts: Alexandria (headings) + Readex Pro (body). Floating pill top bar with inline nav on desktop (`.topnav`, kept in sync by `route()`), drawer on mobile. Line icons are SVG symbols (`i-sum i-cap i-image i-book i-bulb i-tag i-clock i-shield i-bolt i-flame`, `drop-mark`); emojis remain only in the WhatsApp message. Owner asked that it must not look AI-made: no invented stats or claims, no eyebrow labels, numbers only on the real 4-step sequence.
- **Hero motion:** one CSS-only load sequence (skill `css-load-sequence`): the head script adds `hero-anim` unless reduced motion; headline lines rise, then the slip prints in when 30% visible (IntersectionObserver adds `.play`), the logo drop falls onto the price, `.done` stops replays. Slip speed buttons and price-tier buttons set `state.urgency` (`pick-speed`, `slip-order`). Prices shown from `startPrice()` via `data-price-of`.
- **Scroll motion (owner asked for it):** `setupReveal()` marks home sections and cards `data-reveal`; an IntersectionObserver adds `.in` once, staggering items that enter together (`--rd`); the steps line draws after its step. Uses the individual `translate`/`opacity` properties so it never fights the price tiers' hover, which uses `scale`/`rotate`: on fine pointers `.tier:hover` grows 5% and tilts 2deg clockwise with a spring ease; on touch screens `setupTierLift()` gives the tier crossing the middle of the screen `.lift` (3%, 1.5deg). All off under reduced motion (no `hero-anim` class).
- **Logo:** inline SVG `<symbol id="logo-mark">` (purple single-stroke «خ» via `currentColor`, gold drop). Icons in `icons/` are rendered from it (skill `logo-to-svg`). When cached files change, bump `VERSION` in `sw.js`.
- **Preview-safe:** storage falls back to memory, forms work by button click, intro re-measures on resize (skill `preview-safe-pages`).

## Testing

Serve locally with `python3 -m http.server 8765 --bind 127.0.0.1` (background) and drive it with Node Playwright (`NODE_PATH="$(npm root -g)"`, Chromium is preinstalled). Contexts that use `page.route` need `serviceWorkers: 'block'`. For the server run `sh tools/build-pages.sh` then `npx --yes wrangler@4 dev --port 8787 --ip 127.0.0.1 --persist-to <tmp> --var TELEGRAM_TOKEN:TEST --var TG_API:http://127.0.0.1:9999 --var SITE_HOST:127.0.0.1:8787` with a small fake Telegram server on :9999 that logs calls; drive `/tg/webhook` with the `x-telegram-bot-api-secret-token` it registered. Before a PR: `update-csp.py --check` passes, no console errors, register → order → WhatsApp opens and the bot gets the order, owner delivers in the bot → points appear, redeem → coupon, login from a second context sees the same account, PWA installable (`Page.getInstallabilityErrors` empty).

## graphify (code knowledge graph)

Project skill in `.claude/skills/graphify/` (from Graphify-Labs/graphify v0.9.127, Apache-2.0). CLI install: `uv tool install graphifyy==0.9.127` (puts `graphify` in `~/.local/bin`).

- Build or refresh the AST graph: `graphify update .` (about 1 s, no LLM). Output goes to `graphify-out/`, which is gitignored; `.graphifyignore` skips `.claude/`, `icons/` and `skills-lock.json`.
- Lookups: `graphify outline FILE`, `graphify def NAME`, `graphify callers NAME`, `graphify query "<question>"`.
- Limit: the AST pass does not parse the inline `<script>` in `index.html`, so for the site JS read the file directly; `worker/index.js` is a plain JS file and is in the graph. A full `/graphify` run (semantic, uses the model) covers both.
- `graphify-out/` must never be committed: Netlify publishes the repo root.

## Status (2026-12-06)

Live on Cloudflare and confirmed by the owner: redesign, scroll motion, prices by delivery speed, Netlify/GitHub redirect with data move, server accounts, orders and points with the Telegram owner bot (PRs #11, #12). The first production deploy created the Durable Object (preview builds of a branch that adds a Durable Object migration fail by design, see skill `static-hosting-moves`).

On branch: new points rule (quarter point per riyal, whole points), rewards and welcome divided by 10, one-time wipe of old points, richer customer card and owner-set PIN in the bot.
