import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { handleApi } from "../server/api.ts";

const sessionSecret = "local-booking-tests-only-secret-32-bytes-minimum";
const db = new DatabaseSync(":memory:");
const sessionCookies = new Map();

// The adapter supplies D1's small surface used by handleApi. batch() is one
// SQLite transaction, matching D1 batch atomicity while keeping the test local.
class LocalD1Statement {
  constructor(database, sql, values = []) {
    this.database = database;
    this.sql = sql;
    this.values = values;
  }

  bind(...values) { return new LocalD1Statement(this.database, this.sql, values); }

  async first(columnName) {
    const row = this.database.prepare(this.sql).get(...this.values) ?? null;
    return columnName ? row?.[columnName] : row;
  }

  async all() {
    return { results: this.database.prepare(this.sql).all(...this.values) };
  }

  run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes) } };
  }
}

const localD1 = {
  prepare(sql) { return new LocalD1Statement(db, sql); },
  async batch(statements) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.run());
      db.exec("COMMIT");
      return results;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
};

before(async () => {
  db.exec("PRAGMA foreign_keys = ON");
  const migrationFiles = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();
  for (const name of migrationFiles) {
    const sql = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
    db.exec(sql.replaceAll("--> statement-breakpoint", "\n"));
  }
  db.prepare("INSERT INTO organizers(id,name,status) VALUES(?,?,?)").run("test-organizer", "Local test", "active");
  db.prepare("INSERT INTO partner_channels(id,name,status) VALUES(?,?,?)").run("bookmyseat", "BookMySeat", "active");
});

after(() => db.close());

function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function cookieFor(customerId) {
  if (sessionCookies.has(customerId)) return sessionCookies.get(customerId);
  const expires = Math.floor(Date.now() / 1000) + 60 * 60;
  const payload = `${customerId}.${expires}`;
  const key = await crypto.subtle.importKey("raw", Buffer.from(sessionSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, Buffer.from(payload));
  const cookie = `bms_session=${base64url(Buffer.from(payload))}.${base64url(signature)}`;
  sessionCookies.set(customerId, cookie);
  return cookie;
}

let eventSequence = 0;
function seedEvent(seatCount, priceMinor = 0, maxSeatsPerUser = 1) {
  eventSequence += 1;
  const eventId = `test-event-${eventSequence}`;
  db.prepare(`INSERT INTO events(id,organizer_id,slug,title,venue_name,city,starts_at,status,max_seats_per_user)
    VALUES(?,?,?,?,?,?,?,'on_sale',?)`).run(
    eventId,
    "test-organizer",
    eventId,
    "Local concurrency fixture",
    "Test venue",
    "Bengaluru",
    Math.floor(Date.now() / 1000) + 86_400,
    maxSeatsPerUser,
  );
  const insertSeat = db.prepare(`INSERT INTO seats(id,event_id,section_name,row_label,seat_number,price_minor,currency,x,y)
    VALUES(?,?,'Floor','A',? ,?,'INR',?,0)`);
  const seatIds = [];
  for (let number = 1; number <= seatCount; number += 1) {
    const seatId = `${eventId}-seat-${number}`;
    insertSeat.run(seatId, eventId, number, priceMinor, number);
    seatIds.push(seatId);
  }
  return { eventId, seatIds };
}

async function requestApi({ path, method = "POST", body, rawBody, customerId, headers = {}, env = {} }) {
  const requestHeaders = new Headers(headers);
  if (body !== undefined || rawBody !== undefined) requestHeaders.set("content-type", "application/json");
  if (customerId) {
    requestHeaders.set("cookie", await cookieFor(customerId));
    requestHeaders.set("origin", "https://bookmyseat.test");
  }
  const request = new Request(`https://bookmyseat.test${path}`, {
    method,
    headers: requestHeaders,
    ...(body !== undefined || rawBody !== undefined ? { body: rawBody ?? JSON.stringify(body) } : {}),
  });
  const response = await handleApi(request, { DB: localD1, SESSION_SECRET: sessionSecret, ...env });
  assert.ok(response, "the API handler should answer the request route");
  return { status: response.status, body: await response.json() };
}

async function requestHold({ eventId, seatIds, customerId, key = `request-${crypto.randomUUID()}`, env }) {
  return requestApi({
    path: "/api/holds",
    customerId,
    body: { event_id: eventId, seat_ids: seatIds, seat_map_version: 1 },
    headers: { "idempotency-key": key },
    env,
  });
}

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey("raw", Buffer.from(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, Buffer.from(value))).toString("hex");
}

