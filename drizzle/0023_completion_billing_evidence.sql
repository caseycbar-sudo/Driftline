ALTER TABLE `visit_completions` ADD `labels_confirmed` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `payments` ADD `square_customer_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `payments` ADD `receipt_notice_state` text DEFAULT 'legacy_untracked' NOT NULL;
--> statement-breakpoint
ALTER TABLE `payments` ADD `receipt_notice_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `payments` ADD `invoice_notice_state` text DEFAULT 'legacy_untracked' NOT NULL;
--> statement-breakpoint
ALTER TABLE `payments` ADD `invoice_notice_at` text DEFAULT '' NOT NULL;
