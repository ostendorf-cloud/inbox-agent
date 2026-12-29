-- SPDX-License-Identifier: Elastic-2.0
-- +goose Up
-- accounts-go creates its schema before this file runs. The row of the import says that the people
-- of `users` are in it: without that row the server does not start.
CREATE TABLE accounts_go.account_imports (
    id         uuid PRIMARY KEY,
    name       text NOT NULL UNIQUE CHECK (name = 'legacy_users'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON SCHEMA accounts_go FROM PUBLIC;
GRANT USAGE ON SCHEMA accounts_go TO inbox_agent_app;
GRANT SELECT ON accounts_go.account_imports TO inbox_agent_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    accounts_go.invitations, accounts_go.invitation_flows, accounts_go.invitation_acceptances,
    accounts_go.email_sign_ins, accounts_go.accounts, accounts_go.sessions, accounts_go.totp_enrollments,
    accounts_go.totp_recovery_codes, accounts_go.totp_challenges, accounts_go.passkey_credentials,
    accounts_go.account_mail_tokens, accounts_go.api_keys, accounts_go.deletion_challenges,
    accounts_go.credential_authorizations, accounts_go.oidc_returns
    TO inbox_agent_app;
GRANT SELECT, INSERT, DELETE ON
    accounts_go.passkey_ceremonies, accounts_go.oidc_identities, accounts_go.oidc_attempts
    TO inbox_agent_app;
GRANT SELECT, INSERT, UPDATE ON
    accounts_go.account_deletions, accounts_go.account_profiles, accounts_go.oidc_identity_emails
    TO inbox_agent_app;
GRANT SELECT, UPDATE, DELETE ON accounts_go.microsoft_identity_imports TO inbox_agent_app;

-- +goose Down
LOCK TABLE accounts_go.account_imports IN ACCESS EXCLUSIVE MODE;
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT FROM accounts_go.account_imports) THEN
        RAISE EXCEPTION 'the history of the account import must stay';
    END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE accounts_go.account_imports;
REVOKE ALL ON ALL TABLES IN SCHEMA accounts_go FROM inbox_agent_app;
REVOKE USAGE ON SCHEMA accounts_go FROM inbox_agent_app;
