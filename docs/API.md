# API integration guide

The machine-readable contract is [`/openapi.yaml`](/openapi.yaml). All amounts are integer minor units (₹1 = 100 paise); timestamps accepted by operator publishing are ISO 8601 UTC or Unix seconds. Customer APIs use same-origin requests and an HTTP-only session cookie. Partner and operator APIs are server-to-server bearer requests; never put those keys in browser JavaScript.

## Event publishing

`POST /api/admin/events` requires `Authorization: Bearer $ADMIN_API_KEY` and a unique `Idempotency-Key` header. The body contains:

- organizer ID and name;
- show slug, title, description, city, venue, start/end/door and sales times;
- explicit cancellation/refund text;
- currency, service-fee and tax basis points;
- whether queue admission is enabled and its active-checkout limit;
- `inventory_mode: central` or `allocated`;
- the bookable seats with stable IDs, section, row, number, price, currency, and map coordinates.

`publish: true` requires at least one seat, a future show time, and a cancellation/refund policy. It creates one pool and the seats as one D1 transaction. Retrying the same key and payload returns the original event; reusing the key for a different payload is rejected.

`ends_at` is optional. When supplied, it must be later than `starts_at`; ticket QR codes remain valid through the event end plus 12 hours. Calendar exports omit an end time when the organizer has not provided one rather than inventing a duration.

Seat `x` and `y` coordinates are finite values from -100 to 100 and must be unique within the submitted map. Each seat ID is unique within its event; section, row, and seat number are also unique. The 2D and optional 3D seat views use the same seat IDs and availability; 3D positions are fitted from the venue coordinates. Increment `seat_map_version` in a controlled map-update workflow before introducing a map mutation; stale clients are rejected by the hold endpoint.

## Partner onboarding

1. An operator calls `POST /api/admin/channels` with a unique channel ID, name, and scopes. The response returns a new bearer key once. Keep it in the partner’s server secret store; it cannot be retrieved later.
2. The operator calls `POST /api/admin/channels/{channel_id}/listings` for each event the channel may sell. The listing points to the event’s same inventory pool; it does not allocate a copy.
3. The partner calls `GET /api/v1/events` and `GET /api/v1/events/{event_id}/seats` with its bearer key.
4. If the event is queued, call `POST /api/v1/events/{slug}/queue` with a stable, channel-specific `customer_ref`. Poll the same route no more than once per five seconds. Keep the admission token for the hold request.
5. `POST /api/v1/holds` requires an `Idempotency-Key` header and body fields `event_id`, `seat_map_version`, `seat_ids`, `customer_ref`, and, when queued, `admission_token`. The partner owns its payment checkout. Customer web checkout sends the same idempotency key in the header.
6. After the partner’s payment provider confirms capture, call `POST /api/v1/holds/{hold_id}/confirm` with `status: captured`, `payment_reference`, `amount_minor`, and `currency`. The amount and currency must exactly match the hold. The response contains one QR token per seat.
7. If the buyer abandons checkout, call `DELETE /api/v1/holds/{hold_id}`. If payment is captured only after the hold expires, the API returns `410 hold_expired_refund_required`; refund the payment through the partner’s payment provider.

Partner `customer_ref` values are hashed with the channel namespace. They must be stable for retries and must not contain raw email or phone unless the partner chooses to expose them in its own API request. This gives a per-channel account limit. To enforce one account across different companies, integrate a shared, consented identity provider; do not assume email hashes from unrelated systems are equivalent identities.

## Error and retry rules

| Status | Meaning | Client action |
| --- | --- | --- |
| `401` | Customer session or API key is missing/invalid | Authenticate; never retry an unauthorized write blindly. |
| `403` | API key lacks the required scope or request origin failed | Correct key scope or use same-origin/server-to-server request. |
| `404` | Show, listing, hold, or ticket is not visible to this identity | Do not reveal another channel’s hold or private event. |
| `409 seats_unavailable` | At least one seat was claimed before this request committed | Refresh all seats and ask the buyer to choose again. |
| `409 seat_limit_reached` | Account would exceed 10 confirmed + held seats for the event | Keep the existing seats; do not split into another hold. |
| `409 idempotency_conflict` | Same key was sent with a different request | Generate a new key only for a genuinely new request. |
| `410` | Hold/admission expired | Release the old selection; if payment was captured, refund it. |
| `429` | Queue poll/rate limit | Respect `poll_after_seconds`; do not hammer retries. |
| `202` | Gateway confirms receipt but booking/refund reconciliation is pending | Show “confirming,” poll the authenticated hold/ticket status, and do not charge again. |
| `503` | Database or required secret is unavailable | Fail closed. Preserve the current state and retry with the same key after backoff. |

The public customer booking path uses Razorpay. It does not accept a front-end-supplied amount, payment status, or ticket confirmation. The partner confirm API is a trusted server-to-server contract: the partner must only call it after its provider reports a captured payment.

Razorpay captures are verified through the server API or signed webhook. If a late capture no longer has seats, the system records a refund job and submits a full refund with a stable Razorpay idempotency key. The operator can retry a pending refund with `POST /api/admin/refunds/{payment_id}/retry`; terminal or mismatched cases require review. Booking confirmation emails use Resend with a stable idempotency key and link to `/tickets`. The QR itself stays in the signed-in ticket view.

## Current integration boundary

This API is the BookMySeat catalog and inventory authority. It is not a scraper and is not a proxy for BookMyShow, District, Paytm, or any theatre POS. A provider or venue must authorize an integration and declare which inventory source is authoritative before the same physical seats can be sold on multiple marketplaces.
