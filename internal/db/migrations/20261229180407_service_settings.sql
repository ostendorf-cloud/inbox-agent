-- SPDX-License-Identifier: Elastic-2.0

-- +goose Up
ALTER TABLE mailboxes
    ADD COLUMN sort_by_service boolean NOT NULL DEFAULT false,
    ADD COLUMN service_minimum integer NOT NULL DEFAULT 5,
    ADD COLUMN people_folder text,
    ADD CONSTRAINT positive_minimum CHECK (service_minimum > 0) NOT VALID,
    ADD CONSTRAINT people_name CHECK (btrim(people_folder) <> '' AND length(people_folder) <= 500) NOT VALID;
ALTER TABLE mailboxes VALIDATE CONSTRAINT positive_minimum;
ALTER TABLE mailboxes VALIDATE CONSTRAINT people_name;

-- +goose StatementBegin
DO $$
BEGIN
    IF to_regnamespace('service_settings_rollback') IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'service_settings_rollback' AND nspowner = current_user::regrole) THEN
            RAISE EXCEPTION 'rollback schema in use';
        END IF;
        UPDATE mailboxes m SET sort_by_service = s.enabled AND m.archive_folder IS NOT DISTINCT FROM s.archive_folder,
            service_minimum = s.minimum, people_folder = s.people
        FROM service_settings_rollback.settings s WHERE m.id = s.id;
        DROP TABLE service_settings_rollback.settings;
        DROP SCHEMA service_settings_rollback;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
CREATE SCHEMA service_settings_rollback;
REVOKE ALL ON SCHEMA service_settings_rollback FROM PUBLIC, inbox_agent_app;
CREATE TABLE service_settings_rollback.settings (
    id uuid PRIMARY KEY REFERENCES mailboxes(id) ON DELETE CASCADE,
    enabled boolean NOT NULL, archive_folder text, minimum integer NOT NULL, people text
);
INSERT INTO service_settings_rollback.settings
SELECT id, sort_by_service, archive_folder, service_minimum, people_folder FROM mailboxes;
ALTER TABLE mailboxes DROP COLUMN sort_by_service, DROP COLUMN service_minimum, DROP COLUMN people_folder;
