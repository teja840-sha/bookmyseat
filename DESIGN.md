# Seat holds for a 500-seat on-sale

## System shape and authority

![System architecture](docs/diagrams/system-architecture.svg)

[Open the editable draw.io system-architecture diagram](docs/diagrams/system-architecture.drawio).

One Cloudflare Worker serves customer, organizer, and authorized partner APIs. D1 is the canonical event and seat ledger. Channels use venue-approved stable seat IDs. An optional waiting room meters 10:00 arrivals; an atomic D1 claim decides ownership. Razorpay capture evidence and partner confirmation settle bookings.

## Data and hold lifecycle

Events store sale windows, inventory authority, map version, and buyer cap. Seats store stable IDs, section/row/number, price, and coordinates. Holds record buyer/channel, request digest, frozen quote, status, and expiry. Seat claims are unique; each buyer may have one active hold per event. Bookings reference payments, tickets, webhook inbox, and outbox.

1. Validate credentials, sale time, admission, cap, map version, price, and idempotency. The same key and payload return the hold; changed seats conflict.
2. One D1 batch expires old claims and creates the hold, all seat claims, and an outbox event. Unique seat IDs and atomicity settle races; database time enables reclaim after delayed cleanup.
3. Create payment from the frozen quote. Signed customer capture or authorized partner proof confirms only while claims remain valid. Commit booking, seats, tickets, and outbox together; late capture creates a refund obligation.

## Important technical decisions

### Decision 1: Share inventory across channels

**Problem.** Channel copies can double-sell a seat.

**Alternatives.** Separate allotments or shared inventory.

**Decision.** Use one venue-approved pool of stable seat IDs.

**Rationale.** Every channel competes for the same claim.

**Trade-off accepted.** The venue must authorize and reconcile the inventory feed.

### Decision 2: Let the database arbitrate claims

**Problem.** Buyers, retries, and tabs can claim the same seat concurrently.

**Alternatives.** Read-then-write checks or a separate lock service.

**Decision.** Claim the selection in one batch; use unique `seat_id`, request-digest idempotency, and one active hold per buyer/event.

**Rationale.** The database constraint is the final arbiter.

**Trade-off accepted.** Losing requests refresh availability; a buyer keeps one active group per event.

### Decision 3: Meter the 10:00 burst

**Problem.** Unpaced arrivals can overload writes and reward rapid retries.

**Alternatives.** Admit everyone or meter arrivals per event.

**Decision.** Enable a waiting room when needed and cap concurrent checkout to measured capacity.

**Rationale.** The queue improves fairness and paces writes; seat claims still provide correctness.

**Trade-off accepted.** Queue state and expiring admissions add wait and recovery paths.

### Decision 4: Confirm from captured-payment evidence

**Problem.** Redirects can be forged, duplicated, or arrive after expiry.

**Alternatives.** Trust the redirect or verify provider evidence server-side.

**Decision.** Create Razorpay orders from the stored quote; verify and deduplicate captures. Partner proof must match reference, amount, and currency.

**Rationale.** Booking follows payment evidence, not browser behavior.

**Trade-off accepted.** A late capture creates a refund obligation, not a ticket.

### Decision 5: Start with D1 and measure its hot-event limit (least sure)

**Problem.** D1's 10× hot-event write envelope is unmeasured.

**Alternatives.** Use PostgreSQL from day one or cap D1 traffic.

**Decision.** Start with D1; benchmark a 10× burst before a real sale.

**Rationale.** One transactional authority suits 500 seats; admission can pace writes.

**Trade-off accepted.** If latency or errors miss targets, move claims to PostgreSQL without changing seat IDs or idempotency.
