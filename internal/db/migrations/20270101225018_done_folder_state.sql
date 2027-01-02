-- SPDX-License-Identifier: Elastic-2.0

-- +goose Up
ALTER TABLE done_folders ADD COLUMN enabled boolean NOT NULL DEFAULT true;

-- +goose StatementBegin
DO $$
BEGIN
    IF to_regnamespace('done_folders_rollback') IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'done_folders_rollback' AND nspowner = current_user::regrole) THEN
            RAISE EXCEPTION 'rollback schema in use';
        END IF;
        -- A folder that was remembered again after the rollback stays on.
        UPDATE done_folders d SET enabled = false
        FROM done_folders_rollback.disabled s WHERE d.id = s.id AND d.updated_at <= s.created_at;
        DROP TABLE done_folders_rollback.disabled;
        DROP SCHEMA done_folders_rollback;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
-- The program before this migration does not know the state and uses every remembered folder.
CREATE SCHEMA done_folders_rollback;
REVOKE ALL ON SCHEMA done_folders_rollback FROM PUBLIC, inbox_agent_app;
CREATE TABLE done_folders_rollback.disabled (
    id uuid PRIMARY KEY REFERENCES done_folders(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO done_folders_rollback.disabled (id) SELECT id FROM done_folders WHERE NOT enabled;
ALTER TABLE done_folders DROP COLUMN enabled;
