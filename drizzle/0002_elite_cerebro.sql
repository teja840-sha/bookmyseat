ALTER TABLE `events` ADD `ends_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_aggregate_event` ON `outbox_events` (`aggregate_type`,`aggregate_id`,`event_type`);