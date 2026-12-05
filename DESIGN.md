# BookMySeat: a 500-seat on-sale

## Summary

At 10:00, a crowd races for 500 seats. An atomic database claim gives each seat one owner; holds expire after five minutes. Queue admission and payment are separate from seat correctness.

## Important facts

1. The event opens at 10:00 and has 500 seats.
2. The brief and product both allow one seat per person per event.
3. A hold expires after five minutes unless confirmed.
4. SQLite or an in-memory store is allowed. Expiry, concurrency, and ten-times-crowd work are optional stretches.

## Assumptions

The brief supplies no venue feed or partner contract. Cross-channel use assumes venue-authorized shared inventory or exact allocations; it does not assume BMS, District, or Paytm share a database with BookMySeat.

D1 is a deployment choice, not a brief requirement. Tests use in-memory SQLite and dummy payments; they do not prove D1 capacity or live gateway behavior.

## Important technical decisions

### Decision 1: Require venue authority for cross-channel inventory

Problem. The brief gives no partner inventory contract.

Alternatives. Shared venue API, exact allocation, or independent listings.

Decision. Sell only venue-authorized shared inventory or this channel's allocation.

Rationale. A local database cannot lock a seat on an unintegrated marketplace.

Trade-off accepted. Shared access needs venue integration; allocations fragment seats.

### Decision 2: Reserve seats atomically (hardest decision from the brief)

Problem. At 10:00, many buyers race for the same seat.

Alternatives. Read then write or a separate lock service.

Decision. Use unique `seat_id` claims in one D1 batch; commit the whole group or none.

Rationale. Hardest brief requirement: the unique claim serializes buyers; read-then-write can double-sell.

Trade-off accepted. If another buyer claims a seat first, the conflicting request must refresh availability and choose again. SQLite verifies the claim logic; it does not measure D1 capacity.

### Decision 3: Let database time decide hold expiry

Problem. Two tabs and delayed cleanup can retain stale claims.

Alternatives. Cron cleanup or database-time checks.

Decision. Check D1 time; allow one active buyer/event hold; replay matching idempotency digests.

Rationale. Ownership cannot depend on cleanup timing.

Trade-off accepted. One active group per buyer/event; changed retries conflict.

### Decision 4: Make event admission configurable

Problem. “Large crowd” gives no arrival rate, wait target, or D1 limit.

Alternatives. Direct claims, edge rate limit, or per-event FIFO queue.

Decision. Keep admission configurable; set leases and checkout cap from load tests.

Rationale. Queue paces arrivals; only the database claim prevents double-selling.

Trade-off accepted. For this take-home, disable the queue until tests show need; enable and tune it for a public sale. It adds waits and reconnect recovery.

### Decision 5: Confirm from payment evidence

Problem. Redirects can be forged; webhooks repeat or arrive late.

Alternatives. Trust redirects or verify and deduplicate signed events.

Decision. Create orders from the quote; match signed capture or partner reference, amount, and currency.

Rationale. Payment evidence, not browser return, confirms the booking.

Trade-off accepted. Late capture needs a refund, not a ticket.

### Decision 6: Commit delivery intent with the booking

Problem. Crashes can lose notifications; webhooks can repeat.

Alternatives. Send inline or persist transactional inbox/outbox records.

Decision. Commit booking and outbox together; deduplicate webhook retries.

Rationale. Retries preserve bookings without duplicate tickets.

Trade-off accepted. Delivery is eventual; monitor stuck records.

### Decision 7: Start with D1 for this workload (least-certain decision)

Problem. D1's 10× write capacity is unmeasured; SQLite cannot prove it.

Alternatives. Start on PostgreSQL or benchmark paced D1.

Decision. Start with D1; benchmark 10× before a real sale.

Rationale. One ledger suits the brief's 500 seats; the queue only paces arrivals. The brief permits SQLite, and atomic seat claims are the correctness boundary.

Trade-off accepted. I am least certain about D1's capacity at a real on-sale rate because the brief gives no arrival rate or latency target. The SQLite stress test proves claim behavior, not D1 capacity. Before a public sale, I would test the expected burst against D1; if it misses the agreed latency or error target, I would move the hot claim transaction to PostgreSQL and keep the same seat IDs and idempotency contract.

## System shape

![System architecture](docs/diagrams/system-architecture.svg)

[Open the editable draw.io system-architecture diagram](docs/diagrams/system-architecture.drawio).

One Worker serves customer, organizer, and partner APIs. D1 stores events, seats, holds, claims, bookings, payments, and delivery records. Razorpay reports capture.

## Hold and confirmation path

1. Check identity, sale time, admission, the one-seat-per-buyer cap, map, price, and idempotency.
2. In one batch, expire stale claims and claim the unique `seat_id`; a competitor loses.
3. Confirm the frozen quote from verified capture while valid; commit booking, ticket, and outbox. Refund late capture.
