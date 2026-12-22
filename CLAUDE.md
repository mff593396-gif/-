# خلاصة الفكرة — agent guide

Arabic RTL site for student/knowledge services. Customers build a custom order, it is saved to their account on the server and sent over WhatsApp, and the owner sets the price per order. Accounts (phone + 4-digit PIN), orders, points and coupons live on a Cloudflare Worker with SQLite (Durable Object). The owner runs everything from a private Telegram bot. Only theme, cart and draft stay in the browser.

`README.md` (Arabic, for the owner) is the source of truth for publishing steps, the points system, daily use and known limits. Read it before changing any of those.

## Talking with the owner

- Reply in Arabic, in the owner's Saudi dialect, plain and short. The owner is not a developer: give click-by-click steps for anything they must do (GitHub, Netlify, phone).
- When you learn a reusable technique, save it as a project skill in `.claude/skills/<name>/SKILL.md` (English, model-invoked). One skill = one focused idea; put an unrelated technique in its own skill.

## Map

| Path | What |
|---|---|
| `index.html` | The whole site: markup, CSS, JS in one file. Hash routes `#about #order #orders #points #faq`. `#about` is the home page: hero paragraph + headline, services index, steps with an example chat, prices as books, points calculator, facts + FAQ, closing CTA. |
| `fonts/` | Self-hosted subset fonts (Reem Kufi 600–700, Zain 400 and 700) and their OFL licences. |
| `worker/index.js` | Server: `/api/*` (status, login, logout, me, orders, redeem) and `/tg/webhook` (owner bot). One Durable Object `Store` with SQLite tables customers, sessions, orders, ledger, coupons, kv, hits. |
| `tools/update-csp.py` | Recomputes CSP script hashes for `index.html`. |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA (installable app, offline). |
| `netlify.toml` | Netlify headers, and 404s for dev files. |
| `_headers`, `tools/build-pages.sh`, `wrangler.jsonc` | Cloudflare: security headers, a build that copies only site files to `dist/` (gitignored), and the Worker config (static assets from `dist/`, `main` = `worker/index.js`, Durable Object `STORE` with migration `v1`, vars `OWNER_PHONE`, `SITE_HOST`). |

## Links and hosting

