-- SPDX-License-Identifier: Elastic-2.0

-- name: EnsureUser :exec
-- Gives an account its row with the settings and the owner of all mail data. The lock on the account
-- keeps a deletion from running in between. Another person's old row can still name an identity that
-- was unlinked, so the row then names the account itself. Nobody signs in through this row.
WITH account AS (
    SELECT a.id, a.email FROM accounts_go.accounts a WHERE a.id = @id AND a.deleted_at IS NULL FOR UPDATE
)
INSERT INTO users (id, issuer, subject, email, locale)
SELECT account.id,
       CASE WHEN taken.found THEN 'accounts-go' ELSE @issuer::text END,
       CASE WHEN taken.found THEN account.id::text ELSE @subject::text END,
       account.email, @locale
FROM account, (SELECT EXISTS (SELECT FROM users u WHERE u.issuer = @issuer AND u.subject = @subject AND u.id <> @id) AS found) taken
ON CONFLICT (id) DO NOTHING;

-- name: GetUser :one
-- A person whose account is being deleted has no row here.
SELECT u.id, a.email, coalesce(p.display_name, '')::text AS name, u.locale, u.time_zone, u.mark_read_on_done, p.picture_version
FROM users u
JOIN accounts_go.accounts a ON a.id = u.id AND a.deleted_at IS NULL
LEFT JOIN accounts_go.account_profiles p ON p.account_id = a.id
WHERE u.id = @id;

-- name: UpdateUserSettings :execrows
UPDATE users SET mark_read_on_done = coalesce(sqlc.narg(mark_read_on_done)::boolean, mark_read_on_done), locale = @locale, time_zone = @time_zone, updated_at = now() WHERE id = @id;

-- name: DeleteUser :exec
DELETE FROM users WHERE id = @id;

-- name: LockIdentityAccount :one
-- Read the identity in a second statement so a wait for this lock cannot leave an old snapshot.
SELECT a.id
FROM accounts_go.oidc_identities i
JOIN accounts_go.accounts a ON a.id = i.account_id AND a.deleted_at IS NULL
WHERE i.issuer = @issuer AND i.subject = @subject
FOR UPDATE OF a;

-- name: IdentityAddress :one
-- The original issuer and subject distinguish two links with the same address. Before EnsureUser
-- or when it had to use the account ID, the original link was created together with the account.
SELECT a.email AS account_email, e.email AS identity_email, e.updated_at AS identity_updated_at,
       (CASE WHEN u.id IS NULL OR u.issuer = 'accounts-go' THEN i.created_at = a.created_at
             ELSE u.issuer = i.issuer AND u.subject = i.subject END)::boolean AS primary_identity
FROM accounts_go.oidc_identities i
JOIN accounts_go.accounts a ON a.id = i.account_id
LEFT JOIN users u ON u.id = a.id
LEFT JOIN accounts_go.oidc_identity_emails e ON e.issuer = i.issuer AND e.subject = i.subject
WHERE i.issuer = @issuer AND i.subject = @subject AND i.account_id = @account_id;

-- name: OriginalIdentity :one
-- The settings row keeps the original sign-in even after it was unlinked.
SELECT EXISTS (SELECT FROM users WHERE id = @id AND issuer = @issuer AND subject = @subject);

-- name: CurrentAddress :one
-- An unlinked original identity no longer supplies an address. While linked, its verified
-- address must agree with the account, even when another account holds the new address.
SELECT EXISTS (
    SELECT FROM accounts_go.accounts a
    LEFT JOIN users u ON u.id = a.id
    WHERE a.id = @id AND a.deleted_at IS NULL AND a.email = @email
      AND NOT EXISTS (
          SELECT FROM accounts_go.oidc_identities i
          JOIN accounts_go.oidc_identity_emails e ON e.issuer = i.issuer AND e.subject = i.subject
          WHERE i.account_id = a.id AND e.email <> a.email
            AND CASE WHEN u.id IS NULL OR u.issuer = 'accounts-go' THEN i.created_at = a.created_at
                     ELSE u.issuer = i.issuer AND u.subject = i.subject END
      )
);

-- name: UpdateAccountAddress :exec
UPDATE accounts_go.accounts SET email_verified_at = CASE WHEN email = @email THEN email_verified_at END, email = @email, email_key = @email_key, updated_at = now() WHERE id = @id;

-- name: SaveIdentityAddress :exec
INSERT INTO accounts_go.oidc_identity_emails (id, issuer, subject, email, created_at, updated_at)
VALUES (@id, @issuer, @subject, @email, @at, @at)
ON CONFLICT (issuer, subject) DO UPDATE SET email = excluded.email, updated_at = excluded.updated_at;

-- name: Notify :exec
SELECT pg_notify(@channel::text, @payload::text);

-- name: LockUser :exec
-- Makes the requests of one person that count and add take turns.
SELECT id FROM users WHERE id = @id FOR UPDATE;

-- name: VerifiedForDeletion :one
SELECT (email_verified_at IS NOT NULL)::boolean FROM accounts_go.accounts
WHERE id = @id AND deleted_at IS NULL;

-- name: LockActiveAccount :one
SELECT id FROM accounts_go.accounts WHERE id = @id AND deleted_at IS NULL FOR SHARE;

-- name: StopAccountJobs :exec
-- Keep the existing claim functions from leasing work while erasure waits for a retry.
WITH boxes AS (
    UPDATE mailboxes SET lease_expires_at = 'infinity' WHERE user_id = @id
), scans AS (
    UPDATE inbox_scans SET lease_expires_at = 'infinity' WHERE user_id = @id AND state = 'running'
), sorting AS (
    UPDATE archive_sorts SET lease_expires_at = 'infinity' WHERE user_id = @id
), cleaning AS (
    UPDATE cleanups SET lease_expires_at = 'infinity' WHERE user_id = @id AND state = 'running'
), runs AS (
    UPDATE rule_runs SET lease_expires_at = 'infinity' WHERE user_id = @id
    AND (state IN ('counting', 'running') OR undo_state = 'running')
)
UPDATE actions SET lease_expires_at = 'infinity', undo_lease_expires_at = 'infinity'
WHERE actions.user_id = @id AND (actions.state = 'confirmed' OR actions.undo_state = 'requested');

-- name: ForgetDeletionProofs :exec
DELETE FROM accounts_go.deletion_challenges WHERE account_id = @id;

-- name: AccountMailLocale :one
SELECT u.locale FROM users u JOIN accounts_go.accounts a ON a.id = u.id
WHERE a.email = @email AND a.deleted_at IS NULL;
