DROP INDEX `event_customer_booking`;--> statement-breakpoint
ALTER TABLE `holds` ADD `request_digest` text NOT NULL;--> statement-breakpoint
ALTER TABLE `refund_jobs` ADD `gateway_refund_id` text;--> statement-breakpoint
ALTER TABLE `refund_jobs` ADD `gateway_status` text;--> statement-breakpoint
ALTER TABLE `refund_jobs` ADD `attempt_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `refund_jobs` ADD `last_error` text;--> statement-breakpoint
CREATE UNIQUE INDEX `refund_jobs_gateway_refund_id_unique` ON `refund_jobs` (`gateway_refund_id`);