- Official site: https://zubdat-alafkar.mff593396.workers.dev/ — a Cloudflare Worker (static assets from `dist/`, see `wrangler.jsonc`) that Cloudflare Workers Builds deploys from `main` on every merge.
- Netlify (https://zubdat-alafkar.netlify.app/) still deploys `main` and keeps deploy previews for PRs, but its page now redirects visitors to the official site, carrying their `kf.*` localStorage in the hash (`#kf-move=…&then=<old hash>`); the new origin imports it only if it has no `kf.users`/`kf.orders` yet, then restores the old hash. Since PR #12 those keys are ignored and deleted on load (accounts live on the server), so the move now mainly keeps old links and points-link hashes working. Keep the Netlify site alive until about early January 2027, then it can be removed.
- GitHub Pages still publishes `main` at https://mff593396-gif.github.io/-/ . Its page redirects visitors to the official site with `location.hash` kept.
- Netlify deploy previews have no server, so accounts, orders and points can only be tried on the official site (or locally with `wrangler dev`, see Testing).
- Workflow: commit on the session branch, open a PR to `main`, and merge only after the owner asks to publish.

## Invariants

- **CSP:** `index.html` allows only its hashed inline scripts and connects only to its own origin (`/api`). After editing any `<script>`, run `python3 tools/update-csp.py` (check with `--check`), then rebuild `dist/` before testing.
- **Accounts and points (server):** login = phone + 4-digit PIN (PBKDF2, 5 wrong → 15 min lock, owner can reset from the bot so the next login picks a new PIN). Session is an HttpOnly SameSite=Strict cookie `kf_s`; every POST needs header `x-kf: 1` and same Origin. Points = a quarter point per riyal from the first riyal, whole points only (`floor(paid / 4)`), added only when the owner marks an order delivered with the paid amount in the bot; the 5 welcome points are pending until the first delivered order. Rewards: 10 → 2 SAR, 25 → 6, 50 → 15. The old 10-per-riyal points were wiped once (kv flag `wipe_points_2026_12`, ledger cleared, coupons kept). Use `ptsTxt(n)` for «نقطة/نقطتان/نقاط» with numbers. Coupons are created and validated by the server. Daily limit 15 orders is global (Saudi day). Signed points links and `tools/points-signer.html` are retired; old `#points?c=` links show a notice. Constants live in both `worker/index.js` and `CONFIG` in `index.html`: keep them equal.
- **Owner bot:** secret `TELEGRAM_TOKEN` (dashboard). The webhook registers itself on the first `/api/status` on `SITE_HOST`, with a random secret token checked on every update. The owner claims the bot by sharing their own Telegram contact; it must equal `OWNER_PHONE`, and only one owner can be linked (`kv.owner_chat`). Buttons: status steps, delivered → amount buttons or typed amount, menu for open orders, customer lookup, today summary. The customer card shows registration date, last activity, balance, orders and total paid, unused coupons, last 5 orders, lock state; buttons for WhatsApp, +/- points, set a new PIN typed by the owner (then a WhatsApp button that sends it), or let the customer pick one. PINs are never shown: only their PBKDF2 hash is stored. Tests can point `TG_API` at a fake server.
- **Orders and prices:** custom orders only. Prices start from 20 SAR (`CONFIG.MIN_PRICE`, also written in page text: search `20 ريال`). The order form has a delivery-speed choice (`URGENCY`): عادي +0% (by size), مستعجل +10% (within 1 to 1.5 days), ضروري +30% (same day). It is stored per order and shown in cart, preview, WhatsApp message and order cards; it resets to عادي after sending. The owner still sends the final price on WhatsApp. Default theme is light (white); dark only when chosen.
- **Design (second redesign, Dec 2026, approved by the owner from screenshots):** the thread is «نقطة»: the dot of the logo's خ = the gold drop = a loyalty point, so the drop shape is reserved for that (headline dot, current page, step 4, tracker's current stage, points, facts bullets, phone order tab). Full-width colour fields: plum `#2B1858`, gold `#F2AC17`, white, lilac mist `#F5F2FB`; no beige, no floating card grids. The gold highlighter marks what matters (hero words, hovered service, selected option). Reem Kufi (kufi of book titles) only for large headings and numbers, never below ~36px because it tangles; Zain for everything else (skill `self-host-arabic-fonts`). No third-party requests. No invented stats, no eyebrow labels, numbers only on the real 4-step sequence; the chat is labelled as an example. Emojis only in WhatsApp and Telegram messages.
- **Home sections:** hero words are buttons (`pick` + `data-service`). Services are a book index with dotted leaders. Prices are `.book`s on a `.shelf`: heights follow `--p` (20/22/26), standing covers from 900px, a stack of spines below; they lean on hover, and on touch the one crossing mid-screen leans (`setupTierLift`), which the owner asked for. `setupCalc()` drives the points calculator from `CONFIG` (10 drops per row = first reward).
- **Headline:** `h1` is SVG outlines plus `.sr-only` text; the drop's position is in percent of the outline (skill `arabic-outline-headline`, has the script). Changing the wording means regenerating it.
- **Motion:** CSS only, once, gated by `hero-anim` from the head script and off under reduced motion (skill `css-load-sequence`): paragraph dims while the highlighter sweeps, headline rises, the drop falls onto the خ, `.done` after 2.7s. On scroll, `setupReveal()` adds `.in`: chat bubbles slide from their side, the steps line draws, books land on the shelf.
- **Phone:** bottom `.tabbar` below 760px (hides while typing; `--tabbar` offsets the cart bar), top bar keeps logo, theme and cart; the drawer opens from «المزيد» (`data-action="menu"`). Inner pages start with a plum `.view-head` band that the first panel overlaps.
- **Logo:** inline SVG `<symbol id="logo-mark">` (purple single-stroke «خ» via `currentColor`, gold drop). Icons in `icons/` are rendered from it (skill `logo-to-svg`). When cached files change, bump `VERSION` in `sw.js`.
- **Preview-safe:** storage falls back to memory, forms work by button click (skill `preview-safe-pages`).

## Testing

Serve locally with `python3 -m http.server 8765 --bind 127.0.0.1` (background) and drive it with Node Playwright (`NODE_PATH="$(npm root -g)"`, Chromium is preinstalled). Contexts that use `page.route` need `serviceWorkers: 'block'`. For the server run `sh tools/build-pages.sh` then `npx --yes wrangler@4 dev --port 8787 --ip 127.0.0.1 --persist-to <tmp> --var TELEGRAM_TOKEN:TEST --var TG_API:http://127.0.0.1:9999 --var SITE_HOST:127.0.0.1:8787` with a small fake Telegram server on :9999 that logs calls; drive `/tg/webhook` with the `x-telegram-bot-api-secret-token` it registered. Before a PR: `update-csp.py --check` passes, no console errors, register → order → WhatsApp opens and the bot gets the order, owner delivers in the bot → points appear, redeem → coupon, login from a second context sees the same account, PWA installable (`Page.getInstallabilityErrors` empty).

