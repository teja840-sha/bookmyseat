# Seat holds for a 500-seat on-sale

## Facts and assumptions

- **Brief facts:** 500 seats; 10:00 on-sale; one seat per buyer; five-minute hold. Local SQLite is allowed; expiry and concurrency are optional stretches.
- **Repo facts:** tests use migrated SQLite and dummy payment evidence; they do not prove D1 capacity or live gateway behavior.
- **Assumptions:** no venue feed or partner contract was supplied. Channels need an approved shared source or exact allocation; a shared database with BMS, District, or Paytm is not assumed.

## System shape and authority

![System architecture](docs/diagrams/system-architecture.svg)

[Open the editable draw.io system-architecture diagram](docs/diagrams/system-architecture.drawio).

One Worker serves the APIs; D1 arbitrates claims. Other channels require venue-approved shared inventory or allocations. A per-event queue meters arrivals; signed Razorpay capture or authorized partner settlement confirms bookings.

## Data and hold lifecycle

Events store sale window, map version, price, buyer cap, and authority; seats have stable IDs. Holds freeze buyer/channel, request digest, quote, status, and expiry. Unique claims and one active buyer/event hold protect inventory. Bookings, payments, tickets, webhook inbox, and outbox record settlement.

1. Validate identity, sale time, admission, cap, map, price, and idempotency. Same key/payload replays; changed payload conflicts.
2. One D1 batch expires stale claims and claims all seats or none. Unique `seat_id` settles races; database time controls reclaim.
3. Pay the frozen quote; signed capture or authorized partner proof confirms while valid. Commit booking, tickets, and outbox together; late capture needs a refund.

## Important technical decisions

### Decision 1: Gate cross-channel inventory on venue authority (assumption)

**Problem.** The brief provides no partner inventory API or ownership contract.

**Alternatives.** Shared venue feed, exact allocation, or uncoordinated listings.

**Decision.** Require venue authorization; use its feed or sell only assigned seats.

**Rationale.** A local claim cannot coordinate with an unintegrated marketplace.

**Trade-off accepted.** Shared access needs an agreement; allocations fragment availability. Neither is supplied here.

### Decision 2: Reserve seats atomically (hardest decision from the brief)

**Problem.** At 10:00, many buyers can race for one seat.

**Alternatives.** Read-then-write or a lock service.

**Decision.** Claim all seats in one D1 batch with unique `seat_id`.

**Rationale.** Hardest brief requirement: exactly one winner; multi-seat holds commit all or nothing.

**Trade-off accepted.** Losing requests refresh availability.

### Decision 3: Make expiry and retries database decisions

**Problem.** Tabs, retries, and delayed cleanup can leave stale claims.

**Alternatives.** Depend on cleanup or check expiry using database time.

**Decision.** Check expiry in D1; allow one active hold per buyer/event; replay matching idempotency digests.

**Rationale.** Cleanup timing cannot decide seat ownership.

**Trade-off accepted.** One active group per event; changed retries conflict.

### Decision 4: Use the queue for admission, not seat correctness

**Problem.** A 10:00 spike overloads writes; proxy limits do not ensure fairness.

**Alternatives.** Open admission or a per-event waiting room.

**Decision.** Use FIFO admission and expiring leases; cap checkout to measured capacity.

**Rationale.** The queue paces demand; D1 claims still prevent double-selling.

**Trade-off accepted.** Expiry and reconnects add queue recovery paths.

### Decision 5: Confirm only from payment evidence

**Problem.** Redirects or duplicate/late webhooks can falsely confirm.

**Alternatives.** Trust redirects or verify signed provider events.

**Decision.** Use the frozen quote; verify/deduplicate captures; match partner reference, amount, currency.

**Rationale.** Captured-payment evidence confirms a booking.

**Trade-off accepted.** Late capture requires a refund, not a ticket.

### Decision 6: Commit delivery intent with the booking

**Problem.** Crashes lose notifications; webhooks repeat.

**Alternatives.** Send inline or persist inbox/outbox records transactionally.

**Decision.** Commit booking and outbox together; deduplicate webhooks and retry delivery idempotently.

**Rationale.** Retries preserve bookings and prevent duplicate tickets.

**Trade-off accepted.** Delivery is eventual; stuck records need monitoring.

### Decision 7: Start with D1 and measure its hot-event limit (least sure)

**Problem.** D1's 10× hot-event write capacity is unmeasured; SQLite tests do not prove it.

**Alternatives.** Start on PostgreSQL or pace D1 traffic.

**Decision.** Start with D1; benchmark a 10× burst before a sale.

**Rationale.** One ledger suits 500 seats; admission can pace writes.

**Trade-off accepted.** If targets fail, move claims to PostgreSQL without changing seat IDs or idempotency.
