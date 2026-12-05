type D1 = D1Database;
type Env = {
  DB?: D1;
  SESSION_SECRET?: string;
  OTP_PEPPER?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  PUBLIC_SITE_URL?: string;
  PARTNER_KEY_PEPPER?: string;
  ADMIN_API_KEY?: string;
  TICKET_SIGNING_SECRET?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  PLATFORM_FEE_BPS?: string;
  GST_BPS?: string;
};

const enc = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const id = () => crypto.randomUUID();
const fail = (message: string, status = 400, code = "bad_request") => reply({ error: { code, message } }, status);
const reply = (body: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const unavailable = () => fail("Booking is temporarily unavailable. Please try again shortly.", 503, "service_unavailable");

function b64(bytes: ArrayBuffer | Uint8Array) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
function fromB64(value: string) {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function hmac(secret: string, message: string | Uint8Array) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const source = typeof message === "string" ? enc.encode(message) : message;
  const buffer = new Uint8Array(source.byteLength);
  buffer.set(source);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, buffer));
}
function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) result |= a[i] ^ b[i];
  return result === 0;
}
async function digest(secret: string, message: string) { return b64(await hmac(secret, message)); }
async function sha256(message: string) { return b64(await crypto.subtle.digest("SHA-256", enc.encode(message))); }
async function signSession(userId: string, secret: string) {
  const expires = now() + 60 * 60 * 24 * 30;
  const payload = `${userId}.${expires}`;
  return `${b64(enc.encode(payload))}.${b64(await hmac(secret, payload))}`;
}
async function sessionUser(request: Request, secret?: string) {
  if (!secret || secret.length < 32) return null;
  const cookie = request.headers.get("cookie") ?? "";
  const token = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("bms_session="))?.slice("bms_session=".length);
  if (!token) return null;
  const [payloadPart, signaturePart] = token.split(".");
  if (!payloadPart || !signaturePart) return null;
  try {
    const payload = new TextDecoder().decode(fromB64(payloadPart));
    const [userId, expiryText] = payload.split(".");
    const expiry = Number(expiryText);
    if (!userId || !Number.isInteger(expiry) || expiry <= now()) return null;
    if (!equal(fromB64(signaturePart), await hmac(secret, payload))) return null;
    return userId;
  } catch { return null; }
}
function cookieHeader(token: string, secure: boolean) {
  return `bms_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure ? "; Secure" : ""}`;
}
function readCookie(request: Request, name: string) {
  return (request.headers.get("cookie") ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
}
function googleFlowCookie(state: string, value: string, secure: boolean, maxAge = 600) {
  return `bms_google_oauth_${state}=${value}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
function redirectWithCookies(location: string, cookies: string[]) {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}
function appOrigin(request: Request, env: Env) {
  try {
    const origin = env.PUBLIC_SITE_URL ? new URL(env.PUBLIC_SITE_URL).origin : new URL(request.url).origin;
    if (env.PUBLIC_SITE_URL && !origin.startsWith("https://")) return null;
    return origin;
  } catch { return null; }
}
function safeReturnPath(value: string | null, origin: string) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/account";
  try {
    const target = new URL(value, origin);
    if (target.origin !== origin || target.pathname.startsWith("/api/")) return "/account";
    return `${target.pathname}${target.search}${target.hash}`;
  } catch { return "/account"; }
}
function signInResultPath(path: string, code: string, origin: string) {
  const target = new URL(path, origin);
  target.searchParams.set("signin", code);
  return `${target.pathname}${target.search}${target.hash}`;
}
function requestIsSameSite(request: Request) {
  const origin = request.headers.get("origin");
  try { if (origin && new URL(origin).origin !== new URL(request.url).origin) return false; }
  catch { return false; }
  return request.headers.get("sec-fetch-site") !== "cross-site";
}
async function bodyJson<T>(request: { headers: Headers; text(): Promise<string> }): Promise<T | null> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 16_384) return null;
  try {
    const raw = await request.text();
    if (enc.encode(raw).byteLength > 16_384) return null;
    return JSON.parse(raw) as T;
  } catch { return null; }
}
function errorMessage(error: unknown) { return error instanceof Error ? error.message : "unknown_error"; }
function getDb(env: Env) { return env.DB; }

export async function handleApi(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/api/")) return null;
  if (request.method !== "GET" && path !== "/api/webhooks/razorpay" && !requestIsSameSite(request)) return fail("This request could not be verified.", 403, "origin_check_failed");
  const db = getDb(env);

  if (path === "/api/health" && request.method === "GET") {
    return reply({ status: db ? "ready" : "degraded", capabilities: { catalog: Boolean(db), google_sign_in: Boolean(db && env.SESSION_SECRET && env.SESSION_SECRET.length >= 32 && env.OTP_PEPPER && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), email_confirmations: Boolean(env.RESEND_API_KEY && env.RESEND_FROM), payments: Boolean(db && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET) } }, db ? 200 : 503);
  }
  if (path === "/api/auth/google/status" && request.method === "GET") {
    return reply({ enabled: Boolean(db && env.SESSION_SECRET && env.SESSION_SECRET.length >= 32 && env.OTP_PEPPER && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });
  }
  if (path === "/api/auth/google/start" && request.method === "GET") return startGoogleSignIn(request, env);
  if (!db) return unavailable();

  if (path === "/api/admin/events" && request.method === "POST") return createEvent(request, env, db);
  if (path === "/api/admin/channels" && request.method === "POST") return createChannel(request, env, db);
  const listingAdminMatch = path.match(/^\/api\/admin\/channels\/([^/]+)\/listings$/);
  if (listingAdminMatch && request.method === "POST") return createChannelListing(request, env, db, decodeURIComponent(listingAdminMatch[1]));
  if (path === "/api/admin/venue-devices" && request.method === "POST") return createVenueDevice(request, env, db);
  const refundRetryMatch = path.match(/^\/api\/admin\/refunds\/([^/]+)\/retry$/);
  if (refundRetryMatch && request.method === "POST") return retryRazorpayRefund(request, env, db, decodeURIComponent(refundRetryMatch[1]));

  if (path === "/api/v1/events" && request.method === "GET") return partnerEvents(request, env, db);
  const partnerSeatsMatch = path.match(/^\/api\/v1\/events\/([^/]+)\/seats$/);
  if (partnerSeatsMatch && request.method === "GET") return partnerSeats(request, env, db, decodeURIComponent(partnerSeatsMatch[1]));
  const partnerQueueMatch = path.match(/^\/api\/v1\/events\/([^/]+)\/queue$/);
  if (partnerQueueMatch && (request.method === "GET" || request.method === "POST")) return partnerQueue(request, env, db, decodeURIComponent(partnerQueueMatch[1]), request.method === "POST");
  if (path === "/api/v1/holds" && request.method === "POST") return partnerCreateHold(request, env, db);
  const partnerConfirmMatch = path.match(/^\/api\/v1\/holds\/([^/]+)\/confirm$/);
  if (partnerConfirmMatch && request.method === "POST") return confirmPartnerHold(request, env, db, decodeURIComponent(partnerConfirmMatch[1]));
  const partnerReleaseMatch = path.match(/^\/api\/v1\/holds\/([^/]+)$/);
  if (partnerReleaseMatch && request.method === "DELETE") return partnerReleaseHold(request, env, db, decodeURIComponent(partnerReleaseMatch[1]));

  if (path === "/api/events" && request.method === "GET") {
    const city = url.searchParams.get("city")?.trim();
    const query = `SELECT e.id,e.slug,e.title,e.category,e.poster_url,e.venue_name,e.city,e.starts_at,e.currency,e.status,e.preview_only,e.test_only,
      (SELECT min(s.price_minor) FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id AND (c.status='booked' OR (c.status='held' AND c.expires_at>unixepoch())) WHERE s.event_id=e.id AND c.seat_id IS NULL) AS min_price_minor,
      (SELECT count(*) FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id AND (c.status='booked' OR (c.status='held' AND c.expires_at>unixepoch())) WHERE s.event_id=e.id AND c.seat_id IS NULL) AS available_count
      FROM events e WHERE e.status IN ('on_sale','sold_out') AND e.starts_at > unixepoch()
      AND (e.sales_open_at IS NULL OR e.sales_open_at <= unixepoch())
      AND (e.sales_close_at IS NULL OR e.sales_close_at > unixepoch())
      AND (? IS NULL OR lower(e.city)=lower(?)) ORDER BY e.starts_at LIMIT 100`;
    try {
      const result = await db.prepare(query).bind(city || null, city || null).all();
      return reply({ events: result.results }, 200, { "cache-control": "public, max-age=0, s-maxage=2, stale-while-revalidate=3" });
    } catch { return unavailable(); }
  }

  const queueMatch = path.match(/^\/api\/events\/([^/]+)\/queue$/);
  if (queueMatch && (request.method === "GET" || request.method === "POST")) return queueStatus(request, env, db, decodeURIComponent(queueMatch[1]), request.method === "POST");

  const showMatch = path.match(/^\/api\/events\/([^/]+)$/);
  if (showMatch && request.method === "GET") {
    try {
      const event = await db.prepare(`SELECT e.id,e.slug,e.title,e.description,e.category,e.poster_url,e.venue_name,e.venue_address,e.city,e.starts_at,e.ends_at,e.doors_at,e.cancellation_policy,e.currency,e.status,e.preview_only,e.test_only,e.seat_map_version,e.max_seats_per_user,e.hold_seconds,e.queue_enabled,e.service_fee_bps,e.gst_bps,
      (SELECT min(s.price_minor) FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id AND (c.status='booked' OR (c.status='held' AND c.expires_at>unixepoch())) WHERE s.event_id=e.id AND c.seat_id IS NULL) AS min_price_minor,
      (SELECT count(*) FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id AND (c.status='booked' OR (c.status='held' AND c.expires_at>unixepoch())) WHERE s.event_id=e.id AND c.seat_id IS NULL) AS available_count
        FROM events e WHERE e.slug=? AND e.status IN ('on_sale','sold_out') AND e.starts_at>unixepoch()`).bind(decodeURIComponent(showMatch[1])).first();
      if (!event) return fail("This show is no longer available.", 404, "event_not_found");
      return reply({ event }, 200, { "cache-control": "public, max-age=0, s-maxage=5, stale-while-revalidate=10" });
    } catch { return unavailable(); }
  }

  const seatsMatch = path.match(/^\/api\/events\/([^/]+)\/seats$/);
  if (seatsMatch && request.method === "GET") {
    try {
      const event = await db.prepare("SELECT id FROM events WHERE slug=? AND status IN ('on_sale','sold_out')").bind(decodeURIComponent(seatsMatch[1])).first<{ id: string }>();
      if (!event) return fail("This show is no longer available.", 404, "event_not_found");
      const results = await db.prepare(`SELECT s.id,s.section_name,s.row_label,s.seat_number,s.price_minor,s.currency,s.x,s.y,s.z,s.accessible,s.seat_type,
        CASE WHEN c.status='booked' THEN 'sold' WHEN c.status='held' AND c.expires_at>unixepoch() THEN 'held' ELSE 'available' END AS status
        FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id WHERE s.event_id=? ORDER BY s.section_name,s.row_label,s.seat_number`).bind(event.id).all();
      return reply({ seats: results.results }, 200, { "cache-control": "public, max-age=0, s-maxage=1, stale-while-revalidate=2" });
    } catch { return unavailable(); }
  }

  if (path === "/api/auth/google/callback" && request.method === "GET") return finishGoogleSignIn(request, env, db);
  if (path === "/api/auth/sign-out" && request.method === "POST") return reply({ ok: true }, 200, { "set-cookie": `bms_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${new URL(request.url).protocol === "https:" ? "; Secure" : ""}` });
  if (path === "/api/account" && request.method === "GET") {
    const userId = await sessionUser(request, env.SESSION_SECRET);
    if (!userId) return fail("Sign in to continue.", 401, "authentication_required");
    try {
      const customer = await db.prepare("SELECT id,email FROM customers WHERE id=? AND status='active'").bind(userId).first();
      return customer ? reply({ customer }) : fail("Sign in to continue.", 401, "authentication_required");
    } catch { return unavailable(); }
  }
  if (path === "/api/tickets" && request.method === "GET") return listTickets(request, env, db);
  if (path === "/api/holds" && request.method === "POST") return createHold(request, env, db);
  if (path === "/api/holds/active" && request.method === "GET") return activeHold(request, env, db, url.searchParams.get("event_id") ?? "");
  const holdMatch = path.match(/^\/api\/holds\/([^/]+)$/);
  if (holdMatch && request.method === "GET") return getHold(request, env, db, decodeURIComponent(holdMatch[1]));
  if (holdMatch && request.method === "DELETE") return releaseHold(request, env, db, decodeURIComponent(holdMatch[1]));
  if (path === "/api/payments/razorpay/order" && request.method === "POST") return createRazorpayOrder(request, env, db);
  if (path === "/api/payments/razorpay/verify" && request.method === "POST") return verifyRazorpayPayment(request, env, db);
  if (path === "/api/webhooks/razorpay" && request.method === "POST") return razorpayWebhook(request, env, db);
  if (path === "/api/v1/check-in" && request.method === "POST") return checkIn(request, env, db);
  return fail("That address does not exist.", 404, "not_found");
}

type BookingIdentity = { customerId: string; channelId: string; admissionToken?: string };

async function queueStatus(request: Request, env: Env, db: D1, slug: string, join: boolean, identity?: BookingIdentity) {
  const customerId = identity?.customerId ?? await sessionUser(request, env.SESSION_SECRET);
  const channelId = identity?.channelId ?? "bookmyseat";
  if (!customerId) return fail("Sign in to join the line.", 401, "authentication_required");
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return fail("Queue access is not configured yet.", 503, "queue_not_configured");
  try {
    const event = await db.prepare("SELECT id,preview_only,test_only,queue_enabled,concurrent_checkout_limit,hold_seconds,status FROM events WHERE slug=?").bind(slug).first<{ id: string; preview_only: number; test_only: number; queue_enabled: number; concurrent_checkout_limit: number; hold_seconds: number; status: string }>();
    if (event?.preview_only) return fail("This sample show is for browsing only.", 409, "preview_only");
    if (event?.test_only && (channelId !== "bookmyseat" || !env.RAZORPAY_KEY_ID?.startsWith("rzp_test_"))) return fail("This test show is only available through BookMySeat test checkout.", 409, "test_only");
    if (!event || event.status !== "on_sale") return fail("Tickets aren't available for this show right now.", 409, "sales_closed");
    if (channelId !== "bookmyseat") {
      const listed = await db.prepare("SELECT 1 AS ok FROM channel_listings WHERE channel_id=? AND event_id=? AND status='active'").bind(channelId, event.id).first();
      if (!listed) return fail("That show isn't listed for this channel.", 404, "event_not_found");
    }
    if (!event.queue_enabled) return reply({ state: "admitted", admission_token: null, poll_after_seconds: 0 });
    if (request.method === "GET") {
      const bucket = Math.floor(now() / 5);
      await db.prepare("INSERT INTO auth_rate_limits(scope_key,bucket,count) VALUES(?,?,1) ON CONFLICT(scope_key,bucket) DO UPDATE SET count=count+1").bind(`queue-poll:${customerId}`, bucket).run();
      const rate = await db.prepare("SELECT count FROM auth_rate_limits WHERE scope_key=? AND bucket=?").bind(`queue-poll:${customerId}`, bucket).first<{ count: number }>();
      if ((rate?.count ?? 0) > 2) return fail("Check again in a few seconds.", 429, "poll_too_frequent");
    }
    if (join) {
      await db.prepare(`INSERT INTO queue_entries(event_id,customer_id,channel_id,status) VALUES(?,?,?,'waiting')
        ON CONFLICT(event_id,customer_id,channel_id) DO UPDATE SET
        id=CASE WHEN queue_entries.status='left' OR (queue_entries.status='admitted' AND queue_entries.admitted_until<=unixepoch()) OR (queue_entries.status='checked_out' AND NOT EXISTS(SELECT 1 FROM holds h WHERE h.event_id=queue_entries.event_id AND h.customer_id=queue_entries.customer_id AND h.channel_id=queue_entries.channel_id AND h.status='active' AND h.expires_at>unixepoch())) THEN (SELECT coalesce(max(id),0)+1 FROM queue_entries) ELSE queue_entries.id END,
        status=CASE WHEN queue_entries.status='left' OR (queue_entries.status='admitted' AND queue_entries.admitted_until<=unixepoch()) OR (queue_entries.status='checked_out' AND NOT EXISTS(SELECT 1 FROM holds h WHERE h.event_id=queue_entries.event_id AND h.customer_id=queue_entries.customer_id AND h.channel_id=queue_entries.channel_id AND h.status='active' AND h.expires_at>unixepoch())) THEN 'waiting' ELSE queue_entries.status END,
        admitted_until=CASE WHEN queue_entries.status='left' OR (queue_entries.status='admitted' AND queue_entries.admitted_until<=unixepoch()) OR (queue_entries.status='checked_out' AND NOT EXISTS(SELECT 1 FROM holds h WHERE h.event_id=queue_entries.event_id AND h.customer_id=queue_entries.customer_id AND h.channel_id=queue_entries.channel_id AND h.status='active' AND h.expires_at>unixepoch())) THEN NULL ELSE queue_entries.admitted_until END,
        updated_at=unixepoch()`).bind(event.id, customerId, channelId).run();
    }
    await db.batch([
      db.prepare("UPDATE queue_entries SET status='waiting',admitted_until=NULL,updated_at=unixepoch() WHERE event_id=? AND status='admitted' AND admitted_until<=unixepoch()").bind(event.id),
      db.prepare(`UPDATE queue_entries SET status='admitted',admitted_until=?,updated_at=unixepoch() WHERE id IN (
        SELECT id FROM (
          SELECT q.id,row_number() OVER(PARTITION BY q.channel_id ORDER BY q.id) AS fair_rank
          FROM queue_entries q WHERE q.event_id=? AND q.status='waiting'
        ) ranked ORDER BY fair_rank,id LIMIT max(0,(
          SELECT e.concurrent_checkout_limit
            -(SELECT count(*) FROM queue_entries active WHERE active.event_id=e.id AND active.status='admitted' AND active.admitted_until>unixepoch())
            -(SELECT count(*) FROM holds h WHERE h.event_id=e.id AND h.status='active' AND h.expires_at>unixepoch())
          FROM events e WHERE e.id=?
        ))
      ) AND status='waiting'`).bind(now() + event.hold_seconds, event.id, event.id),
    ]);
    const entry = await db.prepare("SELECT id,status,admitted_until FROM queue_entries WHERE event_id=? AND customer_id=? AND channel_id=?").bind(event.id, customerId, channelId).first<{ id: number; status: string; admitted_until: number | null }>();
    if (!entry) return reply({ state: "not_joined", poll_after_seconds: 5 });
    if (entry.status === "admitted" && entry.admitted_until && entry.admitted_until > now()) {
      const token = await digest(env.SESSION_SECRET, `${event.id}.${customerId}.${entry.id}.${entry.admitted_until}`);
      return reply({ state: "admitted", admission_token: token, admitted_until: entry.admitted_until, poll_after_seconds: 0 });
    }
    if (entry.status === "checked_out") {
      const hold = await db.prepare("SELECT 1 AS active FROM holds WHERE event_id=? AND customer_id=? AND channel_id=? AND status='active' AND expires_at>unixepoch() LIMIT 1").bind(event.id, customerId, channelId).first();
      return reply({ state: hold ? "checked_out" : "not_joined", poll_after_seconds: 0 });
    }
    if (entry.status === "left") return reply({ state: "not_joined", poll_after_seconds: 5 });
    const ahead = await db.prepare("SELECT count(*) AS count FROM queue_entries WHERE event_id=? AND status='waiting' AND id<?").bind(event.id, entry.id).first<{ count: number }>();
    return reply({ state: "waiting", people_ahead: ahead?.count ?? 0, poll_after_seconds: 5 });
  } catch { return unavailable(); }
}

function secretEquals(left: string, right: string) { return equal(enc.encode(left), enc.encode(right)); }
function randomToken() { const bytes = new Uint8Array(32); crypto.getRandomValues(bytes); return b64(bytes); }
async function adminAuthorized(request: Request, env: Env) {
  if (!env.ADMIN_API_KEY || env.ADMIN_API_KEY.length < 32) return null;
  const value = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  return value && secretEquals(value, env.ADMIN_API_KEY);
}
async function partnerCredential(request: Request, env: Env, db: D1, scope: string) {
  if (!env.PARTNER_KEY_PEPPER || env.PARTNER_KEY_PEPPER.length < 32) return { error: fail("Partner API access is not configured.", 503, "partner_api_not_configured") };
  const value = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  if (!value || value.length > 256) return { error: fail("Partner access is required.", 401, "partner_auth_required") };
  try {
    const key = await digest(env.PARTNER_KEY_PEPPER, value);
    const credential = await db.prepare(`SELECT c.id,c.channel_id,c.scopes FROM partner_credentials c JOIN partner_channels p ON p.id=c.channel_id
      WHERE c.credential_digest=? AND c.status='active' AND p.status='active' AND (c.expires_at IS NULL OR c.expires_at>unixepoch())`).bind(key).first<{ id: string; channel_id: string; scopes: string }>();
    if (!credential) return { error: fail("Partner credentials are invalid or revoked.", 401, "partner_auth_invalid") };
    let scopes: string[] = [];
    try { scopes = JSON.parse(credential.scopes) as string[]; } catch { /* invalid stored scope */ }
    if (!scopes.includes(scope)) return { error: fail("This API key does not have access to that operation.", 403, "partner_scope_missing") };
    return { credential };
  } catch { return { error: unavailable() }; }
}

async function adminBody<T>(request: Request): Promise<T | null> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 2_000_000) return null;
  try {
    const raw = await request.text();
    if (raw.length > 2_000_000) return null;
    return JSON.parse(raw) as T;
  } catch { return null; }
}
function timeSeconds(value: string | number | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.floor(value > 1_000_000_000_000 ? value / 1000 : value);
  if (typeof value === "string") { const parsed = Date.parse(value); return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null; }
  return null;
}

type PublishSeat = { id: string; section_name: string; row_label: string; seat_number: number; price_minor: number; currency?: string; x: number; y: number; z?: number; accessible?: boolean; seat_type?: string };
type PublishEvent = { organizer: { id: string; name: string }; event: { slug: string; title: string; description?: string; category?: string; poster_url?: string; venue_name: string; venue_address?: string; city: string; starts_at: string | number; ends_at?: string | number; doors_at?: string | number; sales_open_at?: string | number; sales_close_at?: string | number; cancellation_policy?: string; currency?: string; service_fee_bps?: number; gst_bps?: number; hold_seconds?: number; queue_enabled?: boolean; concurrent_checkout_limit?: number; inventory_mode?: "central" | "allocated" | "listing_only" }; seats: PublishSeat[]; publish?: boolean };

async function createEvent(request: Request, env: Env, db: D1) {
  if (!await adminAuthorized(request, env)) return fail(env.ADMIN_API_KEY ? "Operator access is invalid." : "Event publishing is not configured yet.", env.ADMIN_API_KEY ? 401 : 503, "operator_auth_required");
  const data = await adminBody<PublishEvent>(request);
  const idempotencyKey = request.headers.get("idempotency-key") ?? "";
  if (!data || idempotencyKey.length < 8 || idempotencyKey.length > 128) return fail("Send a complete event and an Idempotency-Key header.");
  const event = data.event;
  const organizer = data.organizer;
  if (!event || !organizer || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(organizer.id) || !organizer.name?.trim() || organizer.name.length > 120) return fail("Organizer details are incomplete.");
  if (!event.slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.slug) || event.slug.length > 120 || !event.title?.trim() || event.title.length > 180 || !event.venue_name?.trim() || event.venue_name.length > 180 || !event.city?.trim() || event.city.length > 100) return fail("Show name, URL, venue and city are required.");
  if ((event.description?.length ?? 0) > 4000 || (event.venue_address?.length ?? 0) > 500 || (event.category?.length ?? 0) > 80 || (event.cancellation_policy?.length ?? 0) > 4000) return fail("One of the event details is too long.");
  if (event.poster_url) { try { const poster = new URL(event.poster_url); if (poster.protocol !== "https:" || poster.username || poster.password) return fail("Poster images must use a secure HTTPS URL."); } catch { return fail("Poster URL is not valid."); } }
  const startsAt = timeSeconds(event.starts_at ?? "");
  const endsAt = event.ends_at === undefined ? null : timeSeconds(event.ends_at);
  const doorsAt = timeSeconds(event.doors_at);
  const salesOpen = timeSeconds(event.sales_open_at);
  const salesClose = timeSeconds(event.sales_close_at);
  if (!startsAt || startsAt <= now() || (event.ends_at !== undefined && (!endsAt || endsAt <= startsAt)) || (doorsAt && doorsAt > startsAt) || (salesOpen && salesClose && salesOpen >= salesClose) || (salesClose && salesClose > startsAt)) return fail("Check the show, doors and ticket-sale times.");
  if (data.publish && !event.cancellation_policy?.trim()) return fail("Add the organizer’s cancellation and refund policy before putting tickets on sale.");
  const currency = (event.currency ?? "INR").toUpperCase();
  const mode = event.inventory_mode ?? "central";
  if (!/^[A-Z]{3}$/.test(currency) || !["central", "allocated", "listing_only"].includes(mode)) return fail("Currency or inventory mode isn't valid.");
  if (!Array.isArray(data.seats) || data.seats.length < 1 || data.seats.length > 10_000 || (data.publish && mode === "listing_only")) return fail("Add bookable seats before publishing this show.");
  const seatIds = new Set<string>(); const coordinates = new Set<string>();
  for (const seat of data.seats) {
    const coordinate = `${seat.x}:${seat.y}`;
    if (!seat || !/^[a-zA-Z0-9:_-]{1,96}$/.test(seat.id) || seatIds.has(seat.id) || !seat.section_name?.trim() || seat.section_name.length > 80 || !seat.row_label?.trim() || seat.row_label.length > 24 || !Number.isInteger(seat.seat_number) || seat.seat_number < 1 || seat.seat_number > 10_000 || !Number.isInteger(seat.price_minor) || seat.price_minor < 0 || seat.price_minor > 1_000_000_000 || (seat.currency && seat.currency.toUpperCase() !== currency) || !Number.isFinite(seat.x) || !Number.isFinite(seat.y) || Math.abs(seat.x) > 100 || Math.abs(seat.y) > 100 || coordinates.has(coordinate) || !["standard", "companion", "wheelchair", "standing"].includes(seat.seat_type ?? "standard")) return fail("The seat map has an invalid or duplicate seat. Check seat IDs, prices and positions.");
    seatIds.add(seat.id); coordinates.add(coordinate);
  }
  const feeBps = event.service_fee_bps ?? 0; const gstBps = event.gst_bps ?? 0; const holdSeconds = event.hold_seconds ?? 300; const maxActive = event.concurrent_checkout_limit ?? 500;
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 2000 || !Number.isInteger(gstBps) || gstBps < 0 || gstBps > 3000 || !Number.isInteger(holdSeconds) || holdSeconds < 60 || holdSeconds > 900 || !Number.isInteger(maxActive) || maxActive < 1 || maxActive > 10000) return fail("Fee, hold or admission settings are outside the allowed range.");
  const publishStatus = data.publish ? "on_sale" : "draft";
  const digestValue = await digest(env.ADMIN_API_KEY!, JSON.stringify(data));
  const existingRequest = await db.prepare("SELECT request_digest,resource_id FROM admin_idempotency WHERE idempotency_key=?").bind(idempotencyKey).first<{ request_digest: string; resource_id: string }>();
  if (existingRequest) {
    if (existingRequest.request_digest !== digestValue) return fail("This Idempotency-Key was used for a different event.", 409, "idempotency_conflict");
    return reply({ event_id: existingRequest.resource_id, slug: event.slug, status: publishStatus, replayed: true });
  }
  const eventId = id(); const poolId = id();
  const seatsJson = JSON.stringify(data.seats.map((seat) => ({ ...seat, currency, accessible: seat.accessible ? 1 : 0, z: seat.z ?? 0, seat_type: seat.seat_type ?? "standard" })));
  try {
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO partner_channels(id,name,status) VALUES('bookmyseat','BookMySeat','active')"),
      db.prepare("INSERT INTO organizers(id,name,status) VALUES(?,?,'active') ON CONFLICT(id) DO UPDATE SET name=excluded.name,status='active'").bind(organizer.id, organizer.name.trim()),
      db.prepare(`INSERT INTO events(id,organizer_id,slug,title,description,category,poster_url,venue_name,venue_address,city,starts_at,ends_at,doors_at,sales_open_at,sales_close_at,cancellation_policy,currency,status,inventory_mode,max_seats_per_user,service_fee_bps,gst_bps,hold_seconds,queue_enabled,concurrent_checkout_limit)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(eventId, organizer.id, event.slug, event.title.trim(), event.description?.trim() ?? "", event.category?.trim() ?? null, event.poster_url ?? null, event.venue_name.trim(), event.venue_address?.trim() ?? "", event.city.trim(), startsAt, endsAt, doorsAt, salesOpen, salesClose, event.cancellation_policy?.trim() ?? "", currency, publishStatus, mode, 1, feeBps, gstBps, holdSeconds, event.queue_enabled ? 1 : 0, maxActive),
      db.prepare("INSERT INTO inventory_pools(id,event_id,seat_map_version,authority,status) VALUES(?,?,1,'bookmyseat-central','active')").bind(poolId, eventId),
      db.prepare(`INSERT INTO seats(id,event_id,section_name,row_label,seat_number,price_minor,currency,x,y,z,accessible,seat_type)
        SELECT json_extract(value,'$.id'),?,json_extract(value,'$.section_name'),json_extract(value,'$.row_label'),json_extract(value,'$.seat_number'),json_extract(value,'$.price_minor'),json_extract(value,'$.currency'),json_extract(value,'$.x'),json_extract(value,'$.y'),json_extract(value,'$.z'),json_extract(value,'$.accessible'),json_extract(value,'$.seat_type') FROM json_each(?)`).bind(eventId, seatsJson),
      db.prepare("INSERT INTO event_queue_settings(event_id,enabled,concurrent_limit,admission_seconds,poll_after_seconds) VALUES(?,?,?,?,5)").bind(eventId, event.queue_enabled ? 1 : 0, maxActive, holdSeconds),
      db.prepare("INSERT INTO admin_idempotency(idempotency_key,request_digest,resource_type,resource_id) VALUES(?,?,'event',?)").bind(idempotencyKey, digestValue, eventId),
      ...(data.publish ? [db.prepare("INSERT INTO outbox_events(event_id,aggregate_type,aggregate_id,event_type,payload) VALUES(?,?,?,?,?)").bind(eventId, "event", eventId, "event.published", JSON.stringify({ event_id: eventId, slug: event.slug, seats: data.seats.length }))] : []),
    ]);
    return reply({ event_id: eventId, slug: event.slug, status: publishStatus, seat_count: data.seats.length }, 201);
  } catch (error) {
    const prior = await db.prepare("SELECT request_digest,resource_id FROM admin_idempotency WHERE idempotency_key=?").bind(idempotencyKey).first<{ request_digest: string; resource_id: string }>();
    if (prior?.request_digest === digestValue) return reply({ event_id: prior.resource_id, slug: event.slug, status: publishStatus, replayed: true });
    if (errorMessage(error).includes("UNIQUE constraint failed: events.slug")) return fail("That show URL is already in use.", 409, "slug_in_use");
    return unavailable();
  }
}

