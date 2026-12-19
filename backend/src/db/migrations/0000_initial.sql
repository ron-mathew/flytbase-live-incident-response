CREATE TABLE `incidents` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`closed_at` integer,
	`invite_token` text NOT NULL,
	`creator_id` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `incidents_invite_token_unique` ON `incidents` (`invite_token`);
--> statement-breakpoint
CREATE INDEX `incidents_status_idx` ON `incidents` (`status`);
--> statement-breakpoint
CREATE INDEX `incidents_created_at_idx` ON `incidents` (`created_at`);
--> statement-breakpoint
CREATE TABLE `participants` (
	`id` text PRIMARY KEY NOT NULL,
	`incident_id` text NOT NULL,
	`display_name` text NOT NULL,
	`role` text DEFAULT 'responder' NOT NULL,
	`session_token_hash` text NOT NULL,
	`joined_at` integer NOT NULL,
	`left_at` integer,
	`last_seen` integer NOT NULL,
	`connected` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `participants_session_token_hash_unique` ON `participants` (`session_token_hash`);
--> statement-breakpoint
CREATE INDEX `participants_incident_idx` ON `participants` (`incident_id`);
--> statement-breakpoint
CREATE INDEX `participants_token_hash_idx` ON `participants` (`session_token_hash`);
--> statement-breakpoint
CREATE INDEX `participants_active_idx` ON `participants` (`incident_id`, `left_at`);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`incident_id` text NOT NULL,
	`sender_id` text NOT NULL,
	`recipient_id` text,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sender_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recipient_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `messages_incident_idx` ON `messages` (`incident_id`);
--> statement-breakpoint
CREATE INDEX `messages_sender_idx` ON `messages` (`sender_id`);
--> statement-breakpoint
CREATE INDEX `messages_recipient_idx` ON `messages` (`recipient_id`);
--> statement-breakpoint
CREATE INDEX `messages_incident_created_at_idx` ON `messages` (`incident_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE `observations` (
	`id` text PRIMARY KEY NOT NULL,
	`incident_id` text NOT NULL,
	`author_id` text NOT NULL,
	`content` text NOT NULL,
	`latitude` real,
	`longitude` real,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`author_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `observations_incident_idx` ON `observations` (`incident_id`);
--> statement-breakpoint
CREATE INDEX `observations_author_idx` ON `observations` (`author_id`);
--> statement-breakpoint
CREATE TABLE `incident_events` (
	`id` text PRIMARY KEY NOT NULL,
	`incident_id` text NOT NULL,
	`seq` integer NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text,
	`payload` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `incident_events_incident_seq_idx` ON `incident_events` (`incident_id`, `seq`);
--> statement-breakpoint
CREATE UNIQUE INDEX `incident_events_incident_seq_unique` ON `incident_events` (`incident_id`, `seq`);
--> statement-breakpoint
CREATE TABLE `incident_drones` (
	`incident_id` text NOT NULL,
	`drone_id` text NOT NULL,
	`assigned_at` integer NOT NULL,
	`assigned_by` text NOT NULL,
	PRIMARY KEY(`incident_id`, `drone_id`),
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`assigned_by`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `incident_drones_incident_idx` ON `incident_drones` (`incident_id`);
