ALTER TABLE `events` ADD `preview_only` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TRIGGER `preview_events_block_holds` BEFORE INSERT ON `holds`
WHEN (SELECT `preview_only` FROM `events` WHERE `id`=NEW.`event_id`)=1
BEGIN SELECT RAISE(ABORT,'preview_only'); END;--> statement-breakpoint
CREATE TRIGGER `preview_events_block_seat_claims` BEFORE INSERT ON `seat_claims`
WHEN (SELECT `preview_only` FROM `events` WHERE `id`=NEW.`event_id`)=1
BEGIN SELECT RAISE(ABORT,'preview_only'); END;--> statement-breakpoint
CREATE TRIGGER `preview_events_block_seat_claim_updates` BEFORE UPDATE ON `seat_claims`
WHEN (SELECT `preview_only` FROM `events` WHERE `id`=NEW.`event_id`)=1
BEGIN SELECT RAISE(ABORT,'preview_only'); END;--> statement-breakpoint
CREATE TRIGGER `preview_events_block_bookings` BEFORE INSERT ON `bookings`
WHEN (SELECT `preview_only` FROM `events` WHERE `id`=NEW.`event_id`)=1
BEGIN SELECT RAISE(ABORT,'preview_only'); END;--> statement-breakpoint
CREATE TRIGGER `preview_events_block_queues` BEFORE INSERT ON `queue_entries`
WHEN (SELECT `preview_only` FROM `events` WHERE `id`=NEW.`event_id`)=1
BEGIN SELECT RAISE(ABORT,'preview_only'); END;--> statement-breakpoint
CREATE TRIGGER `preview_events_block_partner_listings` BEFORE INSERT ON `channel_listings`
WHEN (SELECT `preview_only` FROM `events` WHERE `id`=NEW.`event_id`)=1
BEGIN SELECT RAISE(ABORT,'preview_only'); END;