async function createChannel(request: Request, env: Env, db: D1) {
  if (!await adminAuthorized(request, env)) return fail(env.ADMIN_API_KEY ? "Operator access is invalid." : "Partner provisioning is not configured yet.", env.ADMIN_API_KEY ? 401 : 503, "operator_auth_required");
  if (!env.PARTNER_KEY_PEPPER || env.PARTNER_KEY_PEPPER.length < 32) return fail("Partner key signing is not configured.", 503, "partner_api_not_configured");
  const data = await bodyJson<{ id?: string; name?: string; scopes?: string[] }>(request);
  const channelId = data?.id?.trim().toLowerCase();
  if (!channelId || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(channelId) || !data?.name?.trim() || data.name.length > 120) return fail("Enter a channel name and ID.");
  const allowed = new Set(["catalog:read", "inventory:read", "inventory:write", "hold:confirm"]);
  const scopes = [...new Set(data.scopes ?? ["catalog:read", "inventory:read", "inventory:write", "hold:confirm"] )];
  if (!scopes.length || scopes.some((scope) => !allowed.has(scope))) return fail("One or more requested permissions aren't supported.");
  const plaintext = `bms_live_${randomToken()}`;
  try {
    await db.batch([
      db.prepare("INSERT INTO partner_channels(id,name,status) VALUES(?,?,'active')").bind(channelId, data.name.trim()),
      db.prepare("INSERT INTO partner_credentials(id,channel_id,credential_digest,scopes,status) VALUES(?,?,?,?, 'active')").bind(id(), channelId, await digest(env.PARTNER_KEY_PEPPER, plaintext), JSON.stringify(scopes)),
    ]);
    return reply({ channel_id: channelId, api_key: plaintext, scopes, message: "Save this key now. It cannot be retrieved again." }, 201);
  } catch (error) { return errorMessage(error).includes("UNIQUE constraint failed") ? fail("That channel ID already exists.", 409, "channel_exists") : unavailable(); }
}

