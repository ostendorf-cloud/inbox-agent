-- SPDX-License-Identifier: Elastic-2.0

-- +goose Up
ALTER TABLE users ADD COLUMN mark_read_on_done boolean NOT NULL DEFAULT true;
ALTER TABLE messages ADD COLUMN answered boolean NOT NULL DEFAULT false;
ALTER TABLE actions ADD COLUMN is_done_action boolean NOT NULL DEFAULT false,
    ADD COLUMN done_override boolean NOT NULL DEFAULT false;

CREATE TABLE done_folders (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    mailbox_id uuid NOT NULL,
    key_kind text NOT NULL CHECK (key_kind IN ('sender', 'list')),
    key_value text NOT NULL CHECK (btrim(key_value) <> '' AND length(key_value) <= CASE key_kind WHEN 'sender' THEN 320 ELSE 255 END),
    folder text NOT NULL CHECK (btrim(folder) <> '' AND length(folder) <= 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id) REFERENCES mailboxes(user_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, mailbox_id, key_kind, key_value)
);
ALTER TABLE done_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE done_folders FORCE ROW LEVEL SECURITY;
CREATE POLICY person ON done_folders
    USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON done_folders TO inbox_agent_app;

-- +goose Down
DROP TABLE done_folders;
ALTER TABLE actions DROP COLUMN is_done_action, DROP COLUMN done_override;
ALTER TABLE messages DROP COLUMN answered;
ALTER TABLE users DROP COLUMN mark_read_on_done;
