// SPDX-License-Identifier: Elastic-2.0

package db

import (
	"context"
	"errors"
	"fmt"
	"net/http/httptrace"
	"sync"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
)

// InTx runs fn in one transaction. It commits when fn returns nil and rolls back otherwise. It sets
// no person: use it for the global tables. A query on a table with a policy runs inside InUserTx,
// or row-level security hides every row from it.
func InTx(ctx context.Context, pool *pgxpool.Pool, fn func(q *sqlcgen.Queries) error) error {
	return inTx(ctx, pool, func(tx pgx.Tx) error { return fn(sqlcgen.New(tx)) })
}

// InUserTx runs fn in one transaction that sees and writes only the rows of one person. The setting
// is local to the transaction, so a pooled connection does not keep it. This is the only place that
// sets it.
func InUserTx(ctx context.Context, pool *pgxpool.Pool, userID uuid.UUID, fn func(q *sqlcgen.Queries) error) error {
	return inTx(ctx, pool, func(tx pgx.Tx) error {
		if err := setUser(ctx, tx, userID); err != nil {
			return err
		}
		return fn(sqlcgen.New(tx))
	})
}

func setUser(ctx context.Context, tx pgx.Tx, userID uuid.UUID) error {
	if _, err := tx.Exec(ctx, "SELECT set_config('app.user_id', $1, true)", userID.String()); err != nil {
		return fmt.Errorf("set the person of the transaction: %w", err)
	}
	return nil
}

// StopJobs runs in the transaction that disables the account.
func StopJobs(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	if err := setUser(ctx, tx, id); err != nil {
		return err
	}
	return sqlcgen.New(tx).StopAccountJobs(ctx, id)
}

// InActiveTx orders a write or dispatch against the account lock held by deletion.
func InActiveTx(ctx context.Context, pool *pgxpool.Pool, id uuid.UUID, fn func(*sqlcgen.Queries) error) error {
	return InUserTx(ctx, pool, id, func(q *sqlcgen.Queries) error {
		if _, err := q.LockActiveAccount(ctx, id); err != nil {
			return err
		}
		return fn(q)
	})
}

// MailWrites shares the pool's write allowance between the API and the worker.
type MailWrites struct {
	pool   *pgxpool.Pool
	slots  chan struct{}
	active sync.Map // account ID to a channel closed when its write ends
}

// NewMailWrites reserves at least half the pool for other work when possible.
func NewMailWrites(pool *pgxpool.Pool) *MailWrites {
	return &MailWrites{pool: pool, slots: make(chan struct{}, max(1, pool.Stat().MaxConns()/2))}
}

// Dispatch waits for the account before taking a slot, and for a slot before
// borrowing a connection. Deletion can take the lock between chunks.
func (m *MailWrites) Dispatch(ctx context.Context, id uuid.UUID) func(func() error) error {
	return func(write func() error) error {
		done := make(chan struct{})
		for {
			current, busy := m.active.LoadOrStore(id, done)
			if !busy {
				break
			}
			select {
			case <-current.(chan struct{}):
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		defer close(done)
		defer m.active.Delete(id)
		select {
		case m.slots <- struct{}{}:
			defer func() { <-m.slots }()
		case <-ctx.Done():
			return ctx.Err()
		}
		return InActiveTx(ctx, m.pool, id, func(*sqlcgen.Queries) error { return write() })
	}
}

// InUser is InUserTx for a function that returns a value.
func InUser[T any](ctx context.Context, pool *pgxpool.Pool, userID uuid.UUID, fn func(q *sqlcgen.Queries) (T, error)) (T, error) {
	var out T
	err := InUserTx(ctx, pool, userID, func(q *sqlcgen.Queries) error {
		var err error
		out, err = fn(q)
		return err
	})
	return out, err
}

func inTx(ctx context.Context, pool *pgxpool.Pool, fn func(tx pgx.Tx) error) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin transaction: %w", err)
	}
	if err := fn(tx); err != nil {
		_ = tx.Rollback(context.WithoutCancel(ctx))
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit transaction: %w", err)
	}
	return nil
}

