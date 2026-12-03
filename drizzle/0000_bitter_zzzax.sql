CREATE TABLE `admin_idempotency` (
	`idempotency_key` text PRIMARY KEY NOT NULL,
	`request_digest` text NOT NULL,
	`resource_type` text NOT NULL,
	`resource_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `auth_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`email_key` text NOT NULL,
	`code_digest` text NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`consumed_at` integer,
	`ip_key` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_challenges_email_created` ON `auth_challenges` (`email_key`,`created_at`);--> statement-breakpoint
CREATE TABLE `auth_rate_limits` (
	`scope_key` text NOT NULL,
	`bucket` integer NOT NULL,
	`count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_rate_bucket` ON `auth_rate_limits` (`scope_key`,`bucket`);--> statement-breakpoint
CREATE TABLE `booking_seats` (
	`seat_id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`unit_price_minor` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`hold_id` text NOT NULL,
	`event_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`currency` text NOT NULL,
	`subtotal_minor` integer NOT NULL,
	`fee_minor` integer NOT NULL,
	`tax_minor` integer NOT NULL,
	`total_minor` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`hold_id`) REFERENCES `holds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`channel_id`) REFERENCES `partner_channels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_hold_id_unique` ON `bookings` (`hold_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `event_customer_booking` ON `bookings` (`event_id`,`customer_id`);--> statement-breakpoint
CREATE TABLE `channel_listings` (
	`channel_id` text NOT NULL,
	`event_id` text NOT NULL,
	`pool_id` text NOT NULL,
	`external_listing_ref` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `partner_channels`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pool_id`) REFERENCES `inventory_pools`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channel_event_listing` ON `channel_listings` (`channel_id`,`event_id`);--> statement-breakpoint
CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`email_key` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_email_key_unique` ON `customers` (`email_key`);--> statement-breakpoint
CREATE TABLE `event_queue_settings` (
	`event_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`concurrent_limit` integer DEFAULT 500 NOT NULL,
	`admission_seconds` integer DEFAULT 300 NOT NULL,
	`poll_after_seconds` integer DEFAULT 5 NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`organizer_id` text NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`category` text,
	`poster_url` text,
	`venue_name` text NOT NULL,
	`venue_address` text DEFAULT '' NOT NULL,
	`city` text NOT NULL,
	`starts_at` integer NOT NULL,
	`doors_at` integer,
	`sales_open_at` integer,
	`sales_close_at` integer,
	`cancellation_policy` text DEFAULT '' NOT NULL,
	`currency` text DEFAULT 'INR' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`inventory_mode` text DEFAULT 'central' NOT NULL,
	`seat_map_version` integer DEFAULT 1 NOT NULL,
	`max_seats_per_user` integer DEFAULT 10 NOT NULL,
	`hold_seconds` integer DEFAULT 300 NOT NULL,
	`service_fee_bps` integer DEFAULT 0 NOT NULL,
	`gst_bps` integer DEFAULT 0 NOT NULL,
	`queue_enabled` integer DEFAULT false NOT NULL,
	`concurrent_checkout_limit` integer DEFAULT 500 NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`organizer_id`) REFERENCES `organizers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_slug_unique` ON `events` (`slug`);--> statement-breakpoint
CREATE INDEX `events_city_status_date` ON `events` (`city`,`status`,`starts_at`);--> statement-breakpoint
CREATE TABLE `holds` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`idempotency_key` text NOT NULL,
	`seat_map_version` integer NOT NULL,
	`currency` text NOT NULL,
	`subtotal_minor` integer NOT NULL,
	`fee_minor` integer NOT NULL,
	`tax_minor` integer NOT NULL,
	`total_minor` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`channel_id`) REFERENCES `partner_channels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hold_channel_idempotency` ON `holds` (`channel_id`,`idempotency_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_active_hold_per_customer_event` ON `holds` (`customer_id`,`event_id`) WHERE status='active';--> statement-breakpoint
CREATE INDEX `holds_expiry` ON `holds` (`status`,`expires_at`);--> statement-breakpoint
CREATE TABLE `idempotency_records` (
	`channel_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_digest` text NOT NULL,
	`resource_type` text NOT NULL,
	`resource_id` text NOT NULL,
	`response_json` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `partner_channels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idempotency_channel_key` ON `idempotency_records` (`channel_id`,`idempotency_key`);--> statement-breakpoint
CREATE TABLE `inventory_pools` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`venue_inventory_ref` text,
	`seat_map_version` integer NOT NULL,
	`authority` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_pool_authority` ON `inventory_pools` (`event_id`,`authority`);--> statement-breakpoint
CREATE TABLE `organizers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `outbox_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` text NOT NULL,
	`aggregate_type` text NOT NULL,
	`aggregate_id` text NOT NULL,
	`event_type` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`published_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `outbox_pending` ON `outbox_events` (`published_at`,`id`);--> statement-breakpoint
CREATE TABLE `partner_channels` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `partner_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`credential_digest` text NOT NULL,
	`scopes` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`channel_id`) REFERENCES `partner_channels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `partner_credentials_credential_digest_unique` ON `partner_credentials` (`credential_digest`);--> statement-breakpoint
CREATE TABLE `payment_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`hold_id` text NOT NULL,
	`gateway` text NOT NULL,
	`gateway_order_id` text,
	`gateway_payment_id` text,
	`status` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`receipt` text NOT NULL,
	`gateway_payload` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`hold_id`) REFERENCES `holds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_attempts_hold_id_unique` ON `payment_attempts` (`hold_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payment_attempts_gateway_order_id_unique` ON `payment_attempts` (`gateway_order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payment_attempts_gateway_payment_id_unique` ON `payment_attempts` (`gateway_payment_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payment_attempts_receipt_unique` ON `payment_attempts` (`receipt`);--> statement-breakpoint
CREATE TABLE `queue_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`status` text NOT NULL,
	`admitted_until` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`channel_id`) REFERENCES `partner_channels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `queue_event_customer_channel` ON `queue_entries` (`event_id`,`customer_id`,`channel_id`);--> statement-breakpoint
CREATE INDEX `queue_fifo` ON `queue_entries` (`event_id`,`status`,`id`);--> statement-breakpoint
CREATE TABLE `refund_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`gateway_payment_id` text NOT NULL,
	`booking_id` text,
	`amount_minor` integer NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refund_jobs_gateway_payment_id_unique` ON `refund_jobs` (`gateway_payment_id`);--> statement-breakpoint
CREATE TABLE `seat_claims` (
	`seat_id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`hold_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`status` text NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`hold_id`) REFERENCES `holds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`channel_id`) REFERENCES `partner_channels`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `seat_claims_event_status_expiry` ON `seat_claims` (`event_id`,`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `seat_claims_customer_event` ON `seat_claims` (`customer_id`,`event_id`,`status`,`expires_at`);--> statement-breakpoint
CREATE TABLE `seats` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`section_name` text NOT NULL,
	`row_label` text NOT NULL,
	`seat_number` integer NOT NULL,
	`price_minor` integer NOT NULL,
	`currency` text DEFAULT 'INR' NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`z` real DEFAULT 0 NOT NULL,
	`accessible` integer DEFAULT false NOT NULL,
	`seat_type` text DEFAULT 'standard' NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_section_row_seat` ON `seats` (`event_id`,`section_name`,`row_label`,`seat_number`);--> statement-breakpoint
CREATE INDEX `seats_event_section_row` ON `seats` (`event_id`,`section_name`,`row_label`,`seat_number`);--> statement-breakpoint
CREATE TABLE `tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`seat_id` text NOT NULL,
	`status` text DEFAULT 'valid' NOT NULL,
	`valid_until` integer NOT NULL,
	`redeemed_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tickets_seat_id_unique` ON `tickets` (`seat_id`);--> statement-breakpoint
CREATE INDEX `tickets_booking` ON `tickets` (`booking_id`,`status`);--> statement-breakpoint
CREATE TABLE `venue_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`organizer_id` text NOT NULL,
	`event_id` text,
	`device_name` text NOT NULL,
	`credential_digest` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`organizer_id`) REFERENCES `organizers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_devices_credential_digest_unique` ON `venue_devices` (`credential_digest`);--> statement-breakpoint
