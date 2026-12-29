-- SPDX-License-Identifier: Elastic-2.0
-- name: LockModelUser :one
SELECT a.email FROM users u JOIN accounts_go.accounts a ON a.id = u.id AND a.deleted_at IS NULL
WHERE u.id = $1 FOR SHARE OF a FOR UPDATE OF u;

-- name: ModelApproval :one
SELECT choice_hash FROM model_approvals WHERE user_id = $1;

-- name: ApproveModel :exec
INSERT INTO model_approvals (user_id, choice_hash) VALUES ($1, $2)
ON CONFLICT (user_id) DO UPDATE SET choice_hash = excluded.choice_hash, updated_at = now();

-- name: DisableModel :exec
DELETE FROM model_approvals WHERE user_id = $1;

-- name: SharedTokens :one
SELECT public.inbox_agent_shared_tokens(sqlc.arg(subject)::text)::bigint;
