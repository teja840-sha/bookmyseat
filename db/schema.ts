import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const createdAt = () => integer("created_at").notNull().default(sql`(unixepoch())`);
const updatedAt = () => integer("updated_at").notNull().default(sql`(unixepoch())`);

export const customers = sqliteTable("customers", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  emailKey: text("email_key").notNull().unique(),
  status: text("status", { enum: ["active", "blocked", "deleted"] }).notNull().default("active"),
  createdAt: createdAt(), updatedAt: updatedAt(),
});

export const customerIdentities = sqliteTable("customer_identities", {
  id: text("id").primaryKey(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  provider: text("provider", { enum: ["google"] }).notNull(),
  providerSubject: text("provider_subject").notNull(),
  emailAtLink: text("email_at_link").notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex("customer_identity_subject").on(table.provider, table.providerSubject),
  uniqueIndex("customer_identity_provider_customer").on(table.provider, table.customerId),
]);

export const organizers = sqliteTable("organizers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status", { enum: ["pending", "active", "suspended"] }).notNull().default("pending"),
  createdAt: createdAt(),
});

export const events = sqliteTable("events", {
  id: text("id").primaryKey(), organizerId: text("organizer_id").notNull().references(() => organizers.id),
  slug: text("slug").notNull().unique(), title: text("title").notNull(), description: text("description").notNull().default(""),
  category: text("category"), posterUrl: text("poster_url"), venueName: text("venue_name").notNull(), venueAddress: text("venue_address").notNull().default(""), city: text("city").notNull(),
  startsAt: integer("starts_at").notNull(), endsAt: integer("ends_at"), doorsAt: integer("doors_at"), salesOpenAt: integer("sales_open_at"), salesCloseAt: integer("sales_close_at"), cancellationPolicy: text("cancellation_policy").notNull().default(""),
  currency: text("currency").notNull().default("INR"), status: text("status", { enum: ["draft", "on_sale", "sold_out", "cancelled", "completed"] }).notNull().default("draft"),
  previewOnly: integer("preview_only", { mode: "boolean" }).notNull().default(false),
  testOnly: integer("test_only", { mode: "boolean" }).notNull().default(false),
  inventoryMode: text("inventory_mode", { enum: ["central", "allocated", "listing_only"] }).notNull().default("central"),
  seatMapVersion: integer("seat_map_version").notNull().default(1), maxSeatsPerUser: integer("max_seats_per_user").notNull().default(10), holdSeconds: integer("hold_seconds").notNull().default(300),
  serviceFeeBps: integer("service_fee_bps").notNull().default(0), gstBps: integer("gst_bps").notNull().default(0), queueEnabled: integer("queue_enabled", { mode: "boolean" }).notNull().default(false), concurrentCheckoutLimit: integer("concurrent_checkout_limit").notNull().default(500),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (table) => [index("events_city_status_date").on(table.city, table.status, table.startsAt)]);

export const inventoryPools = sqliteTable("inventory_pools", {
  id: text("id").primaryKey(), eventId: text("event_id").notNull().references(() => events.id), venueInventoryRef: text("venue_inventory_ref"), seatMapVersion: integer("seat_map_version").notNull(), authority: text("authority").notNull(), status: text("status", { enum: ["active", "reconciling", "closed"] }).notNull().default("active"), createdAt: createdAt(),
}, (table) => [uniqueIndex("inventory_pool_authority").on(table.eventId, table.authority)]);

export const partnerChannels = sqliteTable("partner_channels", {
  id: text("id").primaryKey(), name: text("name").notNull(), status: text("status", { enum: ["pending", "active", "suspended"] }).notNull().default("pending"), createdAt: createdAt(),
});

export const partnerCredentials = sqliteTable("partner_credentials", {
  id: text("id").primaryKey(), channelId: text("channel_id").notNull().references(() => partnerChannels.id), credentialDigest: text("credential_digest").notNull().unique(), scopes: text("scopes").notNull(), status: text("status", { enum: ["active", "revoked"] }).notNull().default("active"), expiresAt: integer("expires_at"), createdAt: createdAt(), lastUsedAt: integer("last_used_at"),
});

export const channelListings = sqliteTable("channel_listings", {
  channelId: text("channel_id").notNull().references(() => partnerChannels.id), eventId: text("event_id").notNull().references(() => events.id), poolId: text("pool_id").notNull().references(() => inventoryPools.id), externalListingRef: text("external_listing_ref"), status: text("status", { enum: ["active", "paused", "removed"] }).notNull().default("active"), createdAt: createdAt(),
}, (table) => [uniqueIndex("channel_event_listing").on(table.channelId, table.eventId)]);

export const seats = sqliteTable("seats", {
  id: text("id").primaryKey(), eventId: text("event_id").notNull().references(() => events.id), sectionName: text("section_name").notNull(), rowLabel: text("row_label").notNull(), seatNumber: integer("seat_number").notNull(), priceMinor: integer("price_minor").notNull(), currency: text("currency").notNull().default("INR"), x: real("x").notNull(), y: real("y").notNull(), z: real("z").notNull().default(0), accessible: integer("accessible", { mode: "boolean" }).notNull().default(false), seatType: text("seat_type", { enum: ["standard", "companion", "wheelchair", "standing"] }).notNull().default("standard"),
}, (table) => [uniqueIndex("event_section_row_seat").on(table.eventId, table.sectionName, table.rowLabel, table.seatNumber), index("seats_event_section_row").on(table.eventId, table.sectionName, table.rowLabel, table.seatNumber)]);

export const holds = sqliteTable("holds", {
  id: text("id").primaryKey(), eventId: text("event_id").notNull().references(() => events.id), customerId: text("customer_id").notNull(), channelId: text("channel_id").notNull().references(() => partnerChannels.id), status: text("status", { enum: ["active", "expired", "released", "paid", "payment_review"] }).notNull().default("active"), idempotencyKey: text("idempotency_key").notNull(), requestDigest: text("request_digest").notNull(), seatMapVersion: integer("seat_map_version").notNull(), currency: text("currency").notNull(), subtotalMinor: integer("subtotal_minor").notNull(), feeMinor: integer("fee_minor").notNull(), taxMinor: integer("tax_minor").notNull(), totalMinor: integer("total_minor").notNull(), expiresAt: integer("expires_at").notNull(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (table) => [uniqueIndex("hold_channel_idempotency").on(table.channelId, table.idempotencyKey), uniqueIndex("one_active_hold_per_customer_event").on(table.customerId, table.eventId).where(sql`status='active'`), index("holds_expiry").on(table.status, table.expiresAt)]);

export const bookings = sqliteTable("bookings", {
  id: text("id").primaryKey(), holdId: text("hold_id").notNull().unique().references(() => holds.id), eventId: text("event_id").notNull().references(() => events.id), customerId: text("customer_id").notNull(), channelId: text("channel_id").notNull().references(() => partnerChannels.id), status: text("status", { enum: ["confirmed", "cancelled", "refund_pending", "refunded"] }).notNull().default("confirmed"), currency: text("currency").notNull(), subtotalMinor: integer("subtotal_minor").notNull(), feeMinor: integer("fee_minor").notNull(), taxMinor: integer("tax_minor").notNull(), totalMinor: integer("total_minor").notNull(), createdAt: createdAt(),
});

export const seatClaims = sqliteTable("seat_claims", {
  seatId: text("seat_id").primaryKey().references(() => seats.id), eventId: text("event_id").notNull().references(() => events.id), customerId: text("customer_id").notNull(), holdId: text("hold_id").notNull().references(() => holds.id), channelId: text("channel_id").notNull().references(() => partnerChannels.id), status: text("status", { enum: ["held", "booked", "released", "expired"] }).notNull(), expiresAt: integer("expires_at"), createdAt: createdAt(), updatedAt: updatedAt(),
}, (table) => [index("seat_claims_event_status_expiry").on(table.eventId, table.status, table.expiresAt), index("seat_claims_customer_event").on(table.customerId, table.eventId, table.status, table.expiresAt)]);

export const bookingSeats = sqliteTable("booking_seats", {
  seatId: text("seat_id").primaryKey().references(() => seats.id), bookingId: text("booking_id").notNull().references(() => bookings.id), unitPriceMinor: integer("unit_price_minor").notNull(), createdAt: createdAt(),
});

export const tickets = sqliteTable("tickets", {
  id: text("id").primaryKey(), bookingId: text("booking_id").notNull().references(() => bookings.id), seatId: text("seat_id").notNull().unique().references(() => seats.id), status: text("status", { enum: ["valid", "redeemed", "void"] }).notNull().default("valid"), validUntil: integer("valid_until").notNull(), redeemedAt: integer("redeemed_at"), createdAt: createdAt(),
}, (table) => [index("tickets_booking").on(table.bookingId, table.status)]);

export const venueDevices = sqliteTable("venue_devices", {
  id: text("id").primaryKey(), organizerId: text("organizer_id").notNull().references(() => organizers.id), eventId: text("event_id").references(() => events.id), deviceName: text("device_name").notNull(), credentialDigest: text("credential_digest").notNull().unique(), status: text("status", { enum: ["active", "revoked"] }).notNull().default("active"), createdAt: createdAt(), lastUsedAt: integer("last_used_at"),
});

export const paymentAttempts = sqliteTable("payment_attempts", {
  id: text("id").primaryKey(), holdId: text("hold_id").notNull().unique().references(() => holds.id), gateway: text("gateway", { enum: ["razorpay"] }).notNull(), gatewayOrderId: text("gateway_order_id").unique(), gatewayPaymentId: text("gateway_payment_id").unique(), status: text("status", { enum: ["creating", "created", "authorized", "captured", "failed", "unknown", "refund_pending", "refunded"] }).notNull(), amountMinor: integer("amount_minor").notNull(), currency: text("currency").notNull(), receipt: text("receipt").notNull().unique(), gatewayPayload: text("gateway_payload"), createdAt: createdAt(), updatedAt: updatedAt(),
});

export const webhookInbox = sqliteTable("webhook_inbox", {
  eventId: text("event_id").primaryKey(), gateway: text("gateway", { enum: ["razorpay"] }).notNull(), eventType: text("event_type").notNull(), payload: text("payload").notNull(), receivedAt: createdAt(), processedAt: integer("processed_at"), failureReason: text("failure_reason"),
});

export const refundJobs = sqliteTable("refund_jobs", {
  id: text("id").primaryKey(), gatewayPaymentId: text("gateway_payment_id").notNull().unique(), gatewayRefundId: text("gateway_refund_id").unique(), gatewayStatus: text("gateway_status"), bookingId: text("booking_id").references(() => bookings.id), amountMinor: integer("amount_minor").notNull(), reason: text("reason").notNull(), status: text("status", { enum: ["pending", "processing", "completed", "failed", "manual_review"] }).notNull().default("pending"), attemptCount: integer("attempt_count").notNull().default(0), lastError: text("last_error"), createdAt: createdAt(), updatedAt: updatedAt(),
});

export const outboxEvents = sqliteTable("outbox_events", {
  id: integer("id").primaryKey({ autoIncrement: true }), eventId: text("event_id").notNull(), aggregateType: text("aggregate_type").notNull(), aggregateId: text("aggregate_id").notNull(), eventType: text("event_type").notNull(), payload: text("payload").notNull(), createdAt: createdAt(), publishedAt: integer("published_at"), attempts: integer("attempts").notNull().default(0),
}, (table) => [index("outbox_pending").on(table.publishedAt, table.id), uniqueIndex("outbox_aggregate_event").on(table.aggregateType, table.aggregateId, table.eventType)]);

export const idempotencyRecords = sqliteTable("idempotency_records", {
  channelId: text("channel_id").notNull().references(() => partnerChannels.id), idempotencyKey: text("idempotency_key").notNull(), requestDigest: text("request_digest").notNull(), resourceType: text("resource_type").notNull(), resourceId: text("resource_id").notNull(), responseJson: text("response_json").notNull(), createdAt: createdAt(),
}, (table) => [uniqueIndex("idempotency_channel_key").on(table.channelId, table.idempotencyKey)]);

export const adminIdempotency = sqliteTable("admin_idempotency", {
  idempotencyKey: text("idempotency_key").primaryKey(), requestDigest: text("request_digest").notNull(), resourceType: text("resource_type").notNull(), resourceId: text("resource_id").notNull(), createdAt: createdAt(),
});

export const authChallenges = sqliteTable("auth_challenges", {
  id: text("id").primaryKey(), email: text("email").notNull(), emailKey: text("email_key").notNull(), codeDigest: text("code_digest").notNull(), expiresAt: integer("expires_at").notNull(), attempts: integer("attempts").notNull().default(0), consumedAt: integer("consumed_at"), ipKey: text("ip_key").notNull(), createdAt: createdAt(),
}, (table) => [index("auth_challenges_email_created").on(table.emailKey, table.createdAt)]);

export const authRateLimits = sqliteTable("auth_rate_limits", {
  scopeKey: text("scope_key").notNull(), bucket: integer("bucket").notNull(), count: integer("count").notNull().default(0),
}, (table) => [uniqueIndex("auth_rate_bucket").on(table.scopeKey, table.bucket)]);

export const eventQueueSettings = sqliteTable("event_queue_settings", {
  eventId: text("event_id").primaryKey().references(() => events.id), enabled: integer("enabled", { mode: "boolean" }).notNull().default(false), concurrentLimit: integer("concurrent_limit").notNull().default(500), admissionSeconds: integer("admission_seconds").notNull().default(300), pollAfterSeconds: integer("poll_after_seconds").notNull().default(5),
});

export const queueEntries = sqliteTable("queue_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }), eventId: text("event_id").notNull().references(() => events.id), customerId: text("customer_id").notNull(), channelId: text("channel_id").notNull().references(() => partnerChannels.id), status: text("status", { enum: ["waiting", "admitted", "checked_out", "left"] }).notNull(), admittedUntil: integer("admitted_until"), createdAt: createdAt(), updatedAt: updatedAt(),
}, (table) => [uniqueIndex("queue_event_customer_channel").on(table.eventId, table.customerId, table.channelId), index("queue_fifo").on(table.eventId, table.status, table.id)]);
