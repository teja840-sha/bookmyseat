# Seat holds for a 500-seat on-sale

## System shape and authority

![System architecture](docs/diagrams/system-architecture.svg)

[Open the editable draw.io system-architecture diagram](docs/diagrams/system-architecture.drawio).

One Worker serves customer, organizer, and partner APIs. D1 arbitrates seat claims. External channels join only through venue-approved shared inventory or explicit allocations; this app cannot lock seats in unrelated marketplaces. A per-event queue meters 10:00 admission. Razorpay capture or authorized partner settlement confirms a booking.

## Data and hold lifecycle

Events store sale window, seat-map version, price, buyer cap, and inventory authority; seats have stable IDs. Holds store buyer/channel, idempotency digest, quote, status, and expiry. Unique seat claims and one active hold per buyer/event protect inventory. Bookings reference payments, tickets, webhook inbox, and outbox.

1. Validate credentials, sale time, queue admission, buyer cap, map version, price, and idempotency. Replaying the same key and payload returns the hold; changing seats conflicts.
2. One atomic D1 batch expires stale claims and creates all claims or none. The unique `seat_id` constraint arbitrates races; database time permits reclaim after delayed cleanup.
3. Create payment from the frozen quote. Signed capture or authorized partner proof confirms only while the hold is valid. Commit booking, seats, tickets, and outbox together; late capture creates a refund obligation.

## Important technical decisions

### Decision 1: Set inventory authority across channels (hardest system decision)

**Problem.** Independent marketplaces do not share seat locks.

**Alternatives.** Venue-approved shared inventory or channel allocations.

**Decision.** Sell only authorized shared inventory or this channel's assigned seats.

**Rationale.** This is the hardest system decision: no local transaction can coordinate with a marketplace we do not control.

**Trade-off accepted.** Allocations fragment inventory; shared access needs venue agreements and reconciliation.

### Decision 2: Claim a group atomically (hardest runtime path)

**Problem.** Concurrent buyers can split a group or sell one seat twice.

**Alternatives.** Read-then-write checks or a lock service.

**Decision.** Claim all seats in one D1 batch with unique `seat_id`.

**Rationale.** This is the hardest runtime path: one transaction must resolve concurrent claims and commit the whole group or none of it.

**Trade-off accepted.** Losing requests refresh availability.

### Decision 3: Make expiry and retries database decisions

**Problem.** Tabs, retries, and delayed cleanup can leave stale ownership.

**Alternatives.** Depend on cleanup or check expiry using database time.

**Decision.** Check expiry in D1; allow one active hold per buyer/event; replay only matching idempotency digests.

**Rationale.** Cleanup timing cannot decide seat ownership.

**Trade-off accepted.** One active group per event; changed retries conflict.

### Decision 4: Use the queue for admission, not seat correctness

**Problem.** A 10:00 spike overloads writes; proxy limits do not ensure event-level fairness.

**Alternatives.** Open admission or a per-event waiting room.

**Decision.** Use FIFO admission and expiring leases; cap checkout concurrency to measured capacity.

**Rationale.** The queue paces demand; D1 claims still prevent double-selling.

**Trade-off accepted.** Expiry and reconnects add queue recovery paths.

### Decision 5: Confirm only from payment evidence

**Problem.** Redirects and duplicate or late webhooks can falsely confirm.

**Alternatives.** Trust redirects or verify signed provider events.

**Decision.** Use the frozen quote; verify and deduplicate captures; match partner reference, amount, and currency.

**Rationale.** Captured-payment evidence confirms a booking.

**Trade-off accepted.** Late capture requires a refund, not a ticket.

### Decision 6: Commit delivery intent with the booking

**Problem.** Crashes can lose notifications; webhooks can repeat.

**Alternatives.** Send inline or store transactional inbox/outbox records.

**Decision.** Commit booking and outbox together; deduplicate webhooks and retry delivery idempotently.

**Rationale.** Retries preserve bookings and prevent duplicate tickets.

**Trade-off accepted.** Delivery is eventual; stuck records need monitoring.

### Decision 7: Start with D1 and measure its hot-event limit (least sure)

**Problem.** D1's 10× hot-event write capacity is unmeasured.

**Alternatives.** Start on PostgreSQL or pace D1 traffic.

**Decision.** Start with D1; benchmark a 10× burst before sale.

**Rationale.** One ledger suits 500 seats; admission can pace writes.

**Trade-off accepted.** If targets fail, move claims to PostgreSQL without changing seat IDs or idempotency.