// ErrRole says that the role of the server could get around the row-level policies.
var ErrRole = errors.New("the database role of the server must have no SUPERUSER and no BYPASSRLS and own no table")

// CheckRole refuses a role that row-level security does not bind.
func CheckRole(ctx context.Context, pool *pgxpool.Pool) error {
	var unbound bool
	err := pool.QueryRow(ctx, `
		SELECT rolsuper OR rolbypassrls OR EXISTS (
			SELECT FROM pg_class c WHERE c.relkind IN ('r', 'p') AND c.relnamespace IN (SELECT oid FROM pg_namespace WHERE nspname IN ('public', 'accounts_go'))
			   AND pg_has_role(current_user, c.relowner, 'USAGE'))
		FROM pg_roles WHERE rolname = current_user`).Scan(&unbound)
	if err != nil {
		return fmt.Errorf("check the database role: %w", err)
	}
	if unbound {
		return ErrRole
	}
	return nil
}

// IsNoRows reports whether a query found no row.
func IsNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// sqlState is the code of an error of PostgreSQL, or "unknown". Unlike the text it quotes no row.
func sqlState(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code
	}
	return "unknown"
}

// IsUniqueViolation reports whether err breaks a unique constraint.
func IsUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// Model preparation can borrow another connection for the budget. Leave
// room for those queries even with the smallest default pool.
var modelSlots = make(chan struct{}, 2)

// DispatchHTTP protects model selection and reservation up to the start of
// the dial. Only read queries use this transaction.
func DispatchHTTP(ctx context.Context, pool *pgxpool.Pool, id uuid.UUID, fn func(context.Context, *sqlcgen.Queries) error) error {
	select {
	case modelSlots <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		<-modelSlots
		return err
	}
	release := sync.OnceFunc(func() {
		_ = tx.Rollback(context.WithoutCancel(ctx))
		<-modelSlots
	})
	defer release()
	if err = setUser(ctx, tx, id); err != nil {
		return err
	}
	q := sqlcgen.New(tx)
	if _, err = q.LockActiveAccount(ctx, id); err != nil {
		return err
	}
	trace := &httptrace.ClientTrace{GetConn: func(string) { release() }}
	return WriteHTTP(httptrace.WithClientTrace(ctx, trace), pool, id, func(ctx context.Context) error { return fn(ctx, q) })
}

// WriteHTTP guards each HTTP/1 request on a dedicated connection. GotConn
// runs synchronously after TLS and before the transport can write headers.
// Closing the connection on refusal prevents a write even if cancellation
// races with the transport. Neither dialing nor waiting for a response
// needs a database connection.
func WriteHTTP(ctx context.Context, pool *pgxpool.Pool, id uuid.UUID, fn func(context.Context) error) error {
	var mu sync.Mutex
	var tx pgx.Tx
	var refused error
	release := func() {
		mu.Lock()
		defer mu.Unlock()
		if tx != nil {
			_ = tx.Rollback(context.WithoutCancel(ctx))
			tx = nil
		}
	}
	defer release()
	trace := &httptrace.ClientTrace{
		GetConn: func(string) { release() },
		GotConn: func(info httptrace.GotConnInfo) {
			mu.Lock()
			defer mu.Unlock()
			if refused == nil {
				tx, refused = pool.Begin(ctx)
			}
			if refused == nil {
				refused = setUser(ctx, tx, id)
			}
			if refused == nil {
				_, refused = sqlcgen.New(tx).LockActiveAccount(ctx, id)
			}
			if refused != nil {
				_ = info.Conn.Close()
			}
		},
		WroteRequest: func(info httptrace.WroteRequestInfo) {
			if info.Err == nil {
				release()
			}
		},
	}
	err := fn(httptrace.WithClientTrace(ctx, trace))
	if refused != nil {
		return refused
	}
	return err
}
