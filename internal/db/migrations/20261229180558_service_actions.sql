-- SPDX-License-Identifier: Elastic-2.0

-- +goose Up
ALTER TABLE actions ADD COLUMN create_folder boolean NOT NULL DEFAULT false,
    ADD COLUMN service_route boolean NOT NULL DEFAULT false;
-- +goose StatementBegin
DO $$
BEGIN
    IF to_regnamespace('service_actions_rollback') IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'service_actions_rollback' AND nspowner = current_user::regrole) THEN
            RAISE EXCEPTION 'rollback schema in use';
        END IF;
        DROP POLICY hold_routes ON actions;
        UPDATE actions a SET create_folder = s.create_folder, service_route = true, lease_expires_at = s.lease, undo_lease_expires_at = s.undo_lease
        FROM service_actions_rollback.routes s WHERE a.id = s.id;
        DROP TABLE service_actions_rollback.routes;
        DROP SCHEMA service_actions_rollback;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
CREATE SCHEMA service_actions_rollback;
REVOKE ALL ON SCHEMA service_actions_rollback FROM PUBLIC, inbox_agent_app;
CREATE TABLE service_actions_rollback.routes (
    id uuid PRIMARY KEY REFERENCES actions(id) ON DELETE CASCADE,
    create_folder boolean NOT NULL, lease timestamptz, undo_lease timestamptz
);
INSERT INTO service_actions_rollback.routes SELECT id, create_folder, lease_expires_at, undo_lease_expires_at FROM actions WHERE service_route;
UPDATE actions SET lease_expires_at = '9999-12-31 00:00:00+00', undo_lease_expires_at = '9999-12-31 00:00:00+00' WHERE service_route;
ALTER TABLE actions DROP COLUMN create_folder, DROP COLUMN service_route;
-- Reserve infinity for account shutdown. Old claim functions respect the finite lease. Hide previews too so a confirmation cannot reset it.
CREATE POLICY hold_routes ON actions AS RESTRICTIVE TO inbox_agent_app
    USING (lease_expires_at IS DISTINCT FROM '9999-12-31 00:00:00+00'::timestamptz);
