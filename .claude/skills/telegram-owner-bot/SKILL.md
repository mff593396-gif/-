---
name: telegram-owner-bot
description: A private Telegram bot as the admin panel for a small shop on a Cloudflare Worker - owner verified by their shared contact, button-driven order status and payment entry, webhook secured with a secret token, and a fake Bot API for local tests. Use when an owner wants to manage orders, points or customers without an admin web page, or when adding owner notifications to a Worker.
---

# Telegram bot as the owner's admin panel

Why: a web admin page is one more login to protect; a bot that only answers the owner's verified Telegram account needs no password on the site.

## Owner verification (no setup code, no race)

- Store the shop's phone as a plain var (`OWNER_PHONE`). Unknown users who send `/start` get a reply keyboard button with `request_contact: true`.
- Accept the shared contact only if `contact.user_id === message.from.id` (their own number, which Telegram verified) and the normalised number equals `OWNER_PHONE`, and no owner is linked yet. Save `from.id` as the owner; refuse every other chat and every callback whose `from.id` differs.

## Webhook

- Register lazily: on a normal site request to the official host (`SITE_HOST`, never preview hosts), if the stored hash of the bot token differs, call `setWebhook` with `secret_token` = random value, `allowed_updates: ['message','callback_query']`, `drop_pending_updates: true`. Store the secret and the token hash. Changing the token re-registers by itself.
- Reject updates whose `X-Telegram-Bot-Api-Secret-Token` header differs. Always answer 200 after handling so Telegram does not retry.
- The token is a dashboard Secret (`TELEGRAM_TOKEN`); without it, skip all bot calls and keep the site working.

## Simple for a non-technical owner

- Push, don't ask: every new order arrives as a message with inline buttons for the next statuses and "delivered and paid".
- Payment as buttons: "delivered" edits the same message into amount buttons (the order's start price plus common amounts) with "other amount" (then the next typed number is taken, state kept in a `kv` row) and "back". Accept Arabic-Indic digits.
- A persistent reply keyboard for the few lists: open orders (inline buttons that open each order), customer lookup (balance, +/- points, PIN reset with a confirm step), today's summary. Typing a phone number or order code works without the menu.
- `callback_data` is at most 64 bytes: `act:CODE:arg`.
- Edit messages in place (`editMessageText`) so the chat shows the current state; answer every callback (`answerCallbackQuery`).

## Testing without Telegram

Make the API base a var (`TG_API`). Run a tiny HTTP server that logs each `/bot<token>/<method>` body to a file and answers `{ ok: true, result: … }`, run `wrangler dev --var TG_API:http://127.0.0.1:9999 --var TELEGRAM_TOKEN:TEST --var SITE_HOST:127.0.0.1:8787`, read the registered secret from the logged `setWebhook` call, then POST fake updates (`message` with `contact`, `callback_query` with `data`) to `/tg/webhook` and assert on the logged replies and the API state.