test("one buyer holds a seat and an idempotent retry returns the same hold", async () => {
  const { eventId, seatIds: [seatId] } = seedEvent(1, 1_000);
  const requestedAt = Math.floor(Date.now() / 1000);
  const first = await requestHold({ eventId, seatIds: [seatId], customerId: "single-buyer", key: "single-seat-key-0001" });
  assert.equal(first.status, 201);
  assert.equal(first.body.hold.status, "active");
  assert.ok(first.body.hold.expires_at >= requestedAt + 300);
  assert.ok(first.body.hold.expires_at <= requestedAt + 301);

  const retry = await requestHold({ eventId, seatIds: [seatId], customerId: "single-buyer", key: "single-seat-key-0001" });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.hold.id, first.body.hold.id);
  assert.equal(db.prepare("SELECT count(*) AS count FROM holds WHERE event_id=?").get(eventId).count, 1);
  assert.equal(db.prepare("SELECT status FROM seat_claims WHERE seat_id=?").get(seatId).status, "held");
});

test("64 buyers contending for one seat create one booking and one ticket", async () => {
  const { eventId, seatIds: [seatId] } = seedEvent(1);
  const startedAt = performance.now();
  const attempts = await Promise.all(Array.from({ length: 64 }, (_, index) =>
    requestHold({ eventId, seatIds: [seatId], customerId: `single-seat-buyer-${index}` }),
  ));
  const winners = attempts.filter((attempt) => attempt.status === 201);
  const conflicts = attempts.filter((attempt) => attempt.status === 409);
  assert.equal(winners.length, 1);
  assert.equal(conflicts.length, 63);
  assert.ok(conflicts.every((attempt) => attempt.body.error.code === "seats_unavailable"));
  assert.equal(db.prepare("SELECT count(*) AS count FROM bookings WHERE event_id=?").get(eventId).count, 1);
  assert.equal(db.prepare("SELECT count(*) AS count FROM booking_seats WHERE seat_id=?").get(seatId).count, 1);
  assert.equal(db.prepare("SELECT count(*) AS count FROM tickets WHERE seat_id=?").get(seatId).count, 1);
  assert.equal(db.prepare("SELECT status FROM seat_claims WHERE seat_id=?").get(seatId).status, "booked");
  assert.ok(performance.now() - startedAt > 0);
});

test("two tabs for one buyer cannot create two active holds", async () => {
  const { eventId, seatIds } = seedEvent(2, 1_000);
  const results = await Promise.all([
    requestHold({ eventId, seatIds: [seatIds[0]], customerId: "two-tabs-buyer", key: "tab-one-key-0001" }),
    requestHold({ eventId, seatIds: [seatIds[1]], customerId: "two-tabs-buyer", key: "tab-two-key-0001" }),
  ]);
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  const rejection = results.find((result) => result.status === 409);
  assert.equal(rejection.body.error.code, "active_hold_exists");
  assert.equal(db.prepare("SELECT count(*) AS count FROM holds WHERE event_id=? AND customer_id=? AND status='active'").get(eventId, "two-tabs-buyer").count, 1);
  assert.equal(db.prepare("SELECT count(*) AS count FROM seat_claims WHERE event_id=? AND customer_id=? AND status='held'").get(eventId, "two-tabs-buyer").count, 1);
});

