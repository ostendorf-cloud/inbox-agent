-- SPDX-License-Identifier: Elastic-2.0

-- name: CountMailboxes :one
SELECT count(*) FROM mailboxes WHERE user_id = @user_id;

-- name: InsertMailbox :exec
INSERT INTO mailboxes (id, user_id, name, host, port, security, username, password, key_id, archive_folder, move_supported, next_sync_at,
                       drafts_folder)
VALUES (@id, @user_id, @name, @host, @port, @security, @username, @password, @key_id, @archive_folder, @move_supported, @next_sync_at,
        @drafts_folder);

-- name: ListMailboxes :many
SELECT id, user_id, name, host, port, security, username, password, key_id, state, archive_folder, proposal_folders, move_supported,
       uid_validity, last_uid, next_sync_at, lease_expires_at, last_synced_at, actions_paused_until, error_code, created_at, updated_at,
       drafts_folder, sender_address, sort_by_service, service_minimum, people_folder
FROM mailboxes WHERE user_id = @user_id ORDER BY id LIMIT 100;

-- name: GetMailbox :one
SELECT id, user_id, name, host, port, security, username, password, key_id, state, archive_folder, proposal_folders, move_supported,
       uid_validity, last_uid, next_sync_at, lease_expires_at, last_synced_at, actions_paused_until, error_code, created_at, updated_at,
       drafts_folder, sender_address, sort_by_service, service_minimum, people_folder
FROM mailboxes WHERE user_id = @user_id AND id = @id;

-- name: UpdateMailboxSettings :execrows
UPDATE mailboxes SET
    sort_by_service = CASE WHEN @set_sort::boolean THEN @sort_by_service
        WHEN @set_archive_folder::boolean AND archive_folder IS DISTINCT FROM sqlc.narg(archive_folder) THEN false
        ELSE sort_by_service END,
    service_minimum = coalesce(sqlc.narg(service_minimum)::integer, service_minimum),
    people_folder = CASE WHEN @set_people::boolean THEN sqlc.narg(people_folder) ELSE people_folder END,
    name = CASE WHEN @set_name::boolean THEN @name ELSE name END,
    archive_folder = CASE WHEN @set_archive_folder::boolean THEN sqlc.narg(archive_folder) ELSE archive_folder END,
    proposal_folders = CASE WHEN @set_proposal_folders::boolean THEN @proposal_folders ELSE proposal_folders END,
    drafts_folder = CASE WHEN @set_drafts_folder::boolean THEN sqlc.narg(drafts_folder) ELSE drafts_folder END,
    sender_address = CASE WHEN @set_sender_address::boolean THEN sqlc.narg(sender_address) ELSE sender_address END,
    updated_at = now()
WHERE user_id = @user_id AND id = @id
  AND (NOT @set_sort OR NOT @sort_by_service OR (
      (@set_archive_folder OR archive_folder IS NOT DISTINCT FROM sqlc.narg(archive_folder))
      AND (@set_people OR people_folder IS NOT DISTINCT FROM sqlc.narg(people_folder))
  ));

-- name: UpdateMailboxPassword :execrows
UPDATE mailboxes SET password = @password, key_id = @key_id, state = 'active', error_code = NULL,
       actions_paused_until = NULL, next_sync_at = @next_sync_at, updated_at = now()
WHERE user_id = @user_id AND id = @id;

-- name: DeleteMailbox :execrows
DELETE FROM mailboxes WHERE user_id = @user_id AND id = @id;

-- name: SyncMailboxNow :execrows
UPDATE mailboxes SET next_sync_at = @now, updated_at = now()
WHERE user_id = @user_id AND id = @id AND state = 'active';

-- name: RenewMailboxLease :exec
UPDATE mailboxes SET lease_expires_at = @lease_expires_at, updated_at = now() WHERE user_id = @user_id AND id = @id;

-- name: SaveMailboxPosition :exec
UPDATE mailboxes SET uid_validity = @uid_validity, last_uid = @last_uid, last_synced_at = @last_synced_at,
       move_supported = @move_supported, archive_folder = coalesce(archive_folder, sqlc.narg('found_archive_folder')),
       drafts_folder = coalesce(drafts_folder, sqlc.narg('found_drafts_folder')),
       error_code = NULL, updated_at = now()
WHERE user_id = @user_id AND id = @id;

-- name: ReleaseMailbox :exec
-- A request to sync that arrived during the run is kept: it set next_sync_at after the run began.
UPDATE mailboxes SET lease_expires_at = NULL,
       next_sync_at = CASE WHEN next_sync_at > @run_started THEN next_sync_at ELSE @next_sync_at END,
       error_code = @error_code, updated_at = now()
WHERE user_id = @user_id AND id = @id;

-- name: FailMailboxSignIn :execrows
-- Only while the stored password is the one that was refused: the person may have entered a new one.
UPDATE mailboxes SET state = 'sign_in_failed', error_code = 'sign_in_failed', lease_expires_at = NULL, updated_at = now()
WHERE user_id = @user_id AND id = @id AND password = @password;

-- name: PauseMailboxActions :exec
-- Without a time, the mailbox counts as one that never failed.
UPDATE mailboxes SET actions_paused_until = @until, updated_at = now() WHERE user_id = @user_id AND id = @id;

-- name: ClaimMailbox :many
SELECT id::uuid AS id, user_id::uuid AS user_id FROM inbox_agent_claim_mailbox(@now::timestamptz, @lease_until::timestamptz);
