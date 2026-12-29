-- SPDX-License-Identifier: Elastic-2.0
-- +goose Up
GRANT SELECT, DELETE ON accounts_go.apple_refresh_tokens TO inbox_agent_app;

-- +goose Down
REVOKE SELECT, DELETE ON accounts_go.apple_refresh_tokens FROM inbox_agent_app;