CREATE TABLE `webhook_inbox` (
	`event_id` text PRIMARY KEY NOT NULL,
	`gateway` text NOT NULL,
	`event_type` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`processed_at` integer,
	`failure_reason` text
);
--> statement-breakpoint
CREATE TRIGGER `seat_claims_validate_insert` BEFORE INSERT ON `seat_claims`
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM `seat_claims` c WHERE c.`seat_id`=NEW.`seat_id`
      AND (c.`status`='booked' OR (c.`status`='held' AND c.`expires_at`>unixepoch()))
  ) THEN RAISE(ABORT,'seat_unavailable') END;

  SELECT CASE WHEN (SELECT `queue_enabled` FROM `events` WHERE `id`=NEW.`event_id`)=1 AND NOT EXISTS (
    SELECT 1 FROM `queue_entries` q WHERE q.`event_id`=NEW.`event_id` AND q.`customer_id`=NEW.`customer_id`
      AND q.`channel_id`=NEW.`channel_id` AND q.`status`='admitted' AND q.`admitted_until`>unixepoch()
  ) THEN RAISE(ABORT,'admission_required') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM `seats` s JOIN `holds` h ON h.`id`=NEW.`hold_id`
    WHERE s.`id`=NEW.`seat_id` AND s.`event_id`=NEW.`event_id`
      AND h.`event_id`=NEW.`event_id` AND h.`customer_id`=NEW.`customer_id`
      AND h.`channel_id`=NEW.`channel_id` AND h.`status`='active'
      AND h.`expires_at`>unixepoch()
  ) THEN RAISE(ABORT,'invalid_or_expired_hold') END;

  SELECT CASE WHEN NEW.`status`='held' AND (
    SELECT count(*) FROM `seat_claims` c
    WHERE c.`customer_id`=NEW.`customer_id` AND c.`event_id`=NEW.`event_id`
      AND (c.`status`='booked' OR (c.`status`='held' AND c.`expires_at`>unixepoch()))
  ) >= (SELECT `max_seats_per_user` FROM `events` WHERE `id`=NEW.`event_id`)
  THEN RAISE(ABORT,'seat_limit_reached') END;
END;
