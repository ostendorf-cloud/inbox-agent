-- SPDX-License-Identifier: Elastic-2.0

-- name: ExpireServices :exec
SELECT inbox_agent_expire_services(@before::timestamptz);

-- name: ObserveService :execrows
INSERT INTO service_observations (user_id, mailbox_id, sender_id, message_id_hash, first_observed_at)
VALUES (@user_id, @mailbox_id, @sender_id, @message_id_hash, @observed_at)
ON CONFLICT (user_id, mailbox_id, message_id_hash) DO NOTHING;

-- name: ObserveHeaders :exec
-- Process the entire page before any rule tests a service threshold.
WITH headers AS (
    SELECT unnest(@senders::text[]) AS sender, unnest(@hashes::bytea[]) AS identity_hash,
           unnest(@keys::text[]) AS group_key, unnest(@names::text[]) AS display_name,
           unnest(@kinds::text[]) AS kind, unnest(@observed_at::timestamptz[]) AS observed_at
), groups_added AS (
    INSERT INTO services (user_id, mailbox_id, group_key, display_name, kind, last_observed_at)
    SELECT @user_id::uuid, @mailbox_id::uuid, h.group_key, h.display_name, h.kind, max(h.observed_at)
    FROM headers h GROUP BY h.group_key, h.display_name, h.kind
    ON CONFLICT (user_id, mailbox_id, group_key)
    DO UPDATE SET last_observed_at = greatest(services.last_observed_at, excluded.last_observed_at), updated_at = now()
    RETURNING id, group_key
), senders_added AS (
    INSERT INTO service_senders (user_id, mailbox_id, service_id, sender, last_observed_at)
    SELECT @user_id, @mailbox_id, g.id, h.sender, max(h.observed_at)
    FROM headers h JOIN groups_added g ON g.group_key = h.group_key
    GROUP BY g.id, h.sender
    ON CONFLICT (user_id, mailbox_id, sender)
    DO UPDATE SET last_observed_at = greatest(service_senders.last_observed_at, excluded.last_observed_at), updated_at = now()
    RETURNING id, sender
)
INSERT INTO service_observations (user_id, mailbox_id, sender_id, message_id_hash, first_observed_at)
SELECT @user_id, @mailbox_id, s.id, h.identity_hash, least(h.observed_at, (SELECT min(m.created_at) AS earliest FROM messages m WHERE m.user_id = @user_id AND m.mailbox_id = @mailbox_id AND m.message_id_hash = h.identity_hash)) AS first_observed_at
FROM headers h JOIN senders_added s ON s.sender = h.sender
ON CONFLICT (user_id, mailbox_id, message_id_hash) DO NOTHING;

-- name: ListServices :many
SELECT g.id, g.display_name, g.kind, g.folder_override,
    inbox_agent_service_name(g.user_id, g.mailbox_id, g.group_key, g.display_name, g.manual)::text AS service_name,
    ARRAY(SELECT s.sender FROM service_senders s WHERE s.user_id = g.user_id AND s.mailbox_id = g.mailbox_id
        AND s.service_id = g.id ORDER BY s.sender LIMIT 100)::text[] AS senders,
    (SELECT count(*) FROM service_senders s JOIN service_observations o
        ON o.user_id = s.user_id AND o.mailbox_id = s.mailbox_id AND o.sender_id = s.id
        WHERE s.user_id = g.user_id AND s.mailbox_id = g.mailbox_id AND s.service_id = g.id) AS observed
FROM services g
WHERE g.user_id = @user_id AND g.mailbox_id = @mailbox_id AND g.id > @after_id
    AND EXISTS (SELECT FROM service_senders s WHERE s.user_id = g.user_id AND s.mailbox_id = g.mailbox_id
        AND s.service_id = g.id AND (strpos(lower(g.display_name), lower(@search::text)) > 0 OR strpos(s.sender, lower(@search)) > 0))
ORDER BY g.id LIMIT @page_size;

-- name: UpdateService :execrows
UPDATE services SET display_name = @display_name, kind = @kind, folder_override = @folder_override,
    manual = true, updated_at = now()
WHERE user_id = @user_id AND mailbox_id = @mailbox_id AND id = @id;

-- name: SplitService :exec
INSERT INTO services(id,user_id,mailbox_id,group_key,display_name,manual,kind)
VALUES (@id,@user_id,@mailbox_id,@group_key,@display_name,true,'service');

-- name: MoveServiceSenders :execrows
UPDATE service_senders s SET service_id = @destination, manual = true, updated_at = now()
WHERE s.user_id = @user_id AND s.mailbox_id = @mailbox_id AND s.service_id = @source
    AND s.sender = ANY(@senders::text[])
    AND EXISTS (SELECT FROM services g WHERE g.user_id = s.user_id AND g.mailbox_id = s.mailbox_id AND g.id = @destination);

-- name: KnownServiceKeys :many
SELECT group_key FROM services WHERE user_id = @user_id AND mailbox_id = @mailbox_id
    AND group_key = ANY(@keys::text[]) ORDER BY group_key LIMIT 20;

-- name: KnownServiceMail :many
SELECT m.id,m.sender_address,m.message_id_hash,m.created_at FROM messages m
WHERE m.user_id = @user_id AND m.mailbox_id = @mailbox_id AND m.id > @after_id
    AND m.sender_address <> '' AND m.created_at >= @since
    AND NOT EXISTS (SELECT FROM service_observations o WHERE o.user_id = m.user_id AND o.mailbox_id = m.mailbox_id
        AND o.message_id_hash = m.message_id_hash)
ORDER BY m.id LIMIT 200;
