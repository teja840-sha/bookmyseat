# Go live

BookMySeat has a D1 inventory ledger, Google OAuth customer flow, Razorpay order and capture verification, signed tickets, venue scan API, partner API and operator publishing API. Production contains 30 visibly labeled fictional preview listings for browsing the catalogue and seat maps. They carry `preview_only=1`, and the API refuses all holds for them. They are not venue-authorized commercial inventory. This checkout does not contain live OAuth/payment credentials; paid checkout and sign-in fail closed until those credentials are configured.

## 1. Connect payment and email

Add these values in the Site's production secret store. Never commit them or paste them into source files.

| Secret | Purpose |
| --- | --- |
| `SESSION_SECRET` | Sign customer sessions. Generate at least 32 random bytes. |
| `OTP_PEPPER` | Derive stable customer email identity keys so Google sign-in can find existing bookings. |
| `TICKET_SIGNING_SECRET` | Sign ticket QR payloads. |
| `GOOGLE_CLIENT_ID` | Google OAuth Web application client ID. |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Web application client secret. |
| `PUBLIC_SITE_URL` | Canonical HTTPS site origin. Add `${PUBLIC_SITE_URL}/api/auth/google/callback` to the Google OAuth client's authorized redirect URIs. |
| `RESEND_API_KEY` | Deliver booking confirmation email. |
| `RESEND_FROM` | Verified sender address in Resend. |
| `RAZORPAY_KEY_ID` | Public checkout key ID for the chosen Razorpay account and mode. |
| `RAZORPAY_KEY_SECRET` | Create orders and verify payment status. |
| `RAZORPAY_WEBHOOK_SECRET` | Validate Razorpay webhook signatures. |
| `ADMIN_API_KEY` | Provision organizers, events, channels, devices and refund retries. |
| `PARTNER_KEY_PEPPER` | Hash partner credentials and channel-specific buyer references. |

The application rejects customer sign-in when the Google OAuth client or stable email identity pepper is missing and rejects paid checkout when the Razorpay keys are missing. Google sign-in uses a per-tab state cookie and PKCE, verifies the email through Google's userinfo endpoint, and stores the Google subject against the existing customer ID. A verified email change updates that same customer when the new email is unclaimed; conflicting accounts are never merged automatically. OAuth tokens are not persisted. Do not switch to live Razorpay keys until the account is enabled for the payment methods being sold, including UPI and cards. Test Mode is useful for validating the provider callback and webhook contract; it is not a production sale and must never be presented as one.

Register `https://bookmyseat.sivateja.dev/api/webhooks/razorpay` in Razorpay and subscribe to `payment.captured`. Copy that webhook's signing secret into `RAZORPAY_WEBHOOK_SECRET`. Check an actual captured payment and a replayed webhook in the Razorpay dashboard before opening a real sale.

Verify the sender domain in Resend. Booking confirmation email is sent with an idempotency key; each QR remains available in the signed-in ticket history even if email delivery is delayed.

## 2. Load inventory the venue controls

Use `POST /api/admin/events` with `Authorization: Bearer $ADMIN_API_KEY` and a fresh `Idempotency-Key`. Provide the actual event, venue, time zone converted to UTC, optional end time, cancellation/refund policy, currency, fee schedule and seat map. Only set `publish: true` after the map and policy are verified.

The operator must be the source of truth for the listed physical seats. Choose one of these models before taking payment:

- BookMySeat controls the venue inventory and every authorized sales channel uses this same ledger.
- The venue assigns an exact seat block to BookMySeat; other channels cannot sell that block.
- A listing appears without bookable inventory until an official venue inventory adapter exists.

This build supports the first two. It does not have a production connector to BookMyShow, District, Paytm, a theatre POS, or another marketplace. Do not list the same unsynchronized seats in two systems.

## 3. Apply and verify storage

Apply the numbered production D1 migrations in order before publishing the Worker. Review every SQL file and Drizzle snapshot in `drizzle/`; the review fixture under `drizzle/fixtures/` is not a migration. It contains clearly labeled preview-only events; production APIs reject holds for those records. Local preview migrations use `.wrangler/state` and are separate from hosted D1.

After deployment, call `GET /api/health`. It must report the database, Google sign-in, booking email and payment capabilities as configured before opening paid sales. Publish one organizer-approved event, inspect its public catalog and seat map, then create and release one hold using that production inventory. Never convert preview records or copy live seats into a test event.

## 4. Confirm operations and customer policy

Before advertising tickets, provide and verify:

- the final cancellation, refund, rescheduling and event-postponement terms shown before checkout;
- support ownership and a monitored support address for booking, payment and refund problems;
- organizer settlement, service-fee and tax handling with the venue and payment provider;
- privacy notice, terms of sale, data retention/deletion policy and jurisdiction-specific compliance review;
- a process to reconcile Razorpay captured payments against bookings and to review `payment_review` and `refund_jobs`;
- a restricted `ADMIN_API_KEY` owner, key rotation procedure and an escalation contact for manual review;
- venue device assignment, revoked-device handling, offline scan behavior and entry staff instructions.

For a refund stuck in `pending` or `processing`, an operator can retry the same provider request safely with `POST /api/admin/refunds/{payment_id}/retry`. Refund jobs in `manual_review` must be checked in Razorpay before any human action. Partner-channel refunds remain the partner's responsibility because that payment never passed through BookMySeat's Razorpay account.

## 5. Set an on-sale limit from measurements

Queue admission is durable and fair across configured channels, but its position and poll reads still use D1. `concurrent_checkout_limit` is a pacing setting, not a capacity promise. Measure D1 write latency, queue polling, hold conflicts, webhook delay, refund retries and checkout conversion under expected traffic before announcing a high-demand on-sale. Use a managed, globally distributed waiting room or per-event Durable Object before pushing beyond the measured D1 budget; keep seat ownership in one transactional ledger. HAProxy is not the inventory authority and is not part of this edge deployment.

## Current launch blockers

- Production secrets are not present in this checkout.
- A Google OAuth web client has not been provisioned or authorized for the production callback.
- A real organizer, event, inventory map and venue authorization have not been supplied.
- Official external marketplace or venue POS integrations are not connected.
- Final legal text, support details, settlement terms and production-scale load limits must be supplied and reviewed by the operator.