## graphify (code knowledge graph)

Project skill in `.claude/skills/graphify/` (from Graphify-Labs/graphify v0.9.127, Apache-2.0). CLI install: `uv tool install graphifyy==0.9.127` (puts `graphify` in `~/.local/bin`).

- Build or refresh the AST graph: `graphify update .` (about 1 s, no LLM). Output goes to `graphify-out/`, which is gitignored; `.graphifyignore` skips `.claude/`, `icons/` and `skills-lock.json`.
- Lookups: `graphify outline FILE`, `graphify def NAME`, `graphify callers NAME`, `graphify query "<question>"`.
- Limit: the AST pass does not parse the inline `<script>` in `index.html`, so for the site JS read the file directly; `worker/index.js` is a plain JS file and is in the graph. A full `/graphify` run (semantic, uses the model) covers both.
- `graphify-out/` must never be committed: Netlify publishes the repo root.

## Status (2026-12-22)

### Live now (all merged to `main`, Cloudflare production build green)

Official site https://zubdat-alafkar.mff593396.workers.dev/ . The owner confirmed everything through PR #12 (site, accounts, bot); PR #14 (new points rule, wipe, customer card, owner-set PIN) is deployed and passed local tests, but the owner has not reported trying it yet.

- **Design:** second redesign (PR #16, merged 2026-12-22), described under Invariants. It replaced the first one (PRs #9, #10).
- **Ordering:** custom orders from 20 SAR with a delivery-speed choice (عادي / مستعجل +10% / ضروري +30%). An order needs an account; it is saved on the server, then WhatsApp opens with the ready message. 15 orders a day for the whole shop.
- **Accounts:** phone + 4-digit PIN, sessions in an HttpOnly cookie, orders and points visible from any device.
- **Points:** quarter point per riyal, whole points only; welcome 5; rewards 10/25/50 points for 2/6/15 SAR. Old points were wiped on 2026-12-06 (coupons kept).
- **Owner bot (Telegram):** linked to the owner's account. New-order messages with status buttons, delivered → paid amount → points, open orders, today summary, customer card (activity, balance, orders, total paid, coupons) with WhatsApp, +/- points, owner-set PIN or customer-picked PIN.
- **Hosting:** Cloudflare Worker + Durable Object (SQLite). Netlify and GitHub Pages only redirect to it.

### History

| PR | Date | What |
|---|---|---|
| #1–#6 | Nov 26–28 | First single-file site, 3D intro, signed points links, Netlify, logo, PWA, project skills |
| #7, #13 | Dec 5 | CLAUDE.md guide and status notes; graphify skill |
| #8 | Dec 5 | Prices from 20 SAR, delivery-speed bar, Cloudflare build files |
| #9, #10 | Dec 5 | Redesign; scroll reveal and tilted price tiers |
| #11 | Dec 5 | Official site moved to the Cloudflare Worker; old links redirect with visitor data |
| #12 | Dec 5 | Server accounts, orders, points, coupons; Telegram owner bot; points tool retired |
| #14 | Dec 6 | Quarter point per riyal, rewards ÷ 10, one-time points wipe, richer customer card, owner-set PIN |
| #15 | Dec 8 | CLAUDE.md status |
| #16 | Dec 22 | Second redesign: the dot as the thread, Reem Kufi and Zain self-hosted, books on a shelf, phone tab bar |

### Owner setup already done

Cloudflare project `zubdat-alafkar` (Workers Builds from `main`, build `sh tools/build-pages.sh`, deploy `npx wrangler deploy`), secret `TELEGRAM_TOKEN`, bot linked by sharing the owner's contact.

### Open items

- No open tasks.
- Cloudflare's branch preview build (`Workers Builds` check on PR commits) has failed on every branch since PR #12, while every production build on `main` succeeded. The cause is in the Cloudflare build log, which this repo cannot see. Judge a deploy by the check on the merge commit, not on the PR.
- Around early January 2027: the Netlify site can be deleted (its redirect is no longer needed by then).
- Ideas mentioned to the owner but not started: a custom domain (would need another origin move, see skill `static-hosting-moves`), reviews/portfolio section, referral rewards, automated tests in CI.