async function createChannelListing(request: Request, env: Env, db: D1, channelId: string) {
  if (!await adminAuthorized(request, env)) return fail(env.ADMIN_API_KEY ? "Operator access is invalid." : "Partner provisioning is not configured yet.", env.ADMIN_API_KEY ? 401 : 503, "operator_auth_required");
  const data = await bodyJson<{ event_id?: string; external_listing_ref?: string }>(request);
  if (!data?.event_id || (data.external_listing_ref?.length ?? 0) > 180) return fail("Choose an event and use a listing reference under 180 characters.");
  try {
    const channel = await db.prepare("SELECT id FROM partner_channels WHERE id=? AND status='active'").bind(channelId).first();
    if (!channel) return fail("That channel was not found.", 404, "channel_not_found");
    const pool = await db.prepare("SELECT p.id FROM inventory_pools p JOIN events e ON e.id=p.event_id WHERE e.id=? AND e.status='on_sale' AND e.preview_only=0 AND e.test_only=0 AND e.inventory_mode IN ('central','allocated') AND p.status='active'").bind(data.event_id).first<{ id: string }>();
    if (!pool) return fail("This event has no active, bookable inventory pool.", 409, "inventory_unavailable");
    await db.prepare("INSERT INTO channel_listings(channel_id,event_id,pool_id,external_listing_ref,status) VALUES(?,?,?,?,'active') ON CONFLICT(channel_id,event_id) DO UPDATE SET pool_id=excluded.pool_id,external_listing_ref=excluded.external_listing_ref,status='active'").bind(channelId, data.event_id, pool.id, data.external_listing_ref ?? null).run();
    return reply({ listed: true, channel_id: channelId, event_id: data.event_id, inventory_pool_id: pool.id });
  } catch { return unavailable(); }
}

async function createVenueDevice(request: Request, env: Env, db: D1) {
  if (!await adminAuthorized(request, env)) return fail(env.ADMIN_API_KEY ? "Operator access is invalid." : "Venue device provisioning is not configured yet.", env.ADMIN_API_KEY ? 401 : 503, "operator_auth_required");
  if (!env.PARTNER_KEY_PEPPER || env.PARTNER_KEY_PEPPER.length < 32) return fail("Device credential signing is not configured.", 503, "checkin_not_configured");
  const data = await bodyJson<{ organizer_id?: string; event_id?: string; device_name?: string }>(request);
  if (!data?.organizer_id || !data.device_name?.trim() || data.device_name.length > 120) return fail("Organizer and device name are required.");
  const secret = `bms_venue_${randomToken()}`;
  try {
    const organizer = await db.prepare("SELECT id FROM organizers WHERE id=? AND status='active'").bind(data.organizer_id).first();
    if (!organizer) return fail("That organizer was not found.", 404, "organizer_not_found");
    if (data.event_id) {
      const event = await db.prepare("SELECT id FROM events WHERE id=? AND organizer_id=?").bind(data.event_id, data.organizer_id).first();
      if (!event) return fail("That show does not belong to this organizer.", 404, "event_not_found");
    }
    const deviceId = id();
    await db.prepare("INSERT INTO venue_devices(id,organizer_id,event_id,device_name,credential_digest,status) VALUES(?,?,?,?,?,'active')").bind(deviceId, data.organizer_id, data.event_id ?? null, data.device_name.trim(), await digest(env.PARTNER_KEY_PEPPER, secret)).run();
    return reply({ device_id: deviceId, device_key: secret, message: "Save this key now. It cannot be retrieved again." }, 201);
  } catch { return unavailable(); }
}

async function partnerEvents(request: Request, env: Env, db: D1) {
  const auth = await partnerCredential(request, env, db, "catalog:read");
  if (auth.error) return auth.error;
  try {
    const events = await db.prepare(`SELECT e.id,e.slug,e.title,e.description,e.category,e.poster_url,e.venue_name,e.venue_address,e.city,e.starts_at,e.ends_at,e.doors_at,e.currency,e.seat_map_version,e.queue_enabled,
      (SELECT min(s.price_minor) FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id AND (c.status='booked' OR (c.status='held' AND c.expires_at>unixepoch())) WHERE s.event_id=e.id AND c.seat_id IS NULL) AS min_price_minor,
      (SELECT count(*) FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id AND (c.status='booked' OR (c.status='held' AND c.expires_at>unixepoch())) WHERE s.event_id=e.id AND c.seat_id IS NULL) AS available_count
      FROM channel_listings l JOIN events e ON e.id=l.event_id WHERE l.channel_id=? AND l.status='active' AND e.status='on_sale' AND e.test_only=0
      AND (e.sales_open_at IS NULL OR e.sales_open_at<=unixepoch()) AND (e.sales_close_at IS NULL OR e.sales_close_at>unixepoch()) ORDER BY e.starts_at LIMIT 100`).bind(auth.credential.channel_id).all();
    return reply({ events: events.results });
  } catch { return unavailable(); }
}

