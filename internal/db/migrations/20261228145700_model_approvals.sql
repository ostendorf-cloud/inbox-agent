-- SPDX-License-Identifier: Elastic-2.0
-- +goose Up
REVOKE ALL ON ai_go_version, ai_models, ai_operator_totals, ai_subject_totals, ai_reservations FROM inbox_agent_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_models TO inbox_agent_app;
GRANT SELECT, INSERT, UPDATE ON ai_operator_totals, ai_subject_totals, ai_reservations TO inbox_agent_app;

CREATE TABLE model_approvals (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    choice_hash bytea NOT NULL CHECK (octet_length(choice_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE model_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY person ON model_approvals
    USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);

-- +goose StatementBegin
DO $$
BEGIN
    IF to_regnamespace('approval_rollback') IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'approval_rollback' AND nspowner = current_user::regrole) THEN
            RAISE EXCEPTION 'rollback schema in use';
        END IF;
        DROP TABLE model_approvals;
        ALTER TABLE approval_rollback.model_approvals SET SCHEMA public;
        DROP SCHEMA approval_rollback;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION inbox_agent_clear_models() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    IF OLD.id IS DISTINCT FROM NULLIF(current_setting('app.user_id', true), '')::uuid THEN
        RAISE EXCEPTION 'missing account scope';
    END IF;
    DELETE FROM public.ai_models WHERE subject_id = OLD.id::text;
    DELETE FROM public.ai_reservations WHERE subject_id = OLD.id::text;
    DELETE FROM public.ai_subject_totals WHERE subject_id = OLD.id::text;
    RETURN OLD;
END $$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION inbox_agent_clear_models() FROM PUBLIC;
CREATE TRIGGER clear_models BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION inbox_agent_clear_models();

-- +goose Down
DROP TRIGGER clear_models ON users;
DROP FUNCTION inbox_agent_clear_models();
CREATE SCHEMA approval_rollback;
REVOKE ALL ON SCHEMA approval_rollback FROM PUBLIC, inbox_agent_app;
ALTER TABLE model_approvals SET SCHEMA approval_rollback;
