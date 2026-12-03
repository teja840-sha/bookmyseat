# BookMySeat architecture

## Product boundary

BookMySeat sells only inventory that its operator is authorized to control. The product may connect multiple authorized channels to one BookMySeat inventory pool. It does not have a public transactional integration with BookMyShow, District, Paytm, a theatre POS, or another marketplace in this build. A listing on one of those services does not magically share its seats with this database.

For a venue that already sells through other marketplaces, choose one of these real operating models:

1. **Venue source integration:** use the venue’s official inventory API/webhook as the authority; apply holds and sales through its supported contract.
2. **Exclusive allocation:** the organizer assigns an exact seat block to BookMySeat and its approved channels. The venue reconciles all other channels outside that block.
3. **Listing only:** show event information but do not offer seats or collect money until the venue source integration or allocation exists.

The current implementation supports BookMySeat central inventory and explicitly allocated inventory. It does not yet implement an external venue adapter or listing-only checkout. An operator must not publish seats that another system can sell independently.

## System shape

```mermaid
flowchart LR
  U[Customer browser] -->|Google OAuth, catalog, seat map| W[Cloudflare Worker]
  P[Authorized ticketing partner] -->|Bearer API key, idempotency key| W
  V[Venue scanner] -->|Venue device key, signed QR| W
  O[Operator] -->|Admin API key, real event data| W
  W --> D[(D1 inventory ledger)]
  W --> R[Razorpay Orders and Payments]
  R -->|Raw-body signed webhook| W
  W --> E[Resend email]
  W --> X[Transactional outbox]
  X --> D
```

The Worker is the only write gateway. Site authentication and payment secrets stay server-side. HAProxy is not part of this edge-hosted product; a proxy does not solve shared-seat ownership or payment reconciliation.

Google sign-in uses authorization code flow with PKCE, a per-tab state cookie, and verified email. The Google subject is linked to the existing customer ID, so a later Google email change does not split ticket history. A conflicting email already owned by another customer is not silently merged. OAuth tokens are used for the callback and are not persisted; the Site keeps only the provider subject and normalized email identity key needed to recover the account.

## Inventory model

`events` identify a show and version its seat map. `inventory_pools` identify the authority that owns that event’s bookable seats. `channel_listings` grants an authorized channel access to the same pool; it does not copy seats into channel-specific stock. A seat has one stable `seats.id` inside the pool.

The source of availability is `seat_claims`, not a browser cache and not a channel’s local counter:

- A primary key on `seat_claims.seat_id` allows only one active claim for a seat across every channel in the pool.
- A database trigger checks that the seat belongs to the event, the hold is active, the admission pass is still valid when a queue is enabled, and the account is below the event’s 10-seat cap.
- Claims from expired holds are made reusable inside the same D1 batch as the next reservation. The database timestamp is authoritative.
- A hold insert plus every requested seat claim plus the outbox record runs in one D1 `batch`. A uniqueness or trigger error rolls back the whole batch, so a group of seats is all held or none are.
- Prices are read from the ledger at hold time and copied to the hold/booking. A stale browser price cannot change the amount charged.

The per-account limit counts all confirmed seats and active holds. BookMySeat customer sessions use one stable account ID, so two tabs cannot reserve separate groups under the same account. Partner buyer references are pseudonymized with a channel-specific namespace. This enforces the limit for that partner account. It cannot prove that two unrelated accounts at different companies belong to one human; cross-company person-level limits require a shared, consented identity service. The system does prevent those accounts from holding the same seat.

## State changes

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> OnSale: organizer publishes valid policy and seats
  OnSale --> SoldOut: no available or held seats remain
  OnSale --> Cancelled: operator closes event
  OnSale --> Hold: atomic seat claim
  Hold --> Released: buyer or partner releases
  Hold --> Expired: database time reaches expires_at
  Hold --> Payment: Razorpay order created
  Payment --> Confirmed: captured, matching amount, active hold
  Payment --> RefundReview: captured after hold expired or inventory no longer valid
  Hold --> [*]
  Released --> [*]
  Expired --> [*]