async function partnerSeats(request: Request, env: Env, db: D1, eventId: string) {
  const auth = await partnerCredential(request, env, db, "inventory:read");
  if (auth.error) return auth.error;
  try {
    const event = await db.prepare("SELECT e.id,e.seat_map_version FROM channel_listings l JOIN events e ON e.id=l.event_id WHERE l.channel_id=? AND l.status='active' AND e.id=? AND e.status='on_sale' AND e.test_only=0").bind(auth.credential.channel_id, eventId).first<{ id: string; seat_map_version: number }>();
    if (!event) return fail("That event isn't available to this channel.", 404, "event_not_found");
    const seats = await db.prepare(`SELECT s.id,s.section_name,s.row_label,s.seat_number,s.price_minor,s.currency,s.x,s.y,s.z,s.accessible,s.seat_type,
      CASE WHEN c.status='booked' THEN 'sold' WHEN c.status='held' AND c.expires_at>unixepoch() THEN 'held' ELSE 'available' END AS status
      FROM seats s LEFT JOIN seat_claims c ON c.seat_id=s.id WHERE s.event_id=? ORDER BY s.section_name,s.row_label,s.seat_number`).bind(event.id).all();
    return reply({ event_id: event.id, seat_map_version: event.seat_map_version, seats: seats.results });
  } catch { return unavailable(); }
}

async function partnerIdentity(request: Request, env: Env, db: D1, scope: string, bodyRequired: boolean) {
  const auth = await partnerCredential(request, env, db, scope);
  if (auth.error) return { error: auth.error };
  const data = bodyRequired ? await bodyJson<{ customer_ref?: string; admission_token?: string }>(request.clone()) : null;
  const reference = bodyRequired ? data?.customer_ref : new URL(request.url).searchParams.get("customer_ref");
  if (!reference || reference.length > 200) return { error: fail("A stable customer reference is required.", 400, "customer_ref_required") };
  if (!env.PARTNER_KEY_PEPPER) return { error: fail("Partner identity hashing is not configured.", 503, "partner_api_not_configured") };
  const customerId = `partner_${await digest(env.PARTNER_KEY_PEPPER, `${auth.credential.channel_id}:${reference}`)}`;
  return { credential: auth.credential, customerId, admissionToken: data?.admission_token };
}

async function partnerQueue(request: Request, env: Env, db: D1, eventSlug: string, join: boolean) {
  const identity = await partnerIdentity(request, env, db, "inventory:read", join);
  if (identity.error) return identity.error;
  return queueStatus(request, env, db, eventSlug, join, { customerId: identity.customerId, channelId: identity.credential.channel_id });
}

async function partnerCreateHold(request: Request, env: Env, db: D1) {
  const identity = await partnerIdentity(request, env, db, "inventory:write", true);
  if (identity.error) return identity.error;
  return createHold(request, env, db, { customerId: identity.customerId, channelId: identity.credential.channel_id, admissionToken: identity.admissionToken });
}

