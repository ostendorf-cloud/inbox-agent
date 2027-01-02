-- SPDX-License-Identifier: Elastic-2.0

-- name: StartSort :execrows
INSERT INTO archive_sorts(user_id, mailbox_id, source_folder, created_at, updated_at, next_run_at)
SELECT user_id, id, archive_folder, sqlc.arg(started)::timestamptz, sqlc.arg(started), sqlc.arg(started) FROM mailboxes b
WHERE b.user_id = sqlc.arg(user_id) AND b.id = sqlc.arg(mailbox_id) AND archive_folder = sqlc.arg(source) AND sort_by_service
ON CONFLICT DO NOTHING;

-- name: ChangeSort :execrows
UPDATE archive_sorts SET state = sqlc.arg(new_state)::text, lease_expires_at = NULL, next_run_at = sqlc.arg(at_time)::timestamptz,
    updated_at = sqlc.arg(at_time), confirmed_at = CASE WHEN sqlc.arg(new_state) = 'running' THEN sqlc.arg(at_time) ELSE confirmed_at END,
    attempts = 0, error_code = NULL
WHERE user_id = sqlc.arg(user_id) AND mailbox_id = sqlc.arg(mailbox_id) AND id = sqlc.arg(id) AND
    ((sqlc.arg(new_state) = 'running' AND state = 'preview' AND updated_at >= sqlc.arg(at_time)::timestamptz - interval '1 day')
     OR (sqlc.arg(new_state) = 'stopped' AND state IN ('scan','resolving','preview','running','undo'))
     OR (sqlc.arg(new_state) = 'undo' AND state IN ('failed','stopped','done') AND confirmed_at IS NOT NULL));

-- name: ClaimSort :many
SELECT id::uuid AS id, user_id::uuid AS user_id, mailbox_id::uuid AS mailbox_id
FROM inbox_agent_claim_sort(sqlc.arg(at_time)::timestamptz,sqlc.arg(lease_until)::timestamptz);

-- name: ExpireSorts :exec
SELECT inbox_agent_expire_sorts(sqlc.arg(before)::timestamptz,sqlc.arg(previews)::timestamptz);

-- name: LatestSort :one
SELECT a.id, a.state, a.error_code, count(m.id) AS total,
    count(m.id) FILTER (WHERE m.state = 'moved') AS moved,
    (a.confirmed_at IS NOT NULL AND a.state IN ('failed','stopped','done') AND
        count(m.id) FILTER (WHERE m.state IN ('moving','moved')) > 0)::boolean AS can_undo,
    count(m.id) FILTER (WHERE m.state IN ('skipped','missing')) AS skipped,
    count(m.id) FILTER (WHERE m.state = 'returned') AS returned
FROM archive_sorts a LEFT JOIN archive_sort_mails m ON m.sort_id = a.id AND m.user_id = a.user_id
WHERE a.user_id = sqlc.arg(user_id) AND a.mailbox_id = sqlc.arg(mailbox_id)
GROUP BY a.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1;

-- name: SortCounts :many
SELECT target, bool_or(create_folder)::boolean AS create_folder, count(*) AS total FROM archive_sort_mails
WHERE user_id = sqlc.arg(user_id) AND sort_id = sqlc.arg(sort_id) AND target IS NOT NULL
GROUP BY target ORDER BY target LIMIT 1000;

-- name: SortWork :one
SELECT source_folder, state, uid_validity, last_uid, attempts FROM archive_sorts
WHERE user_id = sqlc.arg(user_id) AND id = sqlc.arg(id) AND lease_expires_at = sqlc.arg(lease_expires_at);

-- name: ReleaseSort :exec
UPDATE archive_sorts SET lease_expires_at = NULL, next_run_at = sqlc.arg(next_run_at), attempts = sqlc.arg(attempts),
    state = sqlc.arg(state), error_code = sqlc.arg(error_code), updated_at = sqlc.arg(at_time)::timestamptz, uid_validity = sqlc.arg(uid_validity),
    last_uid = sqlc.arg(last_uid), processed = processed + sqlc.arg(amount)::integer,
    finished_at = CASE WHEN sqlc.arg(state) IN ('done','undone','failed') THEN sqlc.arg(at_time) ELSE finished_at END
WHERE user_id = sqlc.arg(user_id) AND id = sqlc.arg(id) AND lease_expires_at = sqlc.arg(lease_expires_at);

