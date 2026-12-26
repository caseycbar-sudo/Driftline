CREATE TABLE `chef_applications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`full_name` text NOT NULL,
	`email` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`town` text NOT NULL,
	`experience` text NOT NULL,
	`availability` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reviewed_by` text DEFAULT '' NOT NULL,
	`reviewed_at` text DEFAULT '' NOT NULL,
	`classification` text DEFAULT 'unreviewed' NOT NULL,
	`classification_reviewed_by` text DEFAULT '' NOT NULL,
	`classification_reviewed_at` text DEFAULT '' NOT NULL,
	`tax_document_status` text DEFAULT 'not_reviewed' NOT NULL,
	`tax_status_reviewed_by` text DEFAULT '' NOT NULL,
	`tax_status_reviewed_at` text DEFAULT '' NOT NULL,
	`credentials_status` text DEFAULT 'not_reviewed' NOT NULL,
	`orientation_status` text DEFAULT 'not_started' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `chef_applications_status_created_idx` ON `chef_applications` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `chef_applications_email_created_idx` ON `chef_applications` (`email`,`created_at`);