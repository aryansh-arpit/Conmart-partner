-- Admin mobile API. Bearer tokens are staff_sessions rows and are revoked by deleting the row.
-- Additive only: CMS pages gain a published flag. Existing page text is left as it is.
ALTER TABLE `cms_pages` ADD `published` integer NOT NULL DEFAULT 1;
