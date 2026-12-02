-- Hand-written: FTS5 external-content indexes kept in sync by triggers.
-- notes_fts mirrors notes(title, text); pages_fts mirrors edition_pages(text). rowids are the base tables' implicit rowids.
CREATE VIRTUAL TABLE `notes_fts` USING fts5(
  `title`, `text`,
  content='notes', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TRIGGER `notes_fts_ai` AFTER INSERT ON `notes` BEGIN
  INSERT INTO `notes_fts`(rowid, `title`, `text`) VALUES (new.rowid, new.`title`, new.`text`);
END;
--> statement-breakpoint
CREATE TRIGGER `notes_fts_ad` AFTER DELETE ON `notes` BEGIN
  INSERT INTO `notes_fts`(`notes_fts`, rowid, `title`, `text`) VALUES ('delete', old.rowid, old.`title`, old.`text`);
END;
--> statement-breakpoint
CREATE TRIGGER `notes_fts_au` AFTER UPDATE ON `notes` BEGIN
  INSERT INTO `notes_fts`(`notes_fts`, rowid, `title`, `text`) VALUES ('delete', old.rowid, old.`title`, old.`text`);
  INSERT INTO `notes_fts`(rowid, `title`, `text`) VALUES (new.rowid, new.`title`, new.`text`);
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE `pages_fts` USING fts5(
  `text`,
  content='edition_pages', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TRIGGER `pages_fts_ai` AFTER INSERT ON `edition_pages` BEGIN
  INSERT INTO `pages_fts`(rowid, `text`) VALUES (new.rowid, new.`text`);
END;
--> statement-breakpoint
CREATE TRIGGER `pages_fts_ad` AFTER DELETE ON `edition_pages` BEGIN
  INSERT INTO `pages_fts`(`pages_fts`, rowid, `text`) VALUES ('delete', old.rowid, old.`text`);
END;
--> statement-breakpoint
CREATE TRIGGER `pages_fts_au` AFTER UPDATE ON `edition_pages` BEGIN
  INSERT INTO `pages_fts`(`pages_fts`, rowid, `text`) VALUES ('delete', old.rowid, old.`text`);
  INSERT INTO `pages_fts`(rowid, `text`) VALUES (new.rowid, new.`text`);
END;
