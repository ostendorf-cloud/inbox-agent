-- SPDX-License-Identifier: Elastic-2.0

-- +goose Up
ALTER TABLE rule_runs ADD COLUMN sort_by_service boolean NOT NULL DEFAULT false;
ALTER TABLE rule_run_mails ADD COLUMN target text, ADD COLUMN create_folder boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT target_length CHECK (btrim(target) <> '' AND length(target) <= 500) NOT VALID;
ALTER TABLE rule_run_mails VALIDATE CONSTRAINT target_length;
-- +goose StatementBegin
DO $$
BEGIN
    IF to_regnamespace('run_routes_rollback') IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'run_routes_rollback' AND nspowner = current_user::regrole) THEN
            RAISE EXCEPTION 'rollback schema in use';
        END IF;
        DROP POLICY hold_routes ON rule_runs;
        UPDATE rule_runs r SET sort_by_service = true, lease_expires_at = s.lease FROM run_routes_rollback.runs s WHERE r.id = s.id;
        UPDATE rule_run_mails m SET target = s.target, create_folder = s.create_folder
            FROM run_routes_rollback.routes s WHERE m.id = s.id;
        DROP TABLE run_routes_rollback.runs, run_routes_rollback.routes;
        DROP SCHEMA run_routes_rollback;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
CREATE SCHEMA run_routes_rollback;
REVOKE ALL ON SCHEMA run_routes_rollback FROM PUBLIC, inbox_agent_app;
CREATE TABLE run_routes_rollback.runs (id uuid PRIMARY KEY REFERENCES rule_runs(id) ON DELETE CASCADE, lease timestamptz);
CREATE TABLE run_routes_rollback.routes (id uuid PRIMARY KEY REFERENCES rule_run_mails(id) ON DELETE CASCADE,
    target text NOT NULL, create_folder boolean NOT NULL);
INSERT INTO run_routes_rollback.runs SELECT id, lease_expires_at FROM rule_runs WHERE sort_by_service;
UPDATE rule_runs SET lease_expires_at = '9999-12-31 00:00:00+00' WHERE sort_by_service;
INSERT INTO run_routes_rollback.routes SELECT id, target, create_folder FROM rule_run_mails WHERE target IS NOT NULL;
ALTER TABLE rule_runs DROP COLUMN sort_by_service;
ALTER TABLE rule_run_mails DROP COLUMN target, DROP COLUMN create_folder;
-- Reserve infinity for account shutdown. Old claim functions respect the finite lease. Hide previews too so a confirmation cannot reset it.
CREATE POLICY hold_routes ON rule_runs AS RESTRICTIVE TO inbox_agent_app
    USING (lease_expires_at IS DISTINCT FROM '9999-12-31 00:00:00+00'::timestamptz);
