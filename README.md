# BookMySeat

A ticketing product for real events: discover a show, choose seats from its published map, reserve the complete selection, pay through Razorpay, and receive one-use tickets. Organizers and authorized channel partners publish and read the same BookMySeat inventory pool through the API.

Production contains no real inventory. A 30-show fictional review catalogue is available in `drizzle/fixtures/review_city_catalog.sql`; its events are marked preview-only, visibly labeled, and rejected by the hold API. These listings and seat maps are for browsing only, never venue-authorized tickets. Razorpay and customer sign-in remain fail-closed until production credentials are configured.

## Booking journey

The take-home event opens on its scheduled sale time, allows one seat per buyer, and holds the seat for five minutes. A booking becomes confirmed only after payment is captured.

```mermaid
flowchart TD
  discover["Find a show"] --> open["Sale opens<br/>at the scheduled time"]
  open --> queue{"Is a queue active for this show?"}
  queue -- "Yes" --> wait["Join the queue<br/>continue when admitted"]
  queue -- "No" --> choose["Choose a seat"]
  wait --> choose
  choose --> hold["Hold the seat<br/>for five minutes"]
  hold --> available{"Was it still available?"}
  available -- "No" --> refresh["Refresh the map<br/>and choose again"]
  refresh --> choose
  available -- "Yes" --> review["Review the order"]
  review --> checkout["Pay through Razorpay"]
  checkout --> captured{"Payment captured<br/>before the hold expires?"}
  captured -- "No" --> released["Hold expires<br/>seat returns to sale"]
  captured -- "Yes" --> ticket["Booking confirmed<br/>ticket appears in My tickets"]

  classDef action fill:#e8f5f2,stroke:#267a69,color:#12352f
  classDef decision fill:#fff3d6,stroke:#b88731,color:#3b2c10
  classDef recovery fill:#f5f1e8,stroke:#a1844f,color:#3b3020
  class discover,open,wait,choose,hold,review,checkout,ticket action
  class queue,available,captured decision
  class refresh,released recovery
```

On a test-only show, checkout uses test payment credentials and tickets are void; they are not valid for venue entry.

## Product surfaces

- `/` — city selection, search, date filtering, and published events.
- `/shows/{slug}` — show details, a section-and-row seat map with an optional interactive 3D view, live availability refresh, admission line when enabled, sign-in, seat hold, and checkout.
- `/account` — Google sign-in, account profile, and ticket history.
- `/tickets` — upcoming and past bookings, one QR per seat, print, and calendar export.
- `GET /api/events`, `GET /api/events/{slug}/seats` — public catalog and availability.
- `/api/v1/*` — authenticated partner catalog, seat maps, admission, holds, paid confirmation, release, and check-in.
- `/api/admin/*` — operator-only event, partner, listing, and venue-device provisioning.

## Local setup

Requirements: Node.js `>=22.13.0`.

```sh
npm ci
npm run build
```

For local development, run `npm run build` once to create `dist/server/wrangler.json`, then apply each migration in order to the local preview database:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_bitter_zzzax.sql
```

Apply the numbered production migrations in `drizzle/`, in order. For local UI review, apply `drizzle/fixtures/review_city_catalog.sql` to the local database after the schema migrations. A deployment may also load the fixture for a visibly labeled preview catalogue; the `preview_only` flag and server guard reject holds and ticket sales. Do not convert preview records into real listings; publish authorized inventory through `/api/admin/events` instead. Then start the app with `npm run dev`.

## Run the tests from a fresh clone

With Node.js `>=22.13.0` installed, the complete test setup is:

```sh
git clone https://github.com/teja840-sha/bookmyseat.git
cd bookmyseat
npm ci
npm test
```

No Cloudflare account, `.dev.vars`, Razorpay credentials, or external service is needed. The tests apply the numbered schema migrations to a temporary in-memory SQLite database and generate their own event, seats, buyer sessions, and payment records. The take-home event fixture enforces one seat per buyer. The payment test stubs the Razorpay order response and sends a locally signed dummy `payment.captured` webhook; it checks idempotent confirmation and a void test ticket without contacting Razorpay or charging anyone. All fixture data disappears when the test process exits. This verifies the application's payment handling, not Razorpay's live gateway integration.

## Runtime configuration

Keep values in the hosting provider’s secret store. Do not commit `.dev.vars`, `.env`, API keys, or event buyer data.

Required for a sellable customer flow:

- `SESSION_SECRET` — at least 32 random bytes; signs secure, HTTP-only customer sessions.
- `OTP_PEPPER` — at least 32 random bytes; preserves stable customer identity keys for existing accounts.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — Google OAuth web client credentials. Register `PUBLIC_SITE_URL/api/auth/google/callback` as an authorized redirect URI.
- `PUBLIC_SITE_URL` — canonical HTTPS origin used for the OAuth callback and safe return paths.
- `TICKET_SIGNING_SECRET` — at least 32 random bytes; signs ticket QR payloads.
- `RESEND_API_KEY`, `RESEND_FROM` — deliver idempotent booking confirmation emails.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` — create and verify Razorpay orders/payments.
- `RAZORPAY_WEBHOOK_SECRET` — verify the raw Razorpay webhook body. Configure the Razorpay endpoint as `/api/webhooks/razorpay` and subscribe to `payment.captured`.

Required for operator and partner workflows:

- `ADMIN_API_KEY` — operator event/channel/device provisioning key.
- `PARTNER_KEY_PEPPER` — signs partner API key digests and pseudonymous partner account IDs.

Google, Razorpay, and Resend credentials are not configured in this checkout. Until they are added to the Site secret store, customer sign-in and paid checkout return a clear unavailable state; no payment or ticket success is fabricated. Customer access uses Google OAuth with state and PKCE, accepts only verified Google email addresses, links to an existing account by its normalized email key, and keeps the Google subject so a later email change does not split booking history. The legacy email-code endpoints are no longer exposed.

Missing credentials never turn checkout into a fake success. `/api/health` reports configured capabilities without exposing values.

## Publish a real show

The operator API accepts an actual event, cancellation policy, price schedule, and seat map. Send a unique `Idempotency-Key` with `POST /api/admin/events`; see the full payload and seat coordinate rules in [API.md](docs/API.md). A published event must include bookable inventory and an organizer’s cancellation/refund policy.

The operator must control the listed inventory. `central` inventory means BookMySeat is the venue’s active source of truth. `allocated` means the organizer has set aside that exact block for BookMySeat and its connected channels. The current app does not connect to BookMyShow, District, Paytm, venue POS, or any other marketplace; do not publish those same seats here unless the venue has given BookMySeat control or a verified exclusive allocation.

## Architecture and launch readiness

- [DESIGN.md](DESIGN.md) explains the inventory model, state transitions, queue, payment saga, channel boundary, failure cases, and scale limits.
- [API.md](docs/API.md) is the operator and partner API guide.
- [GO_LIVE.md](docs/GO_LIVE.md) records the operator, payment, inventory, policy and rollout requirements.
- [OpenAPI 3.1](public/openapi.yaml) is the machine-readable API contract.

## Quality commands

- `npm test` — run hold, scheduled-sale, one-seat-per-buyer, expiry, duplicate-tab, dummy-payment, same-seat contention, and 1,000-buyer/500-seat stress tests against the real API handler and migrated SQLite schema.
- `npm run build` — deployable Worker and app build.
- `npx tsc --noEmit` — TypeScript check.
- `npm run db:generate` — regenerate schema migration from `db/schema.ts`; review generated SQL before applying it.
