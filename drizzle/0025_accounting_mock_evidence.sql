CREATE TABLE `accounting_mock_destination` (
	`source_id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`payload` text NOT NULL,
	`destination_id` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounting_mock_destination_destination_id_unique` ON `accounting_mock_destination` (`destination_id`);--> statement-breakpoint
CREATE TABLE `accounting_mock_outbox` (
	`source_id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