-- name: AddSortPage :exec
INSERT INTO archive_sort_mails(user_id,mailbox_id,sort_id,uid,message_id_hash,was_unread)
SELECT sqlc.arg(user_id)::uuid,sqlc.arg(mailbox_id)::uuid,sqlc.arg(sort_id)::uuid,unnest(sqlc.arg(uids)::bigint[]),unnest(sqlc.arg(hashes)::bytea[]),unnest(sqlc.arg(unread)::boolean[])
ON CONFLICT (sort_id,uid) DO NOTHING;

-- name: SortPage :many
SELECT id, uid, message_id_hash, was_unread, target, create_folder, state
FROM archive_sort_mails WHERE user_id = sqlc.arg(user_id) AND sort_id = sqlc.arg(sort_id) AND state = ANY(sqlc.arg(states)::text[])
ORDER BY uid LIMIT 100;

-- name: RecordSort :exec
WITH page AS (
    SELECT unnest(sqlc.arg(ids)::uuid[]) AS id, unnest(sqlc.arg(targets)::text[]) AS target, unnest(sqlc.arg(creates)::boolean[]) AS create_folder,
        unnest(sqlc.arg(states)::text[]) AS state, unnest(sqlc.arg(was_unreads)::boolean[]) AS was_unread
)
UPDATE archive_sort_mails m SET target = nullif(p.target,''), create_folder = p.create_folder,
    was_unread = CASE WHEN m.state = 'ready' AND p.state = 'moving' THEN p.was_unread ELSE m.was_unread END,
    state = p.state, updated_at = now()
FROM page p WHERE m.user_id = sqlc.arg(user_id) AND (m.sort_id = sqlc.narg(sort_id)::uuid OR m.cleanup_id = sqlc.narg(cleanup_id)::uuid) AND m.id = p.id;

-- name: SortRoutes :many
WITH headers AS (
    SELECT unnest(sqlc.arg(senders)::text[]) AS sender, unnest(sqlc.arg(lists)::text[]) AS list_key, unnest(sqlc.arg(uids)::bigint[]) AS uid
)
SELECT h.uid::bigint AS uid, dl.folder AS list_folder, ds.folder AS sender_folder, g.folder_override,
       coalesce(g.kind, '')::text AS service_kind, coalesce(inbox_agent_service_name(g.user_id, g.mailbox_id, g.group_key, g.display_name, g.manual), '')::text AS service_name,
       (SELECT count(*) FROM service_senders members JOIN service_observations obs
        ON obs.user_id = members.user_id AND obs.mailbox_id = members.mailbox_id AND obs.sender_id = members.id
        WHERE members.user_id = sqlc.arg(user_id)::uuid AND members.mailbox_id = sqlc.arg(mailbox_id)::uuid AND members.service_id = g.id) AS service_count
FROM headers h
LEFT JOIN service_senders ss ON ss.user_id = sqlc.arg(user_id) AND ss.mailbox_id = sqlc.arg(mailbox_id) AND ss.sender = lower(btrim(h.sender))
LEFT JOIN services g ON g.user_id = sqlc.arg(user_id) AND g.mailbox_id = sqlc.arg(mailbox_id) AND g.id = ss.service_id
LEFT JOIN done_folders dl ON dl.user_id = sqlc.arg(user_id) AND dl.mailbox_id = sqlc.arg(mailbox_id) AND dl.key_kind = 'list' AND dl.key_value = lower(btrim(h.list_key)) AND dl.enabled
LEFT JOIN done_folders ds ON ds.user_id = sqlc.arg(user_id) AND ds.mailbox_id = sqlc.arg(mailbox_id) AND ds.key_kind = 'sender' AND ds.key_value = lower(btrim(h.sender)) AND ds.enabled
ORDER BY h.uid LIMIT 100;

-- name: SortSample :many
SELECT s.source_folder,s.uid_validity,m.uid,m.message_id_hash
FROM archive_sorts s JOIN archive_sort_mails m ON m.sort_id = s.id AND m.user_id = s.user_id AND m.mailbox_id = s.mailbox_id
WHERE s.user_id = @user_id AND s.id = @id AND s.state = 'preview' AND m.state = 'ready'
ORDER BY m.uid DESC LIMIT 5;
