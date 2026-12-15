-- Slate: 006_attachments.sql
-- Photos sent by visitors during a chat (proposal §4.3). Run after 005_functions.sql.
-- The file is in the private Storage bucket "attachments" (created by Express on first use);
-- this column holds its path. Existing messages keep null. Safe to run twice.
alter table messages add column if not exists attachment_path text;
