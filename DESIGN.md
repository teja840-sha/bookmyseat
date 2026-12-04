# Seat holds for a 500-seat on-sale

## Shape and authority

```mermaid
flowchart LR
  subgraph Clients["Clients and operators"]
    Buyer["Customer app<br/>catalog and seat map"]
    Channel["Authorized channel<br/>shared seat IDs"]
    Operator["Organizer<br/>event and inventory setup"]
  end

  subgraph Worker["BookMySeat Cloudflare Worker"]
    Catalog["Customer API<br/>catalog and scheduled-sale gate"]
    PartnerAPI["Partner API<br/>scoped channel key"]
    AdminAPI["Admin API<br/>authorized inventory"]
    Queue["Queue admission<br/>optional per event"]
    Hold["Hold API<br/>idempotency and 5-minute TTL"]
    Order["Payment order API"]
    Webhook["Webhook verifier<br/>signature and event dedupe"]
    Confirm["Confirm booking<br/>only for captured payment"]
  end

  D1[("Cloudflare D1<br/>events · seats · seat_claims<br/>holds · bookings · tickets<br/>payment attempts · webhook inbox<br/>queue entries · outbox")]
  Razorpay["Razorpay<br/>checkout and captured events"]
  Delivery["Outbox consumers<br/>email and partner updates"]

  Buyer -->|browse and select| Catalog
  Channel --> PartnerAPI
  Operator --> AdminAPI
  Catalog -->|scheduled sale + availability| D1
  D1 -->|events and seats| Catalog
  AdminAPI -->|authorized event + seats| D1
  Catalog -->|if queue is enabled| Queue
  PartnerAPI -->|if queue is enabled| Queue
  Queue -->|join, admit, rate limit| D1
  D1 -->|queue position + admission| Queue
  Queue -->|admission token| Hold
  Catalog -->|queue disabled| Hold
  PartnerAPI -->|queue disabled| Hold
  Hold -->|atomic hold + seat claims| D1
  Buyer -->|checkout after holding seats| Order
  Order -->|load hold and stored quote| D1
  Order -->|create order| Razorpay
  Order -->|order ID and amount| Buyer
  Buyer -->|checkout| Razorpay
  Razorpay -->|browser return is not proof| Buyer
  Razorpay -->|signed payment.captured| Webhook
  Webhook --> Confirm
  Confirm -->|verify amount, dedupe, commit booking| D1
  D1 -->|pending outbox rows| Delivery

  subgraph Local["Local tests · isolated from production"]
    Runner["npm test"]
    Handler["same handleApi handler"]
    SQLite[("Migrated in-memory SQLite")]
    Dummy["Stubbed order response<br/>signed dummy webhook"]
  end
  Runner --> Handler
  Handler -->|queries and atomic batch adapter| SQLite
  Handler -->|stubbed provider calls| Dummy

  classDef client fill:#eaf2ff,stroke:#4b73a6,color:#15253d
  classDef worker fill:#e8f5f2,stroke:#267a69,color:#12352f
  classDef ledger fill:#fff3d6,stroke:#b88731,color:#3b2c10
  classDef external fill:#f2edff,stroke:#7a62ac,color:#2d2142
  classDef local fill:#f4f1fa,stroke:#8b79ac,color:#2e2142
  class Buyer,Channel,Operator client
  class Catalog,PartnerAPI,AdminAPI,Queue,Hold,Order,Webhook,Confirm worker
  class D1 ledger
  class Razorpay,Delivery external
  class Runner,Handler,SQLite,Dummy local
```

The Worker validates every write; the browser and queue never own inventory. D1 is the single inventory authority for this event. Every approved channel lists the same event and seat IDs from one inventory pool, so a sale from one channel removes that seat for all others. A venue must authorize a shared inventory API or allocate BookMySeat an exclusive seat block; a public listing on another ticketing site is not access to that site's private seat database.

## Data and invariants

- `events` stores sale state, seat-map version, currency, hold duration (300 seconds), queue settings, and a configurable per-account cap. The take-home fixture sets it to one seat; the product supports a cap up to 10.
- `seats` stores stable seat IDs, section/row/number, price, and map coordinates.
- `holds` records buyer, channel, idempotency key, quoted totals, state, and expiry.
- `seat_claims` is the live ownership ledger. `seat_id` is its primary key; a database trigger rejects a claim unless its event, active hold, queue admission, and account limit are valid.
- `bookings`, `booking_seats`, and `tickets` record confirmed sales; uniqueness on hold and seat prevents duplicate confirmation or ticket issuance. `payment_attempts`, `webhook_inbox`, and `outbox_events` make payment reconciliation and notifications retryable.

## Hold and confirmation

1. A buyer submits the event ID, seat IDs, map version, and an idempotency key. The server checks the signed account session, sale window, queue admission (if enabled), current prices, and request size. A retry with the same key and same request returns the existing hold; reusing that key for different seats is rejected. The take-home event's account cap is one, so confirmed buyers cannot purchase a second seat.
2. One D1 batch expires overdue claims, inserts a five-minute hold, claims every seat, and writes an outbox event. The batch is all-or-nothing. The unique `seat_claims.seat_id` constraint is the final arbiter when two buyers race; one transaction wins and the other receives a conflict. A per-account/event unique active-hold index also prevents two tabs from holding separate groups. Expiry is checked against database time, so delayed cleanup cannot keep a seat unavailable.
3. Checkout creates a Razorpay order for the stored quote. A browser success redirect is not proof of payment. A verified, deduplicated `payment.captured` webhook confirms only while the hold and all claims remain valid; one database transaction records the booking, seats, tickets, and outbox event. A late capture cannot take a seat from its new owner and instead creates an idempotent refund obligation. Payment and email retries cannot issue another ticket.

At a 10:00 launch, an optional event queue controls how many buyers enter checkout at once (500 by default). It improves fairness and paces writes; it is not the correctness mechanism. The database claim is still required because clients can retry, open multiple tabs, or arrive through another authorized channel.

## Decision I was least sure about

For a first 500-seat event, I chose D1 as the transactional ledger because it gives a single conditional-write authority close to the Worker without operating a separate database. My uncertainty is its write-contention and latency envelope during a synchronized on-sale. The local test below is a correctness/load signal, not a Cloudflare capacity claim. I would compare it with a staged launch that measures p95 hold latency, conflict rate, D1 errors, and queue wait time. At 10× arrivals (5,000 buyers), I would pace queue admission to the measured sustainable write rate and load-test that arrival curve before launch; I would not simply raise the checkout limit. If the required write rate or latency is not met, I would move the ledger to a regional PostgreSQL service with a conditional seat claim in one transaction (and keep the Worker API, idempotency rules, and queue contract); a queue alone would not fix database write limits.

## Evidence

`npm test` exercises the production `handleApi` booking routes against the numbered SQLite schema migrations: a single buyer's 300-second hold and retry, the scheduled sales window, the one-seat-per-buyer cap, dummy payment confirmation and webhook replay, 64 buyers for one seat, two tabs for one account, expiry/reclaim, and 1,000 concurrent buyer requests for 500 seats. The stress test checks that it creates exactly 500 bookings, 500 distinct booked seats, and 500 tickets, with no duplicate sale. It prints local request throughput for comparison, but its in-memory SQLite adapter is not a Cloudflare production benchmark.
