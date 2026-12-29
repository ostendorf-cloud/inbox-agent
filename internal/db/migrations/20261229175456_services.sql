-- SPDX-License-Identifier: Elastic-2.0

-- +goose Up
CREATE TABLE services (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid NOT NULL,
    mailbox_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id) REFERENCES mailboxes(user_id, id) ON DELETE CASCADE,
    group_key text NOT NULL CHECK (btrim(group_key) <> '' AND length(group_key) <= 500),
    display_name text NOT NULL CHECK (btrim(display_name) <> '' AND length(display_name) <= 320),
    kind text NOT NULL CHECK (kind IN ('service', 'person', 'excluded')),
    folder_override text CHECK (btrim(folder_override) <> '' AND length(folder_override) <= 500),
    manual boolean NOT NULL DEFAULT false,
    last_observed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, mailbox_id, id),
    UNIQUE (user_id, mailbox_id, group_key)
);
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE services FORCE ROW LEVEL SECURITY;
CREATE POLICY person ON services
    USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON services TO inbox_agent_app;

CREATE TABLE service_senders (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid NOT NULL,
    mailbox_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id) REFERENCES mailboxes(user_id, id) ON DELETE CASCADE,
    service_id uuid NOT NULL,
    sender text NOT NULL CHECK (btrim(sender) <> '' AND length(sender) <= 320 AND sender = lower(btrim(sender))),
    manual boolean NOT NULL DEFAULT false,
    last_observed_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id, service_id) REFERENCES services(user_id, mailbox_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, mailbox_id, id),
    UNIQUE (user_id, mailbox_id, sender)
);
ALTER TABLE service_senders ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_senders FORCE ROW LEVEL SECURITY;
CREATE POLICY person ON service_senders
    USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON service_senders TO inbox_agent_app;

CREATE TABLE service_observations (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid NOT NULL,
    mailbox_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id) REFERENCES mailboxes(user_id, id) ON DELETE CASCADE,
    sender_id uuid NOT NULL,
    message_id_hash bytea NOT NULL CHECK (octet_length(message_id_hash) = 32),
    first_observed_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (user_id, mailbox_id, sender_id) REFERENCES service_senders(user_id, mailbox_id, id) ON DELETE CASCADE,
    UNIQUE (user_id, mailbox_id, message_id_hash)
);
ALTER TABLE service_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_observations FORCE ROW LEVEL SECURITY;
CREATE POLICY person ON service_observations
    USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
GRANT SELECT, INSERT ON service_observations TO inbox_agent_app;
REVOKE DELETE ON services, service_senders, service_observations FROM inbox_agent_app;
REVOKE UPDATE ON service_observations FROM inbox_agent_app;

CREATE INDEX service_membership ON service_senders (user_id, mailbox_id, service_id);
CREATE INDEX observations_by_sender ON service_observations (user_id, mailbox_id, sender_id);
CREATE INDEX observations_expire ON service_observations (first_observed_at);

-- +goose StatementBegin
DO $$
BEGIN
    IF to_regnamespace('services_rollback') IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'services_rollback' AND nspowner = current_user::regrole) THEN
            RAISE EXCEPTION 'rollback schema in use';
        END IF;
        DROP TABLE service_observations, service_senders, services;
        ALTER TABLE services_rollback.services SET SCHEMA public;
        ALTER TABLE services_rollback.service_senders SET SCHEMA public;
        ALTER TABLE services_rollback.service_observations SET SCHEMA public;
        DROP SCHEMA services_rollback;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION inbox_agent_expire_services(p_before timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    DELETE FROM public.service_observations WHERE first_observed_at < p_before;
    DELETE FROM public.service_senders s WHERE NOT s.manual AND s.last_observed_at < p_before
        AND NOT EXISTS (SELECT FROM public.service_observations o WHERE o.sender_id = s.id);
    DELETE FROM public.services g WHERE NOT g.manual AND g.last_observed_at < p_before
        AND NOT EXISTS (SELECT FROM public.service_senders s WHERE s.service_id = g.id);
END $$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION inbox_agent_expire_services(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION inbox_agent_expire_services(timestamptz) TO inbox_agent_app;

-- A generated name must identify one service across the whole mailbox,
-- including entries outside the current search or page. Reserve known names
-- even before the first message from their canonical domain arrives.
CREATE FUNCTION inbox_agent_service_name(p_user uuid, p_mailbox uuid, p_key text, p_name text, p_manual boolean)
RETURNS text LANGUAGE sql STABLE STRICT SECURITY INVOKER SET search_path = pg_catalog AS $$
    WITH candidate AS (SELECT regexp_replace(lower(p_name), '[[:punct:][:space:]]', '', 'g') AS stem)
    SELECT CASE
        WHEN p_manual THEN p_name
        WHEN stem IN ('github','linkedin','amazon') AND p_key <> 'domain:' || stem || '.com' THEN ''
        WHEN EXISTS (SELECT FROM public.services other
            WHERE other.user_id = p_user AND other.mailbox_id = p_mailbox AND other.group_key <> p_key
            AND other.kind = 'service' AND other.folder_override IS NULL
            AND regexp_replace(lower(other.display_name), '[[:punct:][:space:]]', '', 'g') = stem) THEN ''
        ELSE p_name END
    FROM candidate
$$;
REVOKE ALL ON FUNCTION inbox_agent_service_name(uuid,uuid,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION inbox_agent_service_name(uuid,uuid,text,text,boolean) TO inbox_agent_app;

-- +goose Down
DROP FUNCTION inbox_agent_service_name(uuid,uuid,text,text,boolean);
DROP FUNCTION inbox_agent_expire_services(timestamptz);
CREATE SCHEMA services_rollback;
REVOKE ALL ON SCHEMA services_rollback FROM PUBLIC, inbox_agent_app;
ALTER TABLE service_observations SET SCHEMA services_rollback;
ALTER TABLE service_senders SET SCHEMA services_rollback;
ALTER TABLE services SET SCHEMA services_rollback;