async function confirmPartnerHold(request: Request, env: Env, db: D1, holdId: string) {
  const auth = await partnerCredential(request, env, db, "hold:confirm");
  if (auth.error) return auth.error;
  const data = await bodyJson<{ payment_reference?: string; amount_minor?: number; currency?: string; status?: string }>(request);
  if (!data?.payment_reference || data.payment_reference.length > 160 || !Number.isInteger(data.amount_minor) || !data.currency || !/^[A-Z]{3}$/.test(data.currency) || data.status !== "captured") return fail("Send the provider's captured payment reference, amount and currency.");
  if (!env.TICKET_SIGNING_SECRET || env.TICKET_SIGNING_SECRET.length < 32) return fail("Ticket issuing isn't configured yet.", 503, "tickets_not_configured");
  try {
    const hold = await db.prepare("SELECT id,event_id,customer_id,channel_id,status,expires_at,currency,total_minor FROM holds WHERE id=? AND channel_id=?").bind(holdId, auth.credential.channel_id).first<{ id: string; event_id: string; customer_id: string; channel_id: string; status: string; expires_at: number; currency: string; total_minor: number }>();
    if (!hold) return fail("That hold wasn't found for this channel.", 404, "hold_not_found");
    const existing = await db.prepare("SELECT id FROM bookings WHERE hold_id=?").bind(hold.id).first<{ id: string }>();
    if (existing) return partnerBookingTickets(db, env, existing.id, auth.credential.channel_id);
    const paymentReference = `partner:${auth.credential.channel_id}:${data.payment_reference}`;
    if (data.amount_minor !== hold.total_minor || data.currency !== hold.currency) {
      await db.prepare("INSERT OR IGNORE INTO refund_jobs(id,gateway_payment_id,amount_minor,reason,status) VALUES(?,?,?,'partner_payment_amount_mismatch','manual_review')").bind(id(), paymentReference, data.amount_minor).run();
      return fail("Payment doesn't match this hold. Refund the captured payment and contact support.", 409, "payment_mismatch");
    }
    const bookingId = id();
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO bookings(id,hold_id,event_id,customer_id,channel_id,status,currency,subtotal_minor,fee_minor,tax_minor,total_minor)
        SELECT ?,h.id,h.event_id,h.customer_id,h.channel_id,'confirmed',h.currency,h.subtotal_minor,h.fee_minor,h.tax_minor,h.total_minor FROM holds h WHERE h.id=? AND h.status='active' AND h.expires_at>unixepoch()`).bind(bookingId, hold.id),
      db.prepare(`INSERT OR IGNORE INTO booking_seats(seat_id,booking_id,unit_price_minor)
        SELECT c.seat_id,b.id,s.price_minor FROM bookings b JOIN seat_claims c ON c.hold_id=b.hold_id JOIN seats s ON s.id=c.seat_id
        WHERE b.hold_id=? AND c.status='held' AND c.expires_at>unixepoch()`).bind(hold.id),
      db.prepare(`INSERT OR IGNORE INTO tickets(id,booking_id,seat_id,valid_until)
        SELECT 'tkt_'||lower(hex(randomblob(16))),b.id,bs.seat_id,coalesce(e.ends_at,e.starts_at)+43200 FROM bookings b JOIN booking_seats bs ON bs.booking_id=b.id JOIN events e ON e.id=b.event_id WHERE b.hold_id=?`).bind(hold.id),
      db.prepare("UPDATE seat_claims SET status=CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=seat_claims.hold_id) THEN 'booked' ELSE 'expired' END,expires_at=NULL,updated_at=unixepoch() WHERE hold_id=? AND status='held'").bind(hold.id),
      db.prepare("UPDATE holds SET status=CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=holds.id) THEN 'paid' ELSE 'payment_review' END,updated_at=unixepoch() WHERE id=? AND status IN ('active','expired','released','payment_review')").bind(hold.id),
      db.prepare(`INSERT OR IGNORE INTO refund_jobs(id,gateway_payment_id,amount_minor,reason,status) SELECT ?,?,?,'partner_payment_after_hold_expired','pending' WHERE NOT EXISTS(SELECT 1 FROM bookings WHERE hold_id=?)`).bind(id(), paymentReference, data.amount_minor, hold.id),
      db.prepare(`INSERT OR IGNORE INTO outbox_events(event_id,aggregate_type,aggregate_id,event_type,payload) SELECT event_id,
        CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=holds.id) THEN 'booking' ELSE 'payment' END,coalesce((SELECT id FROM bookings WHERE hold_id=holds.id),holds.id),
        CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=holds.id) THEN 'booking.confirmed' ELSE 'payment.partner_refund_required' END,json_object('hold_id',holds.id,'channel_id',holds.channel_id,'payment_reference',?) FROM holds WHERE holds.id=?`).bind(data.payment_reference, hold.id),
    ]);
    const booking = await db.prepare("SELECT id FROM bookings WHERE hold_id=?").bind(hold.id).first<{ id: string }>();
    if (!booking) return fail("The hold expired before confirmation. Refund the captured payment; the seats are no longer reserved.", 410, "hold_expired_refund_required");
    return partnerBookingTickets(db, env, booking.id, auth.credential.channel_id);
  } catch { return unavailable(); }
}

async function partnerBookingTickets(db: D1, env: Env, bookingId: string, channelId: string) {
  const booking = await db.prepare("SELECT b.id,b.event_id,b.currency,b.total_minor,e.title,e.starts_at FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.id=? AND b.channel_id=?").bind(bookingId, channelId).first<{ id: string; event_id: string; currency: string; total_minor: number; title: string; starts_at: number }>();
  if (!booking) return fail("That booking wasn't found for this channel.", 404, "booking_not_found");
  const tickets = await db.prepare("SELECT t.id,t.valid_until,s.section_name,s.row_label,s.seat_number FROM tickets t JOIN seats s ON s.id=t.seat_id WHERE t.booking_id=? ORDER BY s.section_name,s.row_label,s.seat_number").bind(bookingId).all<{ id: string; valid_until: number; section_name: string; row_label: string; seat_number: number }>();
  return reply({ confirmed: true, booking: { id: booking.id, event_id: booking.event_id, title: booking.title, starts_at: booking.starts_at, total_minor: booking.total_minor, currency: booking.currency }, tickets: await Promise.all(tickets.results.map(async (ticket) => ({ ticket_id: ticket.id, section: ticket.section_name, row: ticket.row_label, seat: ticket.seat_number, qr_token: await createTicketToken(ticket.id, ticket.valid_until, env.TICKET_SIGNING_SECRET!) }))) });
}

async function startGoogleSignIn(request: Request, env: Env) {
  const origin = appOrigin(request, env);
  if (!origin) return fail("Google sign-in is temporarily unavailable.", 503, "google_sign_in_unavailable");
  const requestUrl = new URL(request.url);
  const returnTo = safeReturnPath(requestUrl.searchParams.get("return_to"), origin);
  const secure = origin.startsWith("https://");
  if (requestUrl.origin !== origin) {
    const canonical = new URL("/api/auth/google/start", origin);
    canonical.searchParams.set("return_to", returnTo);
    return redirectWithCookies(canonical.toString(), []);
  }
  if (!env.DB || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !env.OTP_PEPPER || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    const target = new URL(signInResultPath(returnTo, "google_unavailable", origin), origin).toString();
    return redirectWithCookies(target, []);
  }

  const state = randomToken();
  const verifier = randomToken();
  const challenge = await sha256(verifier);
  const flow = `${state}.${verifier}.${b64(enc.encode(returnTo))}`;
  const callback = new URL("/api/auth/google/callback", origin).toString();
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  authUrl.searchParams.set("redirect_uri", callback);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("prompt", "select_account");
  return redirectWithCookies(authUrl.toString(), [googleFlowCookie(state, flow, secure)]);
}

async function finishGoogleSignIn(request: Request, env: Env, db: D1) {
  const origin = appOrigin(request, env);
  if (!origin) return fail("Google sign-in is temporarily unavailable.", 503, "google_sign_in_unavailable");
  const secure = origin.startsWith("https://");
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const cookieName = /^[A-Za-z0-9_-]{20,64}$/.test(state) ? `bms_google_oauth_${state}` : "";
  const clearCookie = cookieName ? googleFlowCookie(state, "", secure, 0) : "";
  const flowParts = cookieName ? readCookie(request, cookieName).split(".") : [];
  const [expectedState, verifier, returnToken] = flowParts;
  let returnTo = "/account";
  try {
    if (returnToken) returnTo = safeReturnPath(new TextDecoder().decode(fromB64(returnToken)), origin);
  } catch { returnTo = "/account"; }
  if (!expectedState || !verifier || !returnToken || !state || !equal(enc.encode(expectedState), enc.encode(state))) {
    const target = new URL(signInResultPath(returnTo, "invalid_request", origin), origin).toString();
    return redirectWithCookies(target, clearCookie ? [clearCookie] : []);
  }
  if (url.searchParams.has("error") || !url.searchParams.get("code")) {
    const target = new URL(signInResultPath(returnTo, "cancelled", origin), origin).toString();
    return redirectWithCookies(target, clearCookie ? [clearCookie] : []);
  }
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !env.OTP_PEPPER) {
    const target = new URL(signInResultPath(returnTo, "google_unavailable", origin), origin).toString();
    return redirectWithCookies(target, clearCookie ? [clearCookie] : []);
  }

  let stage = "token_exchange";
  try {
    const callback = new URL("/api/auth/google/callback", origin).toString();
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        code: url.searchParams.get("code")!,
        code_verifier: verifier,
        grant_type: "authorization_code",
        redirect_uri: callback,
      }),
    });
    if (!tokenResponse.ok) {
      let errorCode = "unknown";
      try {
        const payload = await tokenResponse.json() as { error?: unknown };
        if (typeof payload.error === "string") errorCode = payload.error;
      } catch { /* Keep the diagnostic limited to status and provider error code. */ }
      console.error("Google OAuth token exchange failed", { status: tokenResponse.status, errorCode });
      throw new Error("Google token exchange failed");
    }
    const token = await tokenResponse.json() as { access_token?: unknown; token_type?: unknown };
    if (typeof token.access_token !== "string" || token.token_type !== "Bearer") throw new Error("Google token response invalid");
    stage = "profile";
    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { authorization: `Bearer ${token.access_token}` },
    });
    if (!profileResponse.ok) {
      console.error("Google OAuth profile request failed", { status: profileResponse.status });
      throw new Error("Google profile request failed");
    }
    const profile = await profileResponse.json() as { sub?: unknown; email?: unknown; email_verified?: unknown };
    const email = typeof profile.email === "string" ? profile.email.trim().toLowerCase() : "";
    if (typeof profile.sub !== "string" || !profile.sub || profile.sub.length > 255 || profile.email_verified !== true || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Google profile is not verified");

    stage = "customer_lookup";
    const emailKey = await digest(env.OTP_PEPPER, email);
    let customer = await db.prepare(`SELECT c.id,c.status,c.email_key FROM customer_identities ci
      JOIN customers c ON c.id=ci.customer_id WHERE ci.provider='google' AND ci.provider_subject=?`)
      .bind(profile.sub).first<{ id: string; status: string; email_key: string }>();
    if (customer && customer.status === "active" && customer.email_key !== emailKey) {
      const refreshed = await db.prepare(`UPDATE customers SET email=?,email_key=?,updated_at=unixepoch()
        WHERE id=? AND NOT EXISTS(SELECT 1 FROM customers WHERE email_key=? AND id<>?) RETURNING id,status,email_key`)
        .bind(email, emailKey, customer.id, emailKey, customer.id)
        .first<{ id: string; status: string; email_key: string }>();
      if (!refreshed) {
        const target = new URL(signInResultPath(returnTo, "account_conflict", origin), origin).toString();
        return redirectWithCookies(target, [clearCookie]);
      }
      customer = refreshed;
    }
    if (!customer) {
      customer = await db.prepare("SELECT id,status,email_key FROM customers WHERE email_key=?").bind(emailKey).first<{ id: string; status: string; email_key: string }>();
      if (!customer) {
        await db.prepare("INSERT OR IGNORE INTO customers(id,email,email_key,status) VALUES(?,?,?,'active')").bind(id(), email, emailKey).run();
        customer = await db.prepare("SELECT id,status,email_key FROM customers WHERE email_key=?").bind(emailKey).first<{ id: string; status: string; email_key: string }>();
      }
      if (customer?.status === "active") {
        await db.prepare(`INSERT OR IGNORE INTO customer_identities(id,customer_id,provider,provider_subject,email_at_link)
          VALUES(?,?,'google',?,?)`).bind(id(), customer.id, profile.sub, email).run();
        const linkedIdentity = await db.prepare("SELECT customer_id FROM customer_identities WHERE provider='google' AND provider_subject=?")
          .bind(profile.sub).first<{ customer_id: string }>();
        if (!linkedIdentity || linkedIdentity.customer_id !== customer.id) {
          const target = new URL(signInResultPath(returnTo, "account_conflict", origin), origin).toString();
          return redirectWithCookies(target, [clearCookie]);
        }
      }
    }
    if (!customer || customer.status !== "active") {
      const target = new URL(signInResultPath(returnTo, "account_unavailable", origin), origin).toString();
      return redirectWithCookies(target, [clearCookie]);
    }
    stage = "session_creation";
    const session = await signSession(customer.id, env.SESSION_SECRET);
    const target = new URL(returnTo, origin).toString();
    return redirectWithCookies(target, [cookieHeader(session, secure), clearCookie]);
  } catch {
    console.error("Google OAuth callback failed", { stage });
    const target = new URL(signInResultPath(returnTo, "google_failed", origin), origin).toString();
    return redirectWithCookies(target, clearCookie ? [clearCookie] : []);
  }
}

async function listTickets(request: Request, env: Env, db: D1) {
  const userId = await sessionUser(request, env.SESSION_SECRET);
  if (!userId) return fail("Sign in to see your tickets.", 401, "authentication_required");
  try {
    const tickets = await db.prepare(`SELECT b.id AS booking_id,b.status AS booking_status,b.currency,b.total_minor,b.created_at,e.slug,e.title,e.venue_name,e.city,e.starts_at,e.ends_at,e.test_only,
      t.id AS ticket_id,t.status AS ticket_status,t.valid_until,s.section_name,s.row_label,s.seat_number
      FROM bookings b JOIN events e ON e.id=b.event_id JOIN tickets t ON t.booking_id=b.id JOIN seats s ON s.id=t.seat_id
      WHERE b.customer_id=? ORDER BY e.starts_at DESC,s.section_name,s.row_label,s.seat_number LIMIT 300`).bind(userId).all<Record<string, unknown> & { ticket_id: string; valid_until: number }>();
    const items = await Promise.all(tickets.results.map(async (ticket) => ({ ...ticket, qr_token: !ticket.test_only && env.TICKET_SIGNING_SECRET ? await createTicketToken(ticket.ticket_id, ticket.valid_until, env.TICKET_SIGNING_SECRET) : null })));
    return reply({ tickets: items, entry_ready: Boolean(env.TICKET_SIGNING_SECRET) });
  } catch { return unavailable(); }
}

async function sendBookingConfirmationEmail(env: Env, db: D1, bookingId: string, origin: string) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) return false;
  try {
    const pending = await db.prepare("SELECT id FROM outbox_events WHERE aggregate_type='booking' AND aggregate_id=? AND event_type='booking.confirmed' AND published_at IS NULL ORDER BY id LIMIT 1").bind(bookingId).first<{ id: number }>();
    if (!pending) return true;
    const booking = await db.prepare(`SELECT b.id,c.email,e.title,e.venue_name,e.city,e.starts_at,e.ends_at
      FROM bookings b JOIN customers c ON c.id=b.customer_id JOIN events e ON e.id=b.event_id
      WHERE b.id=? AND b.channel_id='bookmyseat' AND b.status='confirmed'`).bind(bookingId).first<{ id: string; email: string; title: string; venue_name: string; city: string; starts_at: number; ends_at: number | null }>();
    if (!booking) return false;
    const seats = await db.prepare(`SELECT s.section_name,s.row_label,s.seat_number FROM booking_seats bs JOIN seats s ON s.id=bs.seat_id WHERE bs.booking_id=? ORDER BY s.section_name,s.row_label,s.seat_number`).bind(bookingId).all<{ section_name: string; row_label: string; seat_number: number }>();
    const eventDate = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" }).format(new Date(booking.starts_at * 1000));
    const seatText = seats.results.map((seat) => `${seat.section_name}, row ${seat.row_label}, seat ${seat.seat_number}`).join("\n");
    const safeTitle = booking.title.replace(/[\r\n]+/g, " ").trim();
    const ticketUrl = new URL("/tickets", origin).toString();
    const text = [
      `Your booking for ${safeTitle} is confirmed.`,
      "",
      eventDate,
      `${booking.venue_name}, ${booking.city}`,
      "",
      "Your seats:",
      seatText,
      "",
      `View your tickets: ${ticketUrl}`,
      "Show your QR ticket at the venue. Each ticket can be scanned once.",
    ].join("\n");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json", "Idempotency-Key": `bookmyseat-booking-${bookingId}` },
      body: JSON.stringify({ from: env.RESEND_FROM, to: [booking.email], subject: `Tickets confirmed: ${safeTitle}`, text }),
    });
    if (!response.ok) {
      await db.prepare("UPDATE outbox_events SET attempts=attempts+1 WHERE id=?").bind(pending.id).run();
      return false;
    }
    await db.prepare("UPDATE outbox_events SET published_at=unixepoch(),attempts=attempts+1 WHERE aggregate_type='booking' AND aggregate_id=? AND event_type='booking.confirmed'").bind(bookingId).run();
    return true;
  } catch { return false; }
}

async function createHold(request: Request, env: Env, db: D1, identity?: BookingIdentity) {
  const customerId = identity?.customerId ?? await sessionUser(request, env.SESSION_SECRET);
  const channelId = identity?.channelId ?? "bookmyseat";
  if (!customerId) return fail("Sign in to choose seats.", 401, "authentication_required");
  const data = await bodyJson<{ event_id?: string; seat_ids?: string[]; seat_map_version?: number; idempotency_key?: string }>(request);
  const eventId = data?.event_id;
  const seatIds = Array.isArray(data?.seat_ids) ? [...new Set(data.seat_ids)] : [];
  const key = request.headers.get("idempotency-key") ?? data?.idempotency_key;
  if (!eventId || !key || key.length < 8 || key.length > 128 || seatIds.length < 1 || seatIds.length > 10 || seatIds.some((seat) => typeof seat !== "string" || seat.length > 96)) return fail("Choose between 1 and 10 seats.");
  try {
    const requestDigest = await sha256(JSON.stringify({ event_id: eventId, customer_id: customerId, channel_id: channelId, seat_ids: [...seatIds].sort(), seat_map_version: data.seat_map_version }));
    const old = await db.prepare("SELECT id,status,expires_at,total_minor,currency,request_digest FROM holds WHERE channel_id=? AND idempotency_key=?").bind(channelId, key).first<{ id: string; status: string; expires_at: number; total_minor: number; currency: string; request_digest: string }>();
    if (old) {
      if (old.request_digest !== requestDigest) return fail("This Idempotency-Key was already used for a different seat selection.", 409, "idempotency_conflict");
      const owner = await db.prepare("SELECT customer_id FROM holds WHERE id=?").bind(old.id).first<{ customer_id: string }>();
      if (owner?.customer_id !== customerId) return fail("This booking request has already been used.", 409, "idempotency_conflict");
      if (old.status === "active" && old.expires_at > now()) return reply({ hold: old });
      if (old.status === "paid") {
        const booking = await db.prepare("SELECT id FROM bookings WHERE hold_id=?").bind(old.id).first<{ id: string }>();
        if (booking) return reply({ hold: old, booking, free: old.total_minor === 0, replayed: true }, 200);
      }
      return fail("That seat selection has expired. Choose your seats again.", 410, "hold_expired");
    }
    const event = await db.prepare("SELECT id,status,preview_only,test_only,seat_map_version,max_seats_per_user,hold_seconds,currency,queue_enabled,concurrent_checkout_limit,service_fee_bps,gst_bps,sales_open_at,sales_close_at FROM events WHERE id=?").bind(eventId).first<{ id: string; status: string; preview_only: number; test_only: number; seat_map_version: number; max_seats_per_user: number; hold_seconds: number; currency: string; queue_enabled: number; concurrent_checkout_limit: number; service_fee_bps: number; gst_bps: number; sales_open_at: number | null; sales_close_at: number | null }>();
    if (event?.preview_only) return fail("This sample show is for browsing only; reservations aren't open.", 409, "preview_only");
    if (event?.test_only && (channelId !== "bookmyseat" || !env.RAZORPAY_KEY_ID?.startsWith("rzp_test_"))) return fail("This test show is only available through BookMySeat test checkout.", 409, "test_only");
    if (!event || event.status !== "on_sale" || (event.sales_open_at && event.sales_open_at > now()) || (event.sales_close_at && event.sales_close_at <= now())) return fail("Tickets aren't available for this show right now.", 409, "sales_closed");
    if (channelId !== "bookmyseat") {
      const listed = await db.prepare("SELECT 1 AS ok FROM channel_listings WHERE channel_id=? AND event_id=? AND status='active'").bind(channelId, event.id).first();
      if (!listed) return fail("That show isn't listed for this channel.", 404, "event_not_found");
    }
    if (data.seat_map_version !== event.seat_map_version) return fail("The seat map changed. Refresh it and choose again.", 409, "seat_map_changed");
    if (event.queue_enabled) {
      const queueToken = identity?.admissionToken ?? request.headers.get("x-bookmyseat-admission") ?? "";
      const entry = await db.prepare("SELECT id,admitted_until,status FROM queue_entries WHERE event_id=? AND customer_id=? AND channel_id=?").bind(event.id, customerId, channelId).first<{ id: number; admitted_until: number | null; status: string }>();
      if (!queueToken || !entry || entry.status !== "admitted" || !entry.admitted_until || entry.admitted_until <= now()) return fail("This show is busy. Join the line before choosing seats.", 429, "admission_required");
      const expectedToken = await digest(env.SESSION_SECRET ?? "", `${event.id}.${customerId}.${entry.id}.${entry.admitted_until}`);
      if (!equal(enc.encode(queueToken), enc.encode(expectedToken))) return fail("Your place has expired. Join the line again to continue.", 409, "admission_expired");
    }
    const placeholders = seatIds.map(() => "?").join(",");
    const seats = await db.prepare(`SELECT id,price_minor,currency FROM seats WHERE event_id=? AND id IN (${placeholders})`).bind(event.id, ...seatIds).all<{ id: string; price_minor: number; currency: string }>();
    if (seats.results.length !== seatIds.length || seats.results.some((seat) => seat.currency !== event.currency)) return fail("A seat or price changed. Refresh the seat map and try again.", 409, "seat_map_changed");
    const subtotal = seats.results.reduce((total, seat) => total + seat.price_minor, 0);
    const feeBps = event.service_fee_bps;
    const gstBps = event.gst_bps;
    const fee = Math.floor(subtotal * feeBps / 10000);
    const tax = Math.floor(fee * gstBps / 10000);
    const total = subtotal + fee + tax;
    const holdId = id();
    const expires = now() + event.hold_seconds;
    const statements = [
      db.prepare("UPDATE seat_claims SET status='expired',updated_at=unixepoch() WHERE status='held' AND expires_at<=unixepoch()"),
      db.prepare("UPDATE holds SET status='expired',updated_at=unixepoch() WHERE status='active' AND expires_at<=unixepoch()"),
      db.prepare("INSERT INTO holds(id,event_id,customer_id,channel_id,status,idempotency_key,request_digest,seat_map_version,currency,subtotal_minor,fee_minor,tax_minor,total_minor,expires_at) VALUES(?,?,?,?,'active',?,?,?,?,?,?,?,?,?)").bind(holdId, event.id, customerId, channelId, key, requestDigest, event.seat_map_version, event.currency, subtotal, fee, tax, total, expires),
      ...seatIds.map((seatId) => db.prepare(`INSERT INTO seat_claims(seat_id,event_id,customer_id,hold_id,channel_id,status,expires_at)
        VALUES(?,?,?,?,?,'held',?)
        ON CONFLICT(seat_id) DO UPDATE SET event_id=excluded.event_id,customer_id=excluded.customer_id,hold_id=excluded.hold_id,channel_id=excluded.channel_id,status='held',expires_at=excluded.expires_at,updated_at=unixepoch()
        WHERE seat_claims.status IN ('released','expired') OR (seat_claims.status='held' AND seat_claims.expires_at<=unixepoch())`).bind(seatId, event.id, customerId, holdId, channelId, expires)),
      db.prepare("INSERT INTO outbox_events(event_id,aggregate_type,aggregate_id,event_type,payload) VALUES(?,?,?,?,?)").bind(event.id, "hold", holdId, "seats.held", JSON.stringify({ hold_id: holdId, seat_ids: seatIds, expires_at: expires, channel_id: channelId })),
      ...(event.queue_enabled ? [db.prepare("UPDATE queue_entries SET status='checked_out',admitted_until=NULL,updated_at=unixepoch() WHERE event_id=? AND customer_id=? AND channel_id=? AND status='admitted'").bind(event.id, customerId, channelId)] : []),
    ];
    if (total === 0) statements.push(
      db.prepare(`INSERT INTO bookings(id,hold_id,event_id,customer_id,channel_id,status,currency,subtotal_minor,fee_minor,tax_minor,total_minor)
        SELECT ?,id,event_id,customer_id,channel_id,'confirmed',currency,subtotal_minor,fee_minor,tax_minor,total_minor FROM holds WHERE id=? AND status='active' AND expires_at>unixepoch() AND total_minor=0`).bind(id(), holdId),
      db.prepare(`INSERT INTO booking_seats(seat_id,booking_id,unit_price_minor)
        SELECT c.seat_id,b.id,s.price_minor FROM bookings b JOIN seat_claims c ON c.hold_id=b.hold_id JOIN seats s ON s.id=c.seat_id
        WHERE b.hold_id=? AND c.status='held' AND c.expires_at>unixepoch()`).bind(holdId),
      db.prepare(`INSERT INTO tickets(id,booking_id,seat_id,valid_until)
        SELECT 'tkt_'||lower(hex(randomblob(16))),b.id,bs.seat_id,coalesce(e.ends_at,e.starts_at)+43200 FROM bookings b JOIN booking_seats bs ON bs.booking_id=b.id JOIN events e ON e.id=b.event_id WHERE b.hold_id=?`).bind(holdId),
      db.prepare("UPDATE seat_claims SET status=CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=seat_claims.hold_id) THEN 'booked' ELSE 'expired' END,expires_at=NULL,updated_at=unixepoch() WHERE hold_id=? AND status='held'").bind(holdId),
      db.prepare("UPDATE holds SET status=CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=holds.id) THEN 'paid' ELSE 'active' END,updated_at=unixepoch() WHERE id=?").bind(holdId),
      db.prepare("UPDATE queue_entries SET status='left',admitted_until=NULL,updated_at=unixepoch() WHERE event_id=? AND customer_id=? AND channel_id=? AND status='checked_out'").bind(event.id, customerId, channelId),
      db.prepare(`INSERT OR IGNORE INTO outbox_events(event_id,aggregate_type,aggregate_id,event_type,payload)
        SELECT bookings.event_id,'booking',bookings.id,'booking.confirmed',json_object('booking_id',bookings.id,'hold_id',holds.id) FROM bookings JOIN holds ON holds.id=bookings.hold_id WHERE bookings.hold_id=?`).bind(holdId),
    );
    await db.batch(statements);
    const hold = await db.prepare("SELECT id,status,expires_at,subtotal_minor,fee_minor,tax_minor,total_minor,currency FROM holds WHERE id=?").bind(holdId).first<{ id: string; status: string; expires_at: number; total_minor: number; currency: string }>();
    const booking = total === 0 ? await db.prepare("SELECT id FROM bookings WHERE hold_id=?").bind(holdId).first<{ id: string }>() : null;
    if (booking && channelId === "bookmyseat") await sendBookingConfirmationEmail(env, db, booking.id, new URL(request.url).origin);
    return reply({ hold, seat_ids: seatIds, ...(booking ? { booking, free: true } : {}) }, 201);
  } catch (error) {
    const message = errorMessage(error);
    const retry = await db.prepare("SELECT id,status,expires_at,total_minor,currency,request_digest FROM holds WHERE channel_id=? AND idempotency_key=?").bind(channelId, key).first<{ id: string; status: string; expires_at: number; total_minor: number; currency: string; request_digest: string }>().catch(() => null);
    if (retry) {
      const expected = await sha256(JSON.stringify({ event_id: eventId, customer_id: customerId, channel_id: channelId, seat_ids: [...seatIds].sort(), seat_map_version: data.seat_map_version }));
      if (retry.request_digest === expected && retry.status === "paid") {
        const booking = await db.prepare("SELECT id FROM bookings WHERE hold_id=?").bind(retry.id).first<{ id: string }>();
        if (booking) return reply({ hold: retry, booking, free: retry.total_minor === 0, replayed: true }, 200);
      }
      if (retry.request_digest === expected && retry.status === "active" && retry.expires_at > now()) return reply({ hold: retry, seat_ids: seatIds }, 200);
      if (retry.request_digest !== expected) return fail("This Idempotency-Key was already used for a different seat selection.", 409, "idempotency_conflict");
    }
    if (message.includes("seat_limit_reached")) return fail("Only one seat per person is allowed for this show.", 409, "seat_limit_reached");
    if (message.includes("one_active_hold_per_customer_event")) return fail("You already have seats held for this show in another tab. Finish or release that selection first.", 409, "active_hold_exists");
    if (customerId && eventId) {
      const activeHold = await db.prepare("SELECT 1 AS active FROM holds WHERE customer_id=? AND event_id=? AND status='active' AND expires_at>unixepoch() LIMIT 1")
        .bind(customerId, eventId).first<{ active: number }>().catch(() => null);
      if (activeHold) return fail("You already have seats held for this show in another tab. Finish or release that selection first.", 409, "active_hold_exists");
    }
    if (message.includes("seat_unavailable") || message.includes("UNIQUE constraint failed") || message.includes("invalid_or_expired_hold")) return fail("One or more seats were just taken. Refresh the map and choose again.", 409, "seats_unavailable");
    return unavailable();
  }
}

async function releaseHold(request: Request, env: Env, db: D1, holdId: string) {
  const customerId = await sessionUser(request, env.SESSION_SECRET);
  if (!customerId) return fail("Sign in to continue.", 401, "authentication_required");
  try {
    const hold = await db.prepare("SELECT id,status,expires_at FROM holds WHERE id=? AND customer_id=?").bind(holdId, customerId).first<{ id: string; status: string; expires_at: number }>();
    if (!hold) return fail("That seat hold wasn't found.", 404, "hold_not_found");
    if (hold.status !== "active" || hold.expires_at <= now()) return reply({ released: false, status: hold.status });
    await db.batch([
      db.prepare("UPDATE holds SET status='released',updated_at=unixepoch() WHERE id=? AND customer_id=? AND status='active'").bind(holdId, customerId),
      db.prepare("UPDATE seat_claims SET status='released',updated_at=unixepoch() WHERE hold_id=? AND customer_id=? AND status='held'").bind(holdId, customerId),
      db.prepare("UPDATE queue_entries SET status='left',admitted_until=NULL,updated_at=unixepoch() WHERE event_id=(SELECT event_id FROM holds WHERE id=?) AND customer_id=? AND channel_id='bookmyseat' AND status='checked_out'").bind(holdId, customerId),
      db.prepare("INSERT INTO outbox_events(event_id,aggregate_type,aggregate_id,event_type,payload) SELECT event_id,'hold',id,'seats.released',json_object('hold_id',id,'channel_id',channel_id) FROM holds WHERE id=?").bind(holdId),
    ]);
    return reply({ released: true });
  } catch { return unavailable(); }
}

async function partnerReleaseHold(request: Request, env: Env, db: D1, holdId: string) {
  const auth = await partnerCredential(request, env, db, "inventory:write");
  if (auth.error) return auth.error;
  try {
    const hold = await db.prepare("SELECT id,event_id,customer_id,status,expires_at FROM holds WHERE id=? AND channel_id=?").bind(holdId, auth.credential.channel_id).first<{ id: string; event_id: string; customer_id: string; status: string; expires_at: number }>();
    if (!hold) return fail("That hold wasn't found for this channel.", 404, "hold_not_found");
    if (hold.status !== "active" || hold.expires_at <= now()) return reply({ released: false, status: hold.status });
    await db.batch([
      db.prepare("UPDATE holds SET status='released',updated_at=unixepoch() WHERE id=? AND channel_id=? AND status='active'").bind(hold.id, auth.credential.channel_id),
      db.prepare("UPDATE seat_claims SET status='released',updated_at=unixepoch() WHERE hold_id=? AND channel_id=? AND status='held'").bind(hold.id, auth.credential.channel_id),
      db.prepare("UPDATE queue_entries SET status='left',admitted_until=NULL,updated_at=unixepoch() WHERE event_id=? AND customer_id=? AND channel_id=? AND status='checked_out'").bind(hold.event_id, hold.customer_id, auth.credential.channel_id),
      db.prepare("INSERT INTO outbox_events(event_id,aggregate_type,aggregate_id,event_type,payload) VALUES(?, 'hold', ?, 'seats.released', ?)").bind(hold.event_id, hold.id, JSON.stringify({ hold_id: hold.id, channel_id: auth.credential.channel_id })),
    ]);
    return reply({ released: true });
  } catch { return unavailable(); }
}

async function getHold(request: Request, env: Env, db: D1, holdId: string) {
  const customerId = await sessionUser(request, env.SESSION_SECRET);
  if (!customerId) return fail("Sign in to continue.", 401, "authentication_required");
  try {
    const hold = await db.prepare("SELECT id,status,expires_at,subtotal_minor,fee_minor,tax_minor,total_minor,currency FROM holds WHERE id=? AND customer_id=?").bind(holdId, customerId).first<{ id: string; status: string; expires_at: number; subtotal_minor: number; fee_minor: number; tax_minor: number; total_minor: number; currency: string }>();
    if (!hold) return fail("That booking wasn't found.", 404, "hold_not_found");
    const booking = await db.prepare("SELECT id,status FROM bookings WHERE hold_id=?").bind(hold.id).first();
    return reply({ status: hold.status === "active" && hold.expires_at <= now() ? "expired" : hold.status, expires_at: hold.expires_at, subtotal_minor: hold.subtotal_minor, fee_minor: hold.fee_minor, tax_minor: hold.tax_minor, total_minor: hold.total_minor, currency: hold.currency, booking });
  } catch { return unavailable(); }
}

async function activeHold(request: Request, env: Env, db: D1, eventId: string) {
  const customerId = await sessionUser(request, env.SESSION_SECRET);
  if (!customerId) return fail("Sign in to continue.", 401, "authentication_required");
  if (!eventId) return fail("A show is required.");
  try {
    await db.prepare("UPDATE seat_claims SET status='expired',updated_at=unixepoch() WHERE status='held' AND expires_at<=unixepoch()").run();
    await db.prepare("UPDATE holds SET status='expired',updated_at=unixepoch() WHERE status='active' AND expires_at<=unixepoch()").run();
    const hold = await db.prepare("SELECT id,status,expires_at,subtotal_minor,fee_minor,tax_minor,total_minor,currency FROM holds WHERE customer_id=? AND event_id=? AND channel_id='bookmyseat' AND status='active' AND expires_at>unixepoch()").bind(customerId, eventId).first<{ id: string; status: string; expires_at: number; subtotal_minor: number; fee_minor: number; tax_minor: number; total_minor: number; currency: string }>();
    if (!hold) return reply({ hold: null });
    const seats = await db.prepare("SELECT seat_id FROM seat_claims WHERE hold_id=? AND status='held'").bind(hold.id).all<{ seat_id: string }>();
    return reply({ hold, seat_ids: seats.results.map((row) => row.seat_id) });
  } catch { return unavailable(); }
}

async function createRazorpayOrder(request: Request, env: Env, db: D1) {
  const customerId = await sessionUser(request, env.SESSION_SECRET);
  if (!customerId) return fail("Sign in to continue.", 401, "authentication_required");
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return fail("Online payment is not configured yet.", 503, "payment_not_configured");
  const data = await bodyJson<{ hold_id?: string }>(request);
  if (!data?.hold_id) return fail("Your seat selection is missing.");
  try {
    const hold = await db.prepare("SELECT h.id,h.event_id,h.status,h.expires_at,h.currency,h.total_minor,e.test_only FROM holds h JOIN events e ON e.id=h.event_id WHERE h.id=? AND h.customer_id=? AND h.channel_id='bookmyseat'").bind(data.hold_id, customerId).first<{ id: string; event_id: string; status: string; expires_at: number; currency: string; total_minor: number; test_only: number }>();
    if (!hold || hold.status !== "active" || hold.expires_at <= now()) return fail("Your seats are no longer held. Choose them again.", 410, "hold_expired");
    if (hold.test_only && !env.RAZORPAY_KEY_ID.startsWith("rzp_test_")) return fail("This test show requires Razorpay test mode.", 503, "test_gateway_required");
    let attempt = await db.prepare("SELECT id,gateway_order_id,status,receipt,amount_minor,currency FROM payment_attempts WHERE hold_id=?").bind(hold.id).first<{ id: string; gateway_order_id: string | null; status: string; receipt: string; amount_minor: number; currency: string }>();
    let ownsCreation = false;
    if (!attempt) {
      const receipt = `bms_${hold.id.replaceAll("-", "")}`;
      const attemptId = id();
      try {
        await db.prepare("INSERT INTO payment_attempts(id,hold_id,gateway,status,amount_minor,currency,receipt) VALUES(?,?,'razorpay','creating',?,?,?)").bind(attemptId, hold.id, hold.total_minor, hold.currency, receipt).run();
        ownsCreation = true;
      } catch {
        attempt = await db.prepare("SELECT id,gateway_order_id,status,receipt,amount_minor,currency FROM payment_attempts WHERE hold_id=?").bind(hold.id).first();
      }
      if (!attempt) attempt = { id: attemptId, gateway_order_id: null, status: "creating", receipt, amount_minor: hold.total_minor, currency: hold.currency };
    }
    if (attempt.gateway_order_id) return reply({ key_id: env.RAZORPAY_KEY_ID, order_id: attempt.gateway_order_id, amount: attempt.amount_minor, currency: attempt.currency, hold_expires_at: hold.expires_at, test_mode: env.RAZORPAY_KEY_ID.startsWith("rzp_test_") });
    if (attempt.status !== "creating" || !ownsCreation) return fail("Payment setup is being checked. Your seats remain held while we verify it.", 409, "payment_setup_pending");
    const authorization = `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`;
    let response: Response;
    try {
      response = await fetch("https://api.razorpay.com/v1/orders", { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify({ amount: attempt.amount_minor, currency: attempt.currency, receipt: attempt.receipt, notes: { bookmyseat_hold_id: hold.id, event_id: hold.event_id } }) });
    } catch {
      await db.prepare("UPDATE payment_attempts SET status='unknown',updated_at=unixepoch() WHERE id=? AND gateway_order_id IS NULL").bind(attempt.id).run();
      return fail("Payment setup is still being verified. Your seats are held; contact support if this message remains.", 502, "payment_order_unknown");
    }
    const result = await response.json() as { id?: string; amount?: number; currency?: string; status?: string };
    if (!response.ok || !result.id || result.amount !== attempt.amount_minor || result.currency !== attempt.currency) {
      await db.prepare("UPDATE payment_attempts SET status='unknown',updated_at=unixepoch() WHERE id=? AND gateway_order_id IS NULL").bind(attempt.id).run();
      return fail("Payment setup is still being verified. Your seats are held; contact support if this message remains.", 502, "payment_order_unknown");
    }
    await db.prepare("UPDATE payment_attempts SET gateway_order_id=?,status='created',updated_at=unixepoch() WHERE id=? AND status='creating'").bind(result.id, attempt.id).run();
    return reply({ key_id: env.RAZORPAY_KEY_ID, order_id: result.id, amount: result.amount, currency: result.currency, hold_expires_at: hold.expires_at, test_mode: env.RAZORPAY_KEY_ID.startsWith("rzp_test_") });
  } catch { return unavailable(); }
}

async function verifyRazorpayPayment(request: Request, env: Env, db: D1) {
  const customerId = await sessionUser(request, env.SESSION_SECRET);
  if (!customerId) return fail("Sign in to continue.", 401, "authentication_required");
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return fail("Online payment is not configured yet.", 503, "payment_not_configured");
  const data = await bodyJson<{ hold_id?: string; razorpay_order_id?: string; razorpay_payment_id?: string; razorpay_signature?: string }>(request);
  if (!data?.hold_id || !data.razorpay_order_id || !data.razorpay_payment_id || !data.razorpay_signature) return fail("Payment verification details are incomplete.");
  try {
    const attempt = await db.prepare(`SELECT p.id,p.hold_id,p.gateway_order_id,p.amount_minor,p.currency,p.status,h.customer_id,h.status AS hold_status,h.expires_at,e.test_only
      FROM payment_attempts p JOIN holds h ON h.id=p.hold_id JOIN events e ON e.id=h.event_id WHERE p.hold_id=?`).bind(data.hold_id).first<{ id: string; hold_id: string; gateway_order_id: string | null; amount_minor: number; currency: string; status: string; customer_id: string; hold_status: string; expires_at: number; test_only: number }>();
    if (!attempt || attempt.customer_id !== customerId || attempt.gateway_order_id !== data.razorpay_order_id) return fail("We couldn't match that payment to your booking.", 400, "payment_order_mismatch");
    if (attempt.test_only && !env.RAZORPAY_KEY_ID.startsWith("rzp_test_")) return fail("This test show requires Razorpay test mode.", 503, "test_gateway_required");
    const expected = await hmac(env.RAZORPAY_KEY_SECRET, `${attempt.gateway_order_id}|${data.razorpay_payment_id}`);
    let supplied: Uint8Array;
    try { supplied = Uint8Array.from(data.razorpay_signature.match(/.{1,2}/g)?.map((part) => parseInt(part, 16)) ?? []); } catch { supplied = new Uint8Array(); }
    if (!equal(expected, supplied)) return fail("Payment verification failed. Your booking has not been confirmed.", 400, "payment_signature_invalid");
    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(data.razorpay_payment_id)}`, { headers: { authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}` } });
    if (!response.ok) return fail("We’re still checking your payment. Your tickets will appear here once it is confirmed.", 202, "payment_status_pending");
    const payment = await response.json() as { id?: string; order_id?: string; amount?: number; currency?: string; status?: string };
    if (payment.order_id !== attempt.gateway_order_id || payment.amount !== attempt.amount_minor || payment.currency !== attempt.currency) return fail("The payment details do not match this booking.", 409, "payment_amount_mismatch");
    if (payment.status !== "captured") return fail("Payment is still being confirmed. We’ll update your tickets as soon as it clears.", 202, "payment_status_pending");
    const paymentId = payment.id ?? data.razorpay_payment_id;
    await finalizeCapturedPayment(db, { orderId: attempt.gateway_order_id, paymentId, amount: attempt.amount_minor, currency: attempt.currency });
    const refund = await submitRazorpayRefund(env, db, paymentId);
    const booking = await db.prepare("SELECT id,status FROM bookings WHERE hold_id=?").bind(attempt.hold_id).first<{ id: string; status: string }>();
    if (booking) {
      await sendBookingConfirmationEmail(env, db, booking.id, new URL(request.url).origin);
      return reply({ confirmed: true, booking });
    }
    return reply({ confirmed: false, refund_status: refund?.status ?? "pending", error: { code: "late_payment_review", message: "Your payment arrived after the seats were released. We’re processing the refund; check My tickets for updates." } }, 202);
  } catch { return unavailable(); }
}

async function razorpayWebhook(request: Request, env: Env, db: D1) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) return fail("Payment webhook is not configured.", 503, "webhook_not_configured");
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.length > 1_000_000) return fail("Webhook payload is too large.", 413, "payload_too_large");
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  const eventId = request.headers.get("x-razorpay-event-id") ?? "";
  if (!/^[a-f0-9]{64}$/i.test(signature) || !eventId || eventId.length > 200) return fail("Invalid webhook signature headers.", 400, "invalid_webhook");
  const expected = await hmac(env.RAZORPAY_WEBHOOK_SECRET, raw);
  let supplied = new Uint8Array();
  try { supplied = Uint8Array.from(signature.match(/.{1,2}/g)?.map((part) => parseInt(part, 16)) ?? []); } catch { /* malformed */ }
  if (!equal(expected, supplied)) return fail("Invalid webhook signature.", 400, "invalid_webhook_signature");
  let payload: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; status?: string } } } };
  try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { return fail("Invalid webhook body.", 400, "invalid_webhook"); }
  if (!payload.event) return fail("Webhook event name is missing.", 400, "invalid_webhook");
  const payment = payload.payload?.payment?.entity;
  const safePayment = payment && typeof payment.id === "string" && typeof payment.order_id === "string" && Number.isSafeInteger(payment.amount) && typeof payment.currency === "string" && typeof payment.status === "string"
    ? { id: payment.id, order_id: payment.order_id, amount: payment.amount, currency: payment.currency, status: payment.status }
    : undefined;
  const safePayload = JSON.stringify({ event: payload.event, ...(safePayment ? { payload: { payment: { entity: safePayment } } } : {}) });
  try {
    const inserted = await db.prepare("INSERT OR IGNORE INTO webhook_inbox(event_id,gateway,event_type,payload) VALUES(?,'razorpay',?,?) RETURNING event_id").bind(eventId, payload.event, safePayload).first();
    if (!inserted) {
      const prior = await db.prepare("SELECT event_type,payload,processed_at FROM webhook_inbox WHERE event_id=?").bind(eventId).first<{ event_type: string; payload: string; processed_at: number | null }>();
      if (!prior) return fail("Webhook was not saved.", 503, "webhook_processing_failed");
      payload = JSON.parse(prior.payload) as typeof payload;
      if (prior.processed_at) {
        const replayPayment = payload.payload?.payment?.entity;
        if (prior.event_type === "payment.captured" && replayPayment?.id) {
          await submitRazorpayRefund(env, db, replayPayment.id);
          const booking = await db.prepare("SELECT b.id FROM bookings b JOIN payment_attempts p ON p.hold_id=b.hold_id WHERE p.gateway_payment_id=?").bind(replayPayment.id).first<{ id: string }>();
          if (booking && !await sendBookingConfirmationEmail(env, db, booking.id, new URL(request.url).origin)) return fail("Booking email delivery is retrying.", 503, "notification_pending");
        }
        return reply({ received: true, duplicate: true });
      }
    }
    if (payload.event === "payment.captured") {
      const captured = payload.payload?.payment?.entity;
      if (!captured?.id || !captured.order_id || typeof captured.amount !== "number" || !Number.isSafeInteger(captured.amount) || captured.amount <= 0 || typeof captured.currency !== "string" || !/^[A-Z]{3}$/.test(captured.currency) || captured.status !== "captured") return fail("Captured payment details are incomplete.", 400, "invalid_payment_event");
      const attempt = await db.prepare("SELECT hold_id,amount_minor,currency FROM payment_attempts WHERE gateway_order_id=?").bind(captured.order_id).first<{ hold_id: string; amount_minor: number; currency: string }>();
      if (!attempt) {
        await db.prepare("UPDATE webhook_inbox SET failure_reason='order_not_found' WHERE event_id=?").bind(eventId).run();
        return reply({ received: true, awaiting_order_reconciliation: true }, 202);
      }
      if (attempt.amount_minor !== captured.amount || attempt.currency !== captured.currency) {
        await db.prepare("INSERT OR IGNORE INTO refund_jobs(id,gateway_payment_id,amount_minor,reason,status) VALUES(?,?,?,'payment_amount_or_currency_mismatch','pending')").bind(id(), captured.id, captured.amount).run();
        await submitRazorpayRefund(env, db, captured.id);
        await db.prepare("UPDATE webhook_inbox SET failure_reason='amount_or_currency_mismatch' WHERE event_id=?").bind(eventId).run();
        return reply({ received: true, review_required: true }, 202);
      }
      await finalizeCapturedPayment(db, { orderId: captured.order_id, paymentId: captured.id, amount: captured.amount, currency: captured.currency });
      await submitRazorpayRefund(env, db, captured.id);
      const booking = await db.prepare("SELECT id FROM bookings WHERE hold_id=?").bind(attempt.hold_id).first<{ id: string }>();
      if (booking && !await sendBookingConfirmationEmail(env, db, booking.id, new URL(request.url).origin)) return fail("Booking email delivery is retrying.", 503, "notification_pending");
    }
    await db.prepare("UPDATE webhook_inbox SET processed_at=unixepoch(),failure_reason=NULL WHERE event_id=?").bind(eventId).run();
    return reply({ received: true });
  } catch { return fail("Webhook processing is temporarily unavailable.", 503, "webhook_processing_failed"); }
}

async function submitRazorpayRefund(env: Env, db: D1, paymentId: string) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return null;
  const job = await db.prepare("SELECT id,amount_minor,reason,status,gateway_refund_id FROM refund_jobs WHERE gateway_payment_id=?").bind(paymentId).first<{ id: string; amount_minor: number; reason: string; status: string; gateway_refund_id: string | null }>();
  if (!job || job.reason.startsWith("partner_") || job.status === "completed" || job.status === "manual_review" || job.status === "failed") return job ? { status: job.status, refund_id: job.gateway_refund_id } : null;
  if (job.gateway_refund_id) {
    try {
      const response = await fetch(`https://api.razorpay.com/v1/refunds/${encodeURIComponent(job.gateway_refund_id)}`, {
        headers: { authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}` },
      });
      if (response.ok) {
        const current = await response.json() as { status?: string };
        const status = current.status === "processed" ? "completed" : current.status === "failed" ? "manual_review" : "processing";
        await db.prepare("UPDATE refund_jobs SET gateway_status=?,status=?,updated_at=unixepoch() WHERE id=?").bind(current.status ?? "pending", status, job.id).run();
        return { status, refund_id: job.gateway_refund_id };
      }
    } catch { return { status: job.status, refund_id: job.gateway_refund_id }; }
  }
  if (!Number.isSafeInteger(job.amount_minor) || job.amount_minor < 100) {
    await db.prepare("UPDATE refund_jobs SET status='manual_review',last_error='refund_amount_below_gateway_minimum',updated_at=unixepoch() WHERE id=?").bind(job.id).run();
    return { status: "manual_review", refund_id: null };
  }
  const idempotencyKey = `bookmyseat-${job.id}`;
  await db.prepare("UPDATE refund_jobs SET status='processing',attempt_count=attempt_count+1,last_error=NULL,updated_at=unixepoch() WHERE id=? AND status IN ('pending','processing')").bind(job.id).run();
  let response: Response;
  try {
    response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: "POST",
      headers: { authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`, "content-type": "application/json", "X-Refund-Idempotency": idempotencyKey },
      body: JSON.stringify({ amount: job.amount_minor, notes: { bookmyseat_refund_job: job.id, reason: job.reason } }),
    });
  } catch {
    await db.prepare("UPDATE refund_jobs SET status='pending',last_error='gateway_network_error',updated_at=unixepoch() WHERE id=?").bind(job.id).run();
    return { status: "pending", refund_id: job.gateway_refund_id };
  }
  let result: { id?: string; status?: string; error?: { code?: string } } = {};
  try { result = await response.json() as typeof result; } catch { /* non-JSON response remains retryable */ }
  if (!response.ok || !result.id) {
    const terminal = response.status >= 400 && response.status < 500 && response.status !== 409 && response.status !== 429;
    await db.prepare("UPDATE refund_jobs SET status=?,last_error=?,updated_at=unixepoch() WHERE id=?").bind(terminal ? "manual_review" : "pending", `gateway_http_${response.status}${result.error?.code ? `_${result.error.code.slice(0,48)}` : ""}`, job.id).run();
    return { status: terminal ? "manual_review" : "pending", refund_id: null };
  }
  const status = result.status === "processed" ? "completed" : result.status === "failed" ? "manual_review" : "processing";
  await db.prepare("UPDATE refund_jobs SET gateway_refund_id=?,gateway_status=?,status=?,last_error=NULL,updated_at=unixepoch() WHERE id=?").bind(result.id, result.status ?? "pending", status, job.id).run();
  return { status, refund_id: result.id };
}

