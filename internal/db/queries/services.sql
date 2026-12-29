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
           unnest(@kinds::text[]) AS kind
), groups_added AS (
    INSERT INTO services (user_id, mailbox_id, group_key, display_name, kind, last_observed_at)
    SELECT DISTINCT @user_id::uuid, @mailbox_id::uuid, h.group_key, h.display_name, h.kind, @observed_at::timestamptz
    FROM headers h
    ON CONFLICT (user_id, mailbox_id, group_key)
    DO UPDATE SET last_observed_at = excluded.last_observed_at, updated_at = now()
    RETURNING id, group_key
), senders_added AS (
    INSERT INTO service_senders (user_id, mailbox_id, service_id, sender, last_observed_at)
    SELECT DISTINCT @user_id, @mailbox_id, g.id, h.sender, @observed_at
    FROM headers h JOIN groups_added g ON g.group_key = h.group_key
    ON CONFLICT (user_id, mailbox_id, sender)
    DO UPDATE SET last_observed_at = excluded.last_observed_at, updated_at = now()
    RETURNING id, sender
)
INSERT INTO service_observations (user_id, mailbox_id, sender_id, message_id_hash, first_observed_at)
SELECT @user_id, @mailbox_id, s.id, h.identity_hash, @observed_at
FROM headers h JOIN senders_added s ON s.sender = h.sender
ON CONFLICT (user_id, mailbox_id, message_id_hash) DO NOTHING;
