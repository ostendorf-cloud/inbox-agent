-- SPDX-License-Identifier: Elastic-2.0
-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION inbox_agent_shared_tokens(subject text) RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM set_config('ai.subject_id', subject, true);
    RETURN COALESCE((SELECT tokens FROM public.ai_subject_totals
        WHERE subject_id = subject AND source = 'operator' AND day = (now() AT TIME ZONE 'UTC')::date), 0);
END $$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION inbox_agent_shared_tokens(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION inbox_agent_shared_tokens(text) TO inbox_agent_app;

-- +goose Down
DROP FUNCTION inbox_agent_shared_tokens(text);