async function retryRazorpayRefund(request: Request, env: Env, db: D1, paymentId: string) {
  if (!await adminAuthorized(request, env)) return fail(env.ADMIN_API_KEY ? "Operator access is invalid." : "Refund operations are not configured.", env.ADMIN_API_KEY ? 401 : 503, "operator_auth_required");
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return fail("Razorpay refunds are not configured.", 503, "payment_not_configured");
  const job = await db.prepare("SELECT status FROM refund_jobs WHERE gateway_payment_id=?").bind(paymentId).first<{ status: string }>();
  if (!job) return fail("That refund was not found.", 404, "refund_not_found");
  if (!["pending", "processing"].includes(job.status)) return fail("This refund needs manual review before it can be retried.", 409, "refund_not_retryable");
  const result = await submitRazorpayRefund(env, db, paymentId);
  return reply({ refund: result });
}

async function finalizeCapturedPayment(db: D1, payment: { orderId: string; paymentId: string; amount: number; currency: string }) {
  const bookingId = id();
  const attempt = await db.prepare("SELECT id,hold_id FROM payment_attempts WHERE gateway_order_id=?").bind(payment.orderId).first<{ id: string; hold_id: string }>();
  if (!attempt) throw new Error("order_not_found");
  await db.batch([
    db.prepare("UPDATE payment_attempts SET gateway_payment_id=?,status='captured',updated_at=unixepoch() WHERE id=? AND amount_minor=? AND currency=? AND status IN ('created','authorized','unknown','captured')").bind(payment.paymentId, attempt.id, payment.amount, payment.currency),
    db.prepare(`INSERT OR IGNORE INTO bookings(id,hold_id,event_id,customer_id,channel_id,status,currency,subtotal_minor,fee_minor,tax_minor,total_minor)
      SELECT ?,h.id,h.event_id,h.customer_id,h.channel_id,CASE WHEN e.test_only=1 THEN 'test_confirmed' ELSE 'confirmed' END,h.currency,h.subtotal_minor,h.fee_minor,h.tax_minor,h.total_minor
      FROM holds h JOIN events e ON e.id=h.event_id WHERE h.id=? AND h.status='active' AND h.expires_at>unixepoch()
      AND EXISTS(SELECT 1 FROM payment_attempts p WHERE p.id=? AND p.status='captured')`).bind(bookingId, attempt.hold_id, attempt.id),
    db.prepare(`INSERT OR IGNORE INTO booking_seats(seat_id,booking_id,unit_price_minor)
      SELECT c.seat_id,b.id,s.price_minor FROM bookings b JOIN seat_claims c ON c.hold_id=b.hold_id JOIN seats s ON s.id=c.seat_id
      WHERE b.hold_id=? AND c.status='held' AND c.expires_at>unixepoch()`).bind(attempt.hold_id),
    db.prepare(`INSERT OR IGNORE INTO tickets(id,booking_id,seat_id,status,valid_until)
      SELECT 'tkt_'||lower(hex(randomblob(16))),b.id,bs.seat_id,CASE WHEN e.test_only=1 THEN 'void' ELSE 'valid' END,coalesce(e.ends_at,e.starts_at)+43200
      FROM bookings b JOIN booking_seats bs ON bs.booking_id=b.id JOIN events e ON e.id=b.event_id
      WHERE b.hold_id=?`).bind(attempt.hold_id),
    db.prepare("UPDATE seat_claims SET status=CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=seat_claims.hold_id) THEN 'booked' ELSE 'expired' END,expires_at=NULL,updated_at=unixepoch() WHERE hold_id=? AND status='held'").bind(attempt.hold_id),
    db.prepare("UPDATE holds SET status=CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=holds.id) THEN 'paid' ELSE 'payment_review' END,updated_at=unixepoch() WHERE id=? AND status IN ('active','expired','released','payment_review')").bind(attempt.hold_id),
    db.prepare(`INSERT OR IGNORE INTO refund_jobs(id,gateway_payment_id,booking_id,amount_minor,reason,status)
      SELECT ?,?,NULL,?,'payment_captured_after_seat_hold_expired','pending'
      WHERE NOT EXISTS(SELECT 1 FROM bookings WHERE hold_id=?)`).bind(id(), payment.paymentId, payment.amount, attempt.hold_id),
    db.prepare(`INSERT OR IGNORE INTO outbox_events(event_id,aggregate_type,aggregate_id,event_type,payload)
      SELECT event_id,CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=holds.id) THEN 'booking' ELSE 'payment' END,
      coalesce((SELECT id FROM bookings WHERE hold_id=holds.id),holds.id),
      CASE WHEN EXISTS(SELECT 1 FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.hold_id=holds.id AND e.test_only=1) THEN 'booking.test_confirmed'
        WHEN EXISTS(SELECT 1 FROM bookings WHERE hold_id=holds.id) THEN 'booking.confirmed' ELSE 'payment.refund_required' END,
      json_object('hold_id',holds.id,'gateway_payment_id',?,'channel_id',holds.channel_id)
      FROM holds WHERE holds.id=?`).bind(payment.paymentId, attempt.hold_id),
  ]);
}

