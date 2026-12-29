-- SPDX-License-Identifier: Elastic-2.0

-- +goose Up
ALTER TABLE cleanups ADD CONSTRAINT cleanup_owner UNIQUE (user_id, mailbox_id, id);

CREATE TABLE archive_sorts (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid NOT NULL,
    mailbox_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id) REFERENCES mailboxes(user_id, id) ON DELETE CASCADE,
    source_folder text NOT NULL CHECK (btrim(source_folder) <> '' AND length(source_folder) <= 500),
    uid_validity bigint NOT NULL DEFAULT 0,
    last_uid bigint NOT NULL DEFAULT 0,
    state text NOT NULL DEFAULT 'scan' CHECK (state IN ('scan','resolving','preview','running','done','failed','stopped','undo','undone')),
    processed integer NOT NULL DEFAULT 0,
    attempts integer NOT NULL DEFAULT 0,
    next_run_at timestamptz NOT NULL DEFAULT now(),
    lease_expires_at timestamptz,
    confirmed_at timestamptz,
    finished_at timestamptz,
    error_code text CHECK (length(error_code) BETWEEN 1 AND 64),
    UNIQUE (user_id, mailbox_id, id)
);
ALTER TABLE archive_sorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_sorts FORCE ROW LEVEL SECURITY;
CREATE POLICY person ON archive_sorts
    USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON archive_sorts TO inbox_agent_app;

CREATE TABLE archive_sort_mails (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid NOT NULL,
    mailbox_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id) REFERENCES mailboxes(user_id, id) ON DELETE CASCADE,
    sort_id uuid,
    cleanup_id uuid,
    uid bigint NOT NULL CHECK (uid BETWEEN 1 AND 4294967295),
    message_id_hash bytea NOT NULL CHECK (octet_length(message_id_hash) = 32),
    was_unread boolean NOT NULL,
    target text CHECK (length(target) <= 500 AND btrim(target) <> ''),
    create_folder boolean NOT NULL DEFAULT false,
    state text NOT NULL DEFAULT 'scanned' CHECK (state IN ('scanned','ready','moving','moved','skipped','returned','missing')),
    CHECK ((sort_id IS NULL) <> (cleanup_id IS NULL)),
    FOREIGN KEY (user_id, mailbox_id, sort_id) REFERENCES archive_sorts(user_id, mailbox_id, id) ON DELETE CASCADE,
    CONSTRAINT sort_cleanup_ref FOREIGN KEY (user_id, mailbox_id, cleanup_id) REFERENCES cleanups(user_id, mailbox_id, id) ON DELETE CASCADE,
    UNIQUE (sort_id, uid),
    UNIQUE (cleanup_id, uid)
);
ALTER TABLE archive_sort_mails ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_sort_mails FORCE ROW LEVEL SECURITY;
CREATE POLICY person ON archive_sort_mails
    USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON archive_sort_mails TO inbox_agent_app;

CREATE INDEX sort_mails_by_owner ON archive_sort_mails(user_id, mailbox_id, sort_id);
CREATE INDEX cleanup_mails_by_owner ON archive_sort_mails(user_id, mailbox_id, cleanup_id);
CREATE INDEX archive_due ON archive_sorts(next_run_at, id);
CREATE UNIQUE INDEX one_active_sort ON archive_sorts(mailbox_id)
    WHERE state IN ('scan','resolving','preview','running','undo');

-- +goose StatementBegin
DO $$
BEGIN
    IF to_regnamespace('sort_rollback') IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'sort_rollback' AND nspowner = current_user::regrole) THEN
            RAISE EXCEPTION 'rollback schema in use';
        END IF;
        DROP POLICY hold_routes ON cleanups;
        DROP TABLE archive_sort_mails, archive_sorts;
        ALTER TABLE sort_rollback.archive_sorts SET SCHEMA public;
        ALTER TABLE sort_rollback.archive_sort_mails SET SCHEMA public;
        ALTER TABLE archive_sort_mails DROP CONSTRAINT rollback_cleanup_ref;
        ALTER TABLE archive_sort_mails ADD CONSTRAINT sort_cleanup_ref FOREIGN KEY (user_id, mailbox_id, cleanup_id)
            REFERENCES cleanups(user_id, mailbox_id, id) ON DELETE CASCADE;
        UPDATE cleanups c SET lease_expires_at = s.lease FROM sort_rollback.jobs s WHERE c.id = s.id;
        DROP TABLE sort_rollback.jobs;
        DROP SCHEMA sort_rollback;
    END IF;
END $$;
-- +goose StatementEnd

CREATE FUNCTION inbox_agent_claim_sort(p_now timestamptz, p_until timestamptz)
RETURNS TABLE (id uuid, user_id uuid, mailbox_id uuid)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    UPDATE public.archive_sorts s SET lease_expires_at = p_until, updated_at = now()
    WHERE s.id = (SELECT a.id FROM public.archive_sorts a
        WHERE a.state IN ('scan','resolving','running','undo') AND a.next_run_at <= p_now
        AND (a.lease_expires_at IS NULL OR a.lease_expires_at < p_now)
        ORDER BY a.next_run_at, a.id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING s.id, s.user_id, s.mailbox_id
$$;
CREATE FUNCTION inbox_agent_expire_sorts(p_before timestamptz, p_preview timestamptz)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
AS $$
    DELETE FROM public.archive_sorts WHERE created_at < p_before OR (state = 'preview' AND updated_at < p_preview)
$$;
REVOKE ALL ON FUNCTION inbox_agent_claim_sort(timestamptz,timestamptz), inbox_agent_expire_sorts(timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION inbox_agent_claim_sort(timestamptz,timestamptz), inbox_agent_expire_sorts(timestamptz,timestamptz) TO inbox_agent_app;

-- +goose Down
DROP FUNCTION inbox_agent_claim_sort(timestamptz,timestamptz), inbox_agent_expire_sorts(timestamptz,timestamptz);
CREATE SCHEMA sort_rollback;
REVOKE ALL ON SCHEMA sort_rollback FROM PUBLIC, inbox_agent_app;
CREATE TABLE sort_rollback.jobs (id uuid PRIMARY KEY REFERENCES cleanups(id) ON DELETE CASCADE, lease timestamptz);
INSERT INTO sort_rollback.jobs SELECT id, lease_expires_at FROM cleanups
    WHERE EXISTS (SELECT FROM archive_sort_mails m WHERE m.cleanup_id = cleanups.id);
UPDATE cleanups SET lease_expires_at = '9999-12-31 00:00:00+00' WHERE id IN (SELECT id FROM sort_rollback.jobs);
ALTER TABLE archive_sort_mails DROP CONSTRAINT sort_cleanup_ref;
ALTER TABLE archive_sort_mails ADD CONSTRAINT rollback_cleanup_ref FOREIGN KEY (cleanup_id)
    REFERENCES sort_rollback.jobs(id) ON DELETE CASCADE;
ALTER TABLE archive_sort_mails SET SCHEMA sort_rollback;
ALTER TABLE archive_sorts SET SCHEMA sort_rollback;
ALTER TABLE cleanups DROP CONSTRAINT cleanup_owner;
-- Reserve infinity for account shutdown. Old claim functions respect the finite lease. Hide previews too so a confirmation cannot reset it.
CREATE POLICY hold_routes ON cleanups AS RESTRICTIVE TO inbox_agent_app
    USING (lease_expires_at IS DISTINCT FROM '9999-12-31 00:00:00+00'::timestamptz);
