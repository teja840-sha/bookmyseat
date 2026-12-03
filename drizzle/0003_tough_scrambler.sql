CREATE TABLE `customer_identities` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_subject` text NOT NULL,
	`email_at_link` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_identity_subject` ON `customer_identities` (`provider`,`provider_subject`);--> statement-breakpoint
CREATE UNIQUE INDEX `customer_identity_provider_customer` ON `customer_identities` (`provider`,`customer_id`);