test("a confirmed buyer cannot purchase a second seat on a one-seat event", async () => {
  const { eventId, seatIds } = seedEvent(2, 0, 1);
  const first = await requestHold({ eventId, seatIds: [seatIds[0]], customerId: "one-seat-per-person" });
  assert.equal(first.status, 201);
  assert.ok(first.body.booking, "the zero-price fixture should confirm the first seat");

  const second = await requestHold({ eventId, seatIds: [seatIds[1]], customerId: "one-seat-per-person" });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, "seat_limit_reached");
  assert.equal(db.prepare("SELECT count(*) AS count FROM bookings WHERE event_id=? AND customer_id=?").get(eventId, "one-seat-per-person").count, 1);
  assert.equal(db.prepare("SELECT count(*) AS count FROM seat_claims WHERE seat_id=?").get(seatIds[1]).count, 0);
});

test("a scheduled event rejects holds before its sales opening", async () => {
  const { eventId, seatIds: [seatId] } = seedEvent(1, 1_000);
  db.prepare("UPDATE events SET sales_open_at=unixepoch()+60 WHERE id=?").run(eventId);
  const early = await requestHold({ eventId, seatIds: [seatId], customerId: "early-buyer", key: "before-sale-key-0001" });
  assert.equal(early.status, 409);
  assert.equal(early.body.error.code, "sales_closed");

  db.prepare("UPDATE events SET sales_open_at=unixepoch()-1 WHERE id=?").run(eventId);
  const open = await requestHold({ eventId, seatIds: [seatId], customerId: "early-buyer", key: "after-sale-key-0001" });
  assert.equal(open.status, 201);
});

test("an expired hold releases its seat for the next buyer", async () => {
  const { eventId, seatIds: [seatId] } = seedEvent(1, 1_000);
  const first = await requestHold({ eventId, seatIds: [seatId], customerId: "expired-buyer" });
  assert.equal(first.status, 201);
  db.prepare("UPDATE holds SET expires_at=unixepoch()-1 WHERE id=?").run(first.body.hold.id);
  db.prepare("UPDATE seat_claims SET expires_at=unixepoch()-1 WHERE hold_id=?").run(first.body.hold.id);

  const second = await requestHold({ eventId, seatIds: [seatId], customerId: "next-buyer" });
  assert.equal(second.status, 201);
  assert.notEqual(second.body.hold.id, first.body.hold.id);
  assert.equal(db.prepare("SELECT status FROM holds WHERE id=?").get(first.body.hold.id).status, "expired");
  const claim = db.prepare("SELECT customer_id,status FROM seat_claims WHERE seat_id=?").get(seatId);
  assert.deepEqual({ customerId: claim.customer_id, status: claim.status }, { customerId: "next-buyer", status: "held" });
});

