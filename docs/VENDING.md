# Vending machine module

The vending module is a Cloudflare Workers/D1 port of the feature-rich Discord
vending implementation supplied for this project.

## Implemented features

- Multiple vending machines per Discord server/owner
- PayPay / Kyash prices per product
- Finite stock
  - one line = one stock item
  - paste stock from the dashboard
  - import TXT from iPhone/Files
  - large imports are chunked
  - inspect current stock
  - withdraw stock
- Infinite stock with reusable delivery content
- Stock reservation before payment
  - finite stock is reserved for 10 minutes
  - expired unpaid orders return stock automatically
  - conditional D1 updates prevent two buyers from receiving the same item
- Sales counters
- Fixed-yen coupons
- Custom product emoji
- Custom vending panel title / description / image URL
- Install a vending panel into a Discord channel
- Update an existing panel from its Discord message URL
- Public purchase log
- Per-server purchase log
- Private purchase log with delivered stock attached as TXT
- Optional role grant after purchase
- Stock-add notifications with role mention
- PayPay login + OTP
- Kyash login + OTP
- Used payment-link protection
- Payment amount verification before delivery
- PayPay pending-state recheck from Cloudflare Cron
- Retryable delivery when buyer DMs are closed
- Encrypted payment credentials in D1
- Web management UI

## Purchase flow

```text
Vending panel
  -> choose PayPay / Kyash
  -> choose product
  -> quantity + optional coupon
  -> reserve finite stock
  -> show final price
  -> buyer submits payment link
  -> verify link + amount
  -> receive/confirm payment
  -> claim delivery exactly once
  -> DM product / grant role / write logs
  -> mark stock sold + increment sales
```

A reused payment link is rejected. A finite-stock order that is not paid before
the reservation expires is released back into inventory.

## Storage changes from the supplied implementation

The original implementation stores configuration in JSON and finite inventory
in local TXT files. That model is not suitable for Cloudflare Workers, so the
port stores data in D1:

- `vending_machines`
- `vending_products`
- `vending_stock`
- `vending_coupons`
- `vending_stock_notifications`
- `vending_orders`
- `vending_payment_accounts`
- `vending_payment_login_challenges`
- `vending_used_payment_links`

This also lets the implementation use conditional stock reservations rather
than editing one shared local file.

## Payment-account security

Payment credentials are never placed in the dashboard bundle or committed to the
repository. The dashboard sends them over HTTPS to the Worker and D1 stores
sensitive values encrypted with AES-GCM using the Worker secret
`SESSION_ENCRYPTION_KEY`. It may be any unique, hard-to-guess string of at least 32 characters; the Worker derives the AES-256 key with SHA-256.

Do not expose that Worker secret in client-side code.

## Source of truth

`apps/worker/src/vending-payments.ts` is the **canonical** PayPay/Kyash
implementation. It is what runs in production. The bot runs on Cloudflare
Workers (JS/WASM only — the Discord Gateway Durable Object and the React
dashboard cannot run as Python there), so the whole project is TypeScript and
stays TypeScript; there is no second runtime implementation to keep in sync.

The separate `Paypay-WebAPI` Python repository (`paypayu.py` /
`paypaython_web_mobile.py`) is a **reference only**. It documents the
owner-observed PayPay Web behavior and is not a runtime dependency of this bot.
When PayPay changes and the reference is updated, port the change here and pin
it with a test (see "Reference conformance" below) — do not let the two drift.

## PayPay compatibility note

The implementation uses PayPay application/private endpoints for login and P2P
link handling, not the PayPay Open Payment API. These endpoints are not a
stable public contract and may change. The payment logic is isolated in
`apps/worker/src/vending-payments.ts` so it can be updated without rewriting the
stock/order system.

The supplied implementation also has an optional arbitrary HTTP proxy setting.
Cloudflare Workers does not expose the same `aiohttp proxy=` behavior, so
that one feature is intentionally not faked in the Worker port.

## Kyash compatibility note

The supplied bot references the external Kyasher implementation. The Worker
port reproduces the relevant login/OTP/link-check/link-receive HTTP flow in an
adapter rather than bundling that Python package.

## Reference conformance (2026-12)

These are the current-PayPay behaviors the adapter must keep. Each is pinned by
`apps/worker/test/money-integrity.test.mjs`; changing one without updating that
test fails CI. If PayPay changes again, update both the adapter and this list.

- Login and hourly refresh send `language: "ja-JP"` (not `"ja"`).
- A wrong password is recognized from the Japanese message **or**
  `result_info.result_code_id === "01102004"`, not only the English
  `"Bad credentials"` string.
- Hold codes (`42007013`–`42007016`) are read from `backendResultCode` and from
  `error.displayErrorResponse`, in addition to the older code fields.
- An accept is confirmed on HTTP 200 + `header.resultCode === "S0000"` + no
  `error`. `payload.orderStatus` is **not** checked — the link side reports
  `SUCCESS`/`COMPLETED` inconsistently, so requiring `COMPLETED` dropped real
  receipts and left paid buyers undelivered.
- The accept POST `requestAt` is `pendingP2PInfo.createdAt`, not
  `message.data.transactionAt`.
- The accept POST sends the link's own `iosMinimumVersion` /
  `androidMinimumVersion` (fallback `3.45.0`).
- Payments use only the saved session and never log in, so a purchase can never
  trigger an SMS OTP; the saved `client_uuid` is reused per phone number.

The drift guard: `npm test` in `apps/worker` builds the Worker and runs the
money-integrity suite, which exercises the full link-lookup → validate → accept
path against a fake PayPay server. `AUDIT_BASELINE=1` runs the same suite
against the committed `HEAD` sources, so a money-path regression is visible as a
behavior change, not just a line diff.

## Main files

- `apps/worker/src/vending-db.ts` — D1 model, stock reservation, coupons, orders
- `apps/worker/src/vending-payments.ts` — PayPay/Kyash adapters
- `apps/worker/src/vending.ts` — Web API + Discord interaction purchase flow
- `apps/web/src/VendingManager.tsx` — Web dashboard
