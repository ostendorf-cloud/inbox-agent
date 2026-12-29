-- SPDX-License-Identifier: Elastic-2.0

-- name: AccountImportComplete :one
SELECT EXISTS (SELECT FROM accounts_go.account_imports WHERE name = 'legacy_users');

-- name: RecordAccountImport :exec
INSERT INTO accounts_go.account_imports (id, name) VALUES (@id, 'legacy_users');

-- name: CountServerConnections :one
-- Counts the connections of the server to this database. Every running server holds at least one.
SELECT count(*) FROM pg_catalog.pg_stat_activity
WHERE datname = current_database() AND usename = 'inbox_agent_app' AND pid <> pg_backend_pid();

-- name: AccountsExist :one
SELECT EXISTS (SELECT FROM accounts_go.accounts);

-- name: ListLegacyUsers :many
SELECT id, issuer, subject, email, name, created_at, updated_at FROM users ORDER BY id;

-- name: ImportAccount :exec
INSERT INTO accounts_go.accounts (id, email, email_key, created_at, updated_at)
VALUES (@id, @email, @email_key, @created_at, @updated_at);

-- name: ImportIdentity :exec
INSERT INTO accounts_go.oidc_identities (issuer, subject, account_id, created_at)
VALUES (@issuer, @subject, @account_id, @created_at);

-- name: ImportIdentityEmail :exec
INSERT INTO accounts_go.oidc_identity_emails (id, issuer, subject, email, created_at, updated_at)
VALUES (@id, @issuer, @subject, @email, @created_at, @updated_at);

-- name: ImportProfile :exec
INSERT INTO accounts_go.account_profiles (id, account_id, display_name, created_at, updated_at)
VALUES (@id, @account_id, @display_name::text, now(), now());

-- name: CountUnmatchedUsers :one
-- Counts the people whose account or identity differs from the old row, in both directions.
SELECT (SELECT count(*) FROM users u WHERE NOT EXISTS (
            SELECT FROM accounts_go.accounts a
            JOIN accounts_go.oidc_identities i ON i.account_id = a.id
            JOIN accounts_go.oidc_identity_emails e ON e.issuer = i.issuer AND e.subject = i.subject
            WHERE a.id = u.id AND i.issuer = u.issuer AND i.subject = u.subject AND e.email = a.email
              AND a.created_at = u.created_at AND a.updated_at = u.updated_at AND a.deleted_at IS NULL))
     + (SELECT count(*) FROM accounts_go.accounts a WHERE NOT EXISTS (SELECT FROM users u WHERE u.id = a.id));

-- name: DeleteLegacySessions :exec
DELETE FROM web_sessions;

-- name: DeleteLegacyLoginAttempts :exec
DELETE FROM login_attempts;
