# Seat holds for a 500-seat on-sale

## System shape and authority

![System architecture](docs/diagrams/system-architecture.svg)

[Open the editable draw.io system-architecture diagram](docs/diagrams/system-architecture.drawio).

One Worker exposes customer, organizer, and partner APIs; D1 is the canonical inventory ledger. Authorized channels share event and seat IDs from a venue-approved feed or allocation. At 10:00, an optional waiting room paces arrivals; D1’s unique seat claim decides ownership. Customer Razorpay checkout requires signed, deduplicated capture. Partner confirmation requires an authorized channel and a captured reference matching the hold’s amount and currency.

## Data and invariants

- `events` stores sale time, inventory authority, seat-map version, buyer limit, queue setting, and checkout cap. `seats` stores stable IDs, section/row/number, price, and map coordinates.
- `holds` stores buyer/channel, idempotency key and request digest, map version, frozen quote, status, and expiry. `seat_claims.seat_id` is the primary key; a partial unique index allows one active hold per buyer/event. Set the buyer limit to one for this sale.
- Unique hold/seat keys protect `bookings`, `booking_seats`, and `tickets`. `payment_attempts`, `webhook_inbox`, and `outbox_events` support reconciliation, deduplication, and retryable notifications.

## Hold and confirmation

1. A hold request carries event, seat IDs, map version, and idempotency key. The Worker checks buyer or channel credentials, sale window, queue admission, buyer limit, price, and request digest. An identical retry returns its hold; changed seats with the same key are rejected.
2. One D1 batch expires stale claims, creates the hold, claims every selected seat, and writes an outbox event. Unique `seat_claims.seat_id` resolves races; the batch claims all seats or none. Database-time expiry allows reclaim after delayed cleanup. A partial unique index prevents one buyer from holding separate groups in two tabs.
3. Checkout uses the stored quote; a browser redirect is not payment proof. Customer capture or authorized partner confirmation can book only while the hold and claims are valid. Booking, seats, tickets, and outbox rows commit together. A late capture cannot displace a new owner and creates a refund obligation.

At ten times the crowd, tune waiting-room admissions to measured D1 throughput and hold latency, then replay the burst. A larger queue limit alone is not a capacity plan.

## Decision I was least sure about

### Decision: Keep D1 as the first inventory ledger

**Problem.** D1 keeps the 500-seat event in one transactional authority. I was least sure about its write and latency envelope for one hot event at ten times the crowd.

**Alternatives.** Start with regional PostgreSQL; add Redis locks before D1; or pace arrivals while keeping conditional D1 claims.

**Decision.** Start with D1 as the sole ledger. Keep its unique seat claim as the correctness boundary and set admissions from measured capacity.

**Rationale.** One durable store owns the hold and booking decision. A queue or cache cannot prove seat ownership. SQLite stress runs validate claim logic, not D1’s production write envelope.

**Trade-off accepted.** Benchmark ten-times arrivals against p95 hold latency and database-error targets before a real sale. If D1 misses them, move the claim transaction to regional PostgreSQL without changing seat IDs, idempotency, or the queue API.