async function createTicketToken(ticketId: string, validUntil: number, secret: string) {
  const payload = `${ticketId}.${validUntil}`;
  return `${b64(enc.encode(payload))}.${b64(await hmac(secret, payload))}`;
}

async function checkIn(request: Request, env: Env, db: D1) {
  if (!env.PARTNER_KEY_PEPPER || env.PARTNER_KEY_PEPPER.length < 32 || !env.TICKET_SIGNING_SECRET || env.TICKET_SIGNING_SECRET.length < 32) return fail("Venue scanning is not configured yet.", 503, "checkin_not_configured");
  const data = await bodyJson<{ ticket_token?: string }>(request);
  if (!data?.ticket_token || data.ticket_token.length > 512) return fail("Scan a valid ticket QR code.", 400, "invalid_ticket");
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  if (!bearer || bearer.length > 256) return fail("Venue device access is required.", 401, "venue_device_required");
  try {
    const credentialDigest = await digest(env.PARTNER_KEY_PEPPER, bearer);
    const device = await db.prepare("SELECT d.id,d.organizer_id,d.event_id FROM venue_devices d WHERE d.credential_digest=? AND d.status='active'").bind(credentialDigest).first<{ id: string; organizer_id: string; event_id: string | null }>();
    if (!device) return fail("This venue device is not authorized.", 401, "venue_device_invalid");
    const [tokenPayload, tokenSignature] = data.ticket_token.split(".");
    if (!tokenPayload || !tokenSignature) return fail("That ticket code isn't valid.", 400, "invalid_ticket");
    let decoded = "";
    let signature = new Uint8Array();
    try { decoded = new TextDecoder().decode(fromB64(tokenPayload)); signature = fromB64(tokenSignature); } catch { return fail("That ticket code isn't valid.", 400, "invalid_ticket"); }
    const [ticketId, expiryText] = decoded.split(".");
    const validUntil = Number(expiryText);
    if (!ticketId || !Number.isInteger(validUntil) || validUntil <= now() || !equal(signature, await hmac(env.TICKET_SIGNING_SECRET, decoded))) return fail("This ticket has expired or isn't valid.", 400, "ticket_invalid_or_expired");
    const redeemed = await db.prepare(`UPDATE tickets SET status='redeemed',redeemed_at=unixepoch() WHERE id=? AND status='valid' AND valid_until>unixepoch()
      AND EXISTS(SELECT 1 FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.id=tickets.booking_id AND e.organizer_id=? AND e.test_only=0 AND (? IS NULL OR e.id=?))
      RETURNING id`).bind(ticketId, device.organizer_id, device.event_id, device.event_id).first();
    if (!redeemed) {
      const ticket = await db.prepare("SELECT t.status,t.valid_until,e.organizer_id,e.id AS event_id,e.test_only FROM tickets t JOIN bookings b ON b.id=t.booking_id JOIN events e ON e.id=b.event_id WHERE t.id=?").bind(ticketId).first<{ status: string; valid_until: number; organizer_id: string; event_id: string; test_only: number }>();
      if (!ticket || ticket.organizer_id !== device.organizer_id || (device.event_id && ticket.event_id !== device.event_id)) return fail("This ticket isn't for an event this device can scan.", 404, "ticket_not_found");
      if (ticket.test_only) return fail("Test-only tickets can't be scanned for entry.", 409, "test_only_ticket");
      if (ticket.status === "redeemed") return fail("This ticket has already been scanned.", 409, "ticket_already_used");
      return fail("This ticket has expired or is no longer valid.", 410, "ticket_expired");
    }
    const details = await db.prepare(`SELECT e.title,e.venue_name,s.section_name,s.row_label,s.seat_number FROM tickets t
      JOIN bookings b ON b.id=t.booking_id JOIN events e ON e.id=b.event_id JOIN seats s ON s.id=t.seat_id WHERE t.id=?`).bind(ticketId).first();
    await db.prepare("UPDATE venue_devices SET last_used_at=unixepoch() WHERE id=?").bind(device.id).run();
    return reply({ checked_in: true, ticket: details });
  } catch { return unavailable(); }
}
