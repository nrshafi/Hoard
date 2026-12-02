ALTER TABLE `note_links` ADD `resolved_path` text;--> statement-breakpoint
CREATE INDEX `note_links_resolved_path_idx` ON `note_links` (`resolved_path`);