test("dummy Razorpay checkout confirms once and issues a void test ticket", async () => {
  const { eventId, seatIds: [seatId] } = seedEvent(1, 1_000);
  db.prepare("UPDATE events SET test_only=1 WHERE id=?").run(eventId);
  const customerId = "dummy-payment-buyer";
  const paymentEnv = {
    RAZORPAY_KEY_ID: "rzp_test_local_dummy",
    RAZORPAY_KEY_SECRET: "local-only-dummy-key-secret",
    RAZORPAY_WEBHOOK_SECRET: "local-only-dummy-webhook-secret",
    RESEND_API_KEY: "re_local_dummy",
    RESEND_FROM: "test@example.invalid",
  };
  const hold = await requestHold({ eventId, seatIds: [seatId], customerId, env: paymentEnv });
  assert.equal(hold.status, 201);

  const originalFetch = globalThis.fetch;
  let orderPayload;
  globalThis.fetch = async (input, init = {}) => {
    assert.match(typeof input === "string" ? input : input.url, /api\.razorpay\.com\/v1\/orders$/);
    orderPayload = JSON.parse(init.body);
    return Response.json({ id: "order_dummy_local_001", amount: orderPayload.amount, currency: orderPayload.currency, status: "created" });
  };
  let order;
  try {
    order = await requestApi({
      path: "/api/payments/razorpay/order",
      customerId,
      body: { hold_id: hold.body.hold.id },
      env: paymentEnv,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(order.status, 200);
  assert.equal(order.body.test_mode, true);
  assert.equal(order.body.order_id, "order_dummy_local_001");
  assert.equal(orderPayload.amount, 1_000);

  const webhookBody = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: {
      id: "pay_dummy_local_001",
      order_id: order.body.order_id,
      amount: order.body.amount,
      currency: order.body.currency,
      status: "captured",
    } } },
  });
  const webhookHeaders = {
    "x-razorpay-signature": await hmacHex(paymentEnv.RAZORPAY_WEBHOOK_SECRET, webhookBody),
    "x-razorpay-event-id": "evt_dummy_local_001",
  };
  const captured = await requestApi({ path: "/api/webhooks/razorpay", rawBody: webhookBody, headers: webhookHeaders, env: paymentEnv });
  assert.equal(captured.status, 200);
  assert.equal(captured.body.received, true);

  const duplicate = await requestApi({ path: "/api/webhooks/razorpay", rawBody: webhookBody, headers: webhookHeaders, env: paymentEnv });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(db.prepare("SELECT status FROM payment_attempts WHERE hold_id=?").get(hold.body.hold.id).status, "captured");
  assert.equal(db.prepare("SELECT status FROM holds WHERE id=?").get(hold.body.hold.id).status, "paid");
  assert.equal(db.prepare("SELECT status FROM bookings WHERE hold_id=?").get(hold.body.hold.id).status, "test_confirmed");
  assert.equal(db.prepare("SELECT status FROM tickets WHERE seat_id=?").get(seatId).status, "void");
  assert.equal(db.prepare("SELECT count(*) AS count FROM bookings WHERE hold_id=?").get(hold.body.hold.id).count, 1);
});

test("launch stress: 1,000 buyers race evenly for 500 seats without duplicate sales", { timeout: 120_000 }, async (t) => {
  const { eventId, seatIds } = seedEvent(500);
  const buyerCount = 1_000;
  const startedAt = performance.now();
  const attempts = await Promise.all(Array.from({ length: buyerCount }, (_, index) =>
    requestHold({ eventId, seatIds: [seatIds[index % seatIds.length]], customerId: `launch-buyer-${index}` }),
  ));
  const elapsedMs = performance.now() - startedAt;
  const winners = attempts.filter((attempt) => attempt.status === 201);
  const conflicts = attempts.filter((attempt) => attempt.status === 409);
  assert.equal(winners.length, 500, "each of the 500 seats should have exactly one winner");
  assert.equal(conflicts.length, 500, "the second buyer per seat should receive a conflict");
  assert.ok(conflicts.every((attempt) => attempt.body.error.code === "seats_unavailable"));

  const counts = db.prepare(`SELECT
    (SELECT count(*) FROM bookings WHERE event_id=?) AS bookings,
    (SELECT count(*) FROM booking_seats bs JOIN bookings b ON b.id=bs.booking_id WHERE b.event_id=?) AS booked_seats,
    (SELECT count(*) FROM tickets t JOIN seats s ON s.id=t.seat_id WHERE s.event_id=?) AS tickets,
    (SELECT count(*) FROM seat_claims WHERE event_id=? AND status='booked') AS booked_claims,
    (SELECT count(DISTINCT seat_id) FROM booking_seats bs JOIN bookings b ON b.id=bs.booking_id WHERE b.event_id=?) AS distinct_booked_seats`)
    .get(eventId, eventId, eventId, eventId, eventId);
  assert.deepEqual({ ...counts }, { bookings: 500, booked_seats: 500, tickets: 500, booked_claims: 500, distinct_booked_seats: 500 });
  t.diagnostic(`Local SQLite stress: ${buyerCount} requests, ${winners.length} bookings, ${conflicts.length} seat conflicts, ${elapsedMs.toFixed(0)} ms (${(buyerCount / (elapsedMs / 1_000)).toFixed(0)} requests/s).`);
});