```

`payment.captured` is the only event that confirms a Razorpay booking. The browser callback is verified with the server-created order ID, HMAC signature, and a server-side payment lookup. A signed webhook is also verified against the raw bytes and deduplicated by Razorpay event ID. These two paths converge on the same idempotent booking transition.

If payment is captured after the seat hold has expired, BookMySeat does not sell that seat twice. It records a refund job, moves the hold to `payment_review`, and submits a full Razorpay refund using the provider's refund idempotency key. Transient requests remain retryable through the operator refund endpoint; terminal gateway errors need manual review. If a partner payment is captured after its hold expired, the confirm API returns `410` with `refund_required`; the partner must refund through its own provider and record the outcome.

## Waiting room and admission

Queue-enabled events use durable `queue_entries`, not an in-memory array. Each event has a bounded concurrent-checkout count. Waiting entries are FIFO within each channel and admitted in round-robin order across channels. Each admission is a short-lived HMAC token bound to event, account, queue entry, and expiry. The seat-claim trigger validates that token’s admission is still live when the hold commits. A held order occupies a checkout slot until release, payment, or expiry.

The client waits in the queue before loading a live seat-selection view. It checks every five seconds, reports the number of earlier waiting entries, and can recover its queue position after a reload. A customer must sign in before joining so multiple tabs share a queue identity. The operator sets `concurrent_checkout_limit` based on the measured write budget; the default is 500 and is a configuration value, not a throughput guarantee.

This first admission ledger is D1-backed. It is a real persistent queue with atomic admission, but it is not an unbounded internet-scale waiting room. Polls and queue position reads still consume D1 capacity; tune poll intervals, event limits, and Cloudflare D1 quotas using load measurements before a high-demand on-sale. For very large on-sales, move ingress admission to a dedicated globally distributed waiting-room/ Durable Object layer, keep D1 as the inventory authority, and preserve the same signed admission-token contract. Do not put a large in-memory or per-seat write queue in front of D1: that would lose state on restart, increase latency, and create a second place that can disagree with inventory.

## Payments and tickets

1. The customer selects up to 10 available seats. If the verified total is zero, the hold, booking, seats, tickets and outbox record commit without contacting a payment gateway.
2. `POST /api/holds` validates account, event, seat-map version, and queue token. The atomic write reserves every seat for five minutes (event-configurable within one to fifteen minutes).
3. The server creates one Razorpay Order with a stable unique receipt derived from the hold. An uncertain network result is marked `unknown`; the app does not create a second order or claim payment success.
4. Razorpay Checkout returns a payment reference. The server validates the checkout signature and fetches the payment; confirmation requires `status=captured`, exact order ID, amount, and currency.
5. The webhook receiver verifies `X-Razorpay-Signature` on raw request bytes before parsing, stores only a minimized durable payment payload, deduplicates event IDs, and retries captured events safely.
6. Booking, seat claim conversion, one ticket per seat, and outbox records commit together. Each QR token is a signed ticket ID with an expiry; venue-device credentials restrict scanning to the organizer/event, and a conditional update makes the first scan win.

Customer booking email is dispatched from the booking outbox using a stable Resend idempotency key. A failed send never reverses a paid booking; signed tickets stay in `/tickets`, and a later webhook retry can deliver the email.

Cards and UPI instrument data stay with Razorpay. BookMySeat stores order/payment identifiers and amounts, not card details. Price components are explicit in the checkout: ticket subtotal, service fee, tax on fee, and total. `service_fee_bps` and `gst_bps` default to zero until the operator configures a compliant fee schedule.

## Multi-channel partner contract

An operator provisions a channel key, assigns event listings to its inventory pool, and gives the partner only the scopes it needs. Read APIs return the same seat IDs and availability. Partner hold requests include `Idempotency-Key`, event ID, seat-map version, stable customer reference, selected seat IDs, and (for queued events) admission token. A partner’s payment page remains its responsibility. After its provider reports a captured payment, it calls `POST /api/v1/holds/{id}/confirm` with the exact amount, currency, and provider reference. Only that hold’s owning channel can confirm or release it.

No external channel is assumed to have integrated until it has credentials, a signed agreement, its own reconciliation process, and a verified test against the same venue inventory authority. BookMySeat API credentials alone do not establish that BookMyShow, District, or Paytm use this ledger.

## Retry and failure behavior

| Failure | Result |
| --- | --- |
| Two buyers claim the same seat | One D1 transaction commits; the other receives `409 seats_unavailable`. |
| Same account submits different seats in two tabs | One active hold per account/event wins; the other tab receives an active-hold conflict and can resume the existing hold. |
| API request retries | Channel-scoped idempotency key returns its previous hold; changed request with the same key is rejected. |
| Browser refreshes during queue or hold | Queue identity is stable; an authenticated customer can recover their active hold and seats. |
| Worker crashes after Razorpay accepted order | Stable receipt prevents the app from creating another order. An uncertain attempt fails closed and needs operator reconciliation; the product does not guess. |
| Payment arrives after hold expiry | Do not confirm the seat. Submit an idempotent full Razorpay refund; retain the obligation for retry or manual review. |
| Duplicate or out-of-order webhook | Durable event ID dedupe and state-aware transitions prevent a second ticket. Only captured state confirms. |
| Email delivery fails | The booking and QR stay in the ticket history. The outbox remains pending and the verified webhook can retry the idempotent email send. |
| Queue admission expires before claim | Database trigger rejects the hold; customer returns to the queue. |
| Seat map version changes | A stale version is rejected; refresh and select again. |
| Event cancellation | The published policy governs the organizer’s action. A complete cancellation UI and bulk refund workflow still need to be built before self-service event cancellation. |

## Scale and next infrastructure boundary

D1 gives this product one transactional inventory authority and simple, strong seat uniqueness. It is the right first production ledger for a controlled venue footprint, not a claim of unbounded scale. Measure write contention, queue polling, webhook delay, database error rate, p95 hold latency, and late-capture/refund incidence on realistic workloads.

At higher load, keep the external contract and correctness rules stable while replacing the limiting infrastructure:

- Edge waiting room / Durable Object admission per event, with per-channel fair pacing.
- Sharded PostgreSQL by venue or event with serializable/conditional seat claims and an outbox in the same transaction.
- Change-data-capture or transactional outbox relay for partner seat deltas; clients reconcile against the ledger after disconnects.
- Durable delayed-job scheduler for hold cleanup, payment reconciliation, refunds, email, and ticket delivery. Expiry still checks database time inline so scheduler lag cannot extend a hold.
- Per-channel quotas and circuit breakers, central payment/webhook dashboards, alerting, and reconciliation reports.

Do not split seat authority into Kafka/Redis plus a separate SQL reservation database without a documented consistency protocol. A queue can pace writes; the inventory transaction remains the final arbiter.
