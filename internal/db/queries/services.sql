-- SPDX-License-Identifier: Elastic-2.0

-- name: ExpireServices :exec
SELECT inbox_agent_expire_services(@before::timestamptz);

-- name: ObserveService :execrows
INSERT INTO service_observations (user_id, mailbox_id, sender_id, message_id_hash, first_observed_at)
VALUES (@user_id, @mailbox_id, @sender_id, @message_id_hash, @observed_at)
ON CONFLICT (user_id, mailbox_id, message_id_hash) DO NOTHING;
