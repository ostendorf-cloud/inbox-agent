// SPDX-License-Identifier: Elastic-2.0

package db

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/mail"
	"strings"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ostendorf-cloud/accounts-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
)

// AccountStorage is where accounts-go keeps its tables: the schema accounts_go.
var AccountStorage accounts.PostgresConfig

var (
	// ErrOldServerRuns says that a server still holds connections, so the import cannot run.
	ErrOldServerRuns = errors.New("the account import waits: a server is still connected as inbox_agent_app, stop every server and run migrate again")
	// ErrImportMissing says that `migrate` has not finished the import of the accounts.
	ErrImportMissing = errors.New("the account import is not complete: stop every server and run migrate")
)

// ImportRefusal counts the people who stop the import. It names nobody.
type ImportRefusal struct{ Addresses, Duplicates int }

func (e *ImportRefusal) Error() string {
	return fmt.Sprintf("the account import changed nothing: %d invalid addresses, %d addresses used more than once",
		e.Addresses, e.Duplicates)
}

// ValidAddress follows the rule of accounts-go for the address of an account.
func ValidAddress(email string) bool {
	for _, r := range email {
		if r > unicode.MaxASCII && unicode.ToLower(r) <= unicode.MaxASCII {
			return false
		}
	}
	parsed, err := mail.ParseAddress(email)
	at := strings.LastIndex(email, "@")
	return len(email) <= 254 && !strings.ContainsRune(email, 0) && err == nil && parsed.Address == email && at > 0 && strings.Contains(email[at:], ".")
}

// AddressKey is the form in which accounts-go compares addresses.
func AddressKey(email string) string { return strings.ToLower(strings.TrimSpace(email)) }

// RequireAccounts refuses to serve before the import of the accounts is complete.
func RequireAccounts(ctx context.Context, pool *pgxpool.Pool) error {
	complete, err := sqlcgen.New(pool).AccountImportComplete(ctx)
	if err != nil {
		return fmt.Errorf("read the history of the account import: %w", err)
	}
	if !complete {
		return ErrImportMissing
	}
	return nil
}

// importAccounts copies every person of `users` into accounts-go, once and in one transaction.
// Afterwards the old sessions and sign-ins are gone and the server may not write new ones.
func importAccounts(ctx context.Context, pool *pgxpool.Pool, fresh bool, logger *slog.Logger) error {
	imported := 0
	err := inTx(ctx, pool, func(tx pgx.Tx) error {
		q := sqlcgen.New(tx)
		complete, err := q.AccountImportComplete(ctx)
		if err != nil || complete {
			return err
		}
		if !fresh {
			if err := lockLegacy(ctx, tx, q); err != nil {
				return err
			}
		}
		taken, err := q.AccountsExist(ctx)
		if err != nil {
			return err
		}
		if taken {
			return errors.New("accounts exist without the history of their import")
		}
		people, err := q.ListLegacyUsers(ctx)
		if err != nil {
			return err
		}
		if err := preflight(people); err != nil {
			return err
		}
		for _, p := range people {
			if err := importPerson(ctx, q, p); err != nil {
				return err
			}
		}
		if err := finishImport(ctx, tx, q); err != nil {
			return err
		}
		imported = len(people)
		return nil
	})
	if err != nil {
		return fmt.Errorf("import the accounts: %w", err)
	}
	logger.InfoContext(ctx, "accounts are imported", "new", imported)
	return nil
}

// lockLegacy stops new writes and refuses while a server is connected. A server of the old version
// would go on with sessions and people that the new version does not know.
func lockLegacy(ctx context.Context, tx pgx.Tx, q *sqlcgen.Queries) error {
	if _, err := tx.Exec(ctx, "SET LOCAL lock_timeout = '10s'"); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "LOCK TABLE users, web_sessions, login_attempts IN EXCLUSIVE MODE"); err != nil {
		return fmt.Errorf("lock the old tables: %w", err)
	}
	connections, err := q.CountServerConnections(ctx)
	if err != nil {
		return err
	}
	if connections > 0 {
		return ErrOldServerRuns
	}
	return nil
}

func preflight(people []sqlcgen.ListLegacyUsersRow) error {
	var refusal ImportRefusal
	keys := map[string]int{}
	for _, p := range people {
		if !ValidAddress(strings.TrimSpace(p.Email)) {
			refusal.Addresses++
		}
		keys[AddressKey(p.Email)]++
	}
	for _, n := range keys {
		if n > 1 {
			refusal.Duplicates++
		}
	}
	if refusal != (ImportRefusal{}) {
		return &refusal
	}
	return nil
}

func importPerson(ctx context.Context, q *sqlcgen.Queries, p sqlcgen.ListLegacyUsersRow) error {
	email := strings.TrimSpace(p.Email)
	if err := q.ImportAccount(ctx, sqlcgen.ImportAccountParams{
		ID: p.ID, Email: email, EmailKey: AddressKey(email), CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}); err != nil {
		return safeImportError("account", err)
	}
	if err := q.ImportIdentity(ctx, sqlcgen.ImportIdentityParams{
		Issuer: p.Issuer, Subject: p.Subject, AccountID: p.ID, CreatedAt: p.CreatedAt,
	}); err != nil {
		return safeImportError("identity", err)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return err
	}
	if err := q.ImportIdentityEmail(ctx, sqlcgen.ImportIdentityEmailParams{
		ID: id, Issuer: p.Issuer, Subject: p.Subject, Email: email, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}); err != nil {
		return safeImportError("address of an identity", err)
	}
	name, err := accounts.ValidateDisplayName(p.Name)
	if err != nil {
		// The name is decoration. The old row keeps it, and the person can enter one.
		return nil //nolint:nilerr // See above.
	}
	if id, err = uuid.NewV7(); err != nil {
		return err
	}
	if err := q.ImportProfile(ctx, sqlcgen.ImportProfileParams{ID: id, AccountID: p.ID, DisplayName: name}); err != nil {
		return safeImportError("display name", err)
	}
	return nil
}

// safeImportError keeps the SQLSTATE only: the detail of PostgreSQL quotes the row.
func safeImportError(what string, err error) error {
	return fmt.Errorf("store an imported %s: SQLSTATE %s", what, sqlState(err))
}

func finishImport(ctx context.Context, tx pgx.Tx, q *sqlcgen.Queries) error {
	unmatched, err := q.CountUnmatchedUsers(ctx)
	if err != nil {
		return err
	}
	if unmatched != 0 {
		return fmt.Errorf("%d accounts differ from the old rows", unmatched)
	}
	if err := q.DeleteLegacySessions(ctx); err != nil {
		return err
	}
	if err := q.DeleteLegacyLoginAttempts(ctx); err != nil {
		return err
	}
	// A server of the old version that comes back cannot sign anybody in.
	if _, err := tx.Exec(ctx, "REVOKE ALL ON web_sessions, login_attempts FROM inbox_agent_app"); err != nil {
		return err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return err
	}
	return q.RecordAccountImport(ctx, id)
}
