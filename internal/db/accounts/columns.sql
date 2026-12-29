-- SPDX-License-Identifier: Elastic-2.0
-- Input of sqlc only, never applied: the columns that queries of this app use in the tables of
-- accounts-go v0.6.0. The library creates them with its own migrations.
CREATE SCHEMA accounts_go;
CREATE TABLE accounts_go.accounts (
    id uuid NOT NULL, email text NOT NULL, email_key text NOT NULL,
    email_verified_at timestamptz, deleted_at timestamptz, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE accounts_go.account_profiles (
    id uuid NOT NULL, account_id uuid NOT NULL, display_name text, picture_version uuid,
    created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE accounts_go.oidc_identities (
    issuer text NOT NULL, subject text NOT NULL, account_id uuid NOT NULL, created_at timestamptz NOT NULL
);
CREATE TABLE accounts_go.oidc_identity_emails (
    id uuid NOT NULL, issuer text NOT NULL, subject text NOT NULL, email text NOT NULL,
    created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE accounts_go.sessions (
    id uuid NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE accounts_go.totp_enrollments (
    session_id uuid, pending_expires_at timestamptz NOT NULL, confirmed_at timestamptz, retired_at timestamptz,
    failed_attempts integer NOT NULL, locked_until timestamptz, updated_at timestamptz NOT NULL
);
CREATE TABLE accounts_go.credential_authorizations (
    session_id uuid NOT NULL, stage text NOT NULL, key_version text, secret_ciphertext bytea,
    credential_digest bytea, verified boolean, failed_attempts integer NOT NULL, locked_until timestamptz,
    updated_at timestamptz NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE accounts_go.deletion_challenges (account_id uuid NOT NULL, session_id uuid NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE accounts_go.oidc_attempts (session_id uuid, expires_at timestamptz NOT NULL);
CREATE TABLE accounts_go.passkey_ceremonies (session_id uuid, expires_at timestamptz NOT NULL);
