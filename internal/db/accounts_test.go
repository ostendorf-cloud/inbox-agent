// SPDX-License-Identifier: Elastic-2.0

package db_test

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ostendorf-cloud/accounts-go"
	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/dbtest"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
)

const importVersion = "20261228234500"

var quiet = slog.New(slog.DiscardHandler)

// previousRelease returns a database as the release before the import left it, with the pool of its
// owner.
func previousRelease(t *testing.T) (dbtest.DB, *pgxpool.Pool) {
	t.Helper()
	database := dbtest.New(t)
	conn, err := sql.Open("pgx", database.Owner)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	base, later := fstest.MapFS{}, fstest.MapFS{}
	paths, err := filepath.Glob("migrations/*.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range paths {
		name := filepath.Base(path)
		if name >= importVersion {
			continue
		}
		data, err := fs.ReadFile(os.DirFS("migrations"), name)
		if err != nil {
			t.Fatal(err)
		}
		later[name] = &fstest.MapFile{Data: data}
		if name < "20261228" {
			base[name] = later[name]
		}
	}
	owner := pool(t, database.Owner)
	if err := db.ApplyMigrations(t.Context(), conn, base, quiet); err != nil {
		t.Fatal(err)
	}
	if err := ai.Migrate(t.Context(), owner); err != nil {
		t.Fatal(err)
	}
	if err := db.ApplyMigrations(t.Context(), conn, later, quiet); err != nil {
		t.Fatal(err)
	}
	return database, owner
}

func exec(t *testing.T, p *pgxpool.Pool, query string, args ...any) {
	t.Helper()
	if _, err := p.Exec(t.Context(), query, args...); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
}

// legacySignIn adds what the previous release stored for a sign-in and for one that is under way.
func legacySignIn(t *testing.T, p *pgxpool.Pool, user uuid.UUID) {
	t.Helper()
	exec(t, p, "INSERT INTO web_sessions (id, token_hash, user_id, expires_at) VALUES ($1, sha256($2::text::bytea), $3, now() + interval '1 day')", uuid.New(), user.String(), user)
	exec(t, p, `INSERT INTO login_attempts (id, state_hash, nonce_hash, cookie_hash, locale, expires_at)
		VALUES ($1, sha256($2::text::bytea), sha256('n'), sha256('c'), 'en-US', now() + interval '1 hour')`, uuid.New(), user.String())
}

// content lists every row of the tables of the app, except the sign-ins that the import ends.
func content(t *testing.T, p *pgxpool.Pool) []string {
	t.Helper()
	var out []string
	for _, table := range column(t, p, tables) {
		switch table {
		case "goose_db_version", "ai_go_version", "web_sessions", "login_attempts":
			continue
		}
		// Supply upgrade defaults for the previous release. Actual values win.
		defaults := "{}"
		switch table {
		case "mailboxes":
			defaults = `{"sort_by_service":false,"service_minimum":5,"people_folder":null}`
		case "rule_runs":
			defaults = `{"sort_by_service":false}`
		case "rule_run_mails":
			defaults = `{"target":null,"create_folder":false}`
		case "actions":
			defaults = `{"create_folder":false,"service_route":false}`
		case "done_folders":
			defaults = `{"enabled":true}`
		}
		for _, row := range column(t, p, "SELECT ($1::jsonb || to_jsonb(x))::text FROM "+table+" x ORDER BY 1", defaults) {
			out = append(out, table+" "+row)
		}
	}
	return out
}

func TestImportKeepsEverythingAndEndsTheOldSessions(t *testing.T) {
	t.Parallel()
	database, owner := previousRelease(t)
	alice, bob, carol := seed(t, owner, "Alice"), seed(t, owner, "bob"), seed(t, owner, "carol")
	exec(t, owner, "UPDATE users SET name = ' Alice Example ', locale = 'de-DE', time_zone = 'Europe/Paris', mark_read_on_done = false, created_at = '2026-01-02 03:04:05Z', updated_at = '2026-02-03 04:05:06Z' WHERE id = $1", alice.user)
	exec(t, owner, "UPDATE users SET name = repeat('x', 5000) WHERE id = $1", bob.user)
	for _, p := range []person{alice, bob} {
		seedCleanup(t, owner, p)
		seedRules(t, owner, p)
		seedRuns(t, owner, p)
		seedPush(t, owner, p)
		seedApproval(t, owner, p)
		seedDone(t, owner, p)
		legacySignIn(t, owner, p.user)
	}
	before := content(t, owner)
	if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff(before, content(t, owner)); diff != "" {
		t.Errorf("the import changed rows of the app:\n%s", diff)
	}
	got := column(t, owner, `SELECT concat_ws('|', a.id, a.email, a.email_key, a.password_hash IS NULL, a.email_verified_at IS NULL,
		a.created_at = u.created_at AND a.updated_at = u.updated_at AND i.created_at = u.created_at, i.issuer, i.subject, e.email, coalesce(p.display_name, '-'))
		FROM accounts_go.accounts a JOIN users u ON u.id = a.id JOIN accounts_go.oidc_identities i ON i.account_id = a.id
		JOIN accounts_go.oidc_identity_emails e ON e.issuer = i.issuer AND e.subject = i.subject
		LEFT JOIN accounts_go.account_profiles p ON p.account_id = a.id ORDER BY a.email_key`)
	want := []string{
		alice.user.String() + "|Alice@example.com|alice@example.com|t|t|t|i|Alice|Alice@example.com|Alice Example",
		bob.user.String() + "|bob@example.com|bob@example.com|t|t|t|i|bob|bob@example.com|-",
		carol.user.String() + "|carol@example.com|carol@example.com|t|t|t|i|carol|carol@example.com|-",
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("accounts:\n%s", diff)
	}
	if left := column(t, owner, "SELECT id::text FROM web_sessions UNION ALL SELECT id::text FROM login_attempts UNION ALL SELECT id::text FROM accounts_go.sessions"); len(left) != 0 {
		t.Errorf("sign-ins are left: %v", left)
	}
	for _, id := range column(t, owner, "SELECT id::text FROM accounts_go.account_imports UNION ALL SELECT id::text FROM accounts_go.account_profiles UNION ALL SELECT id::text FROM accounts_go.oidc_identity_emails") {
		if uuid.MustParse(id).Version() != 7 {
			t.Errorf("%s is no UUIDv7", id)
		}
	}
	app := pool(t, database.App)
	if err := db.RequireAccounts(t.Context(), app); err != nil {
		t.Error(err)
	}
	if _, err := app.Exec(t.Context(), "INSERT INTO accounts_go.account_imports (id, name) VALUES ($1, 'legacy_users')", uuid.New()); err == nil {
		t.Error("the server writes the history of the import")
	}
	// A server of the previous release that comes back signs nobody in.
	if _, err := app.Exec(t.Context(), "DELETE FROM web_sessions"); err == nil {
		t.Error("the server changes old sessions")
	}
	user, err := sqlcgen.New(app).GetUser(t.Context(), alice.user)
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff(sqlcgen.GetUserRow{ID: alice.user, Email: "Alice@example.com", Name: "Alice Example", Locale: "de-DE", TimeZone: "Europe/Paris"}, user); diff != "" {
		t.Error(diff)
	}
}

func TestRollbackCountsFirstProfileAfterImport(t *testing.T) {
	t.Parallel()
	database, owner := previousRelease(t)
	seed(t, owner, "alice")
	bob := seed(t, owner, "bob")
	exec(t, owner, "UPDATE users SET name = CASE WHEN subject = 'alice' THEN 'Alice' ELSE repeat('x', 5000) END")
	if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
		t.Fatal(err)
	}

	guides, err := os.OpenRoot("../../docs")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = guides.Close() })
	check := func(want int) {
		t.Helper()
		for _, root := range []string{".", "de"} {
			page, err := guides.ReadFile(filepath.Join(root, "05.operations/4.move-to-shared-accounts.md"))
			if err != nil {
				t.Fatal(err)
			}
			before, _, ok := strings.Cut(string(page), "AS changes;")
			start := strings.LastIndex(before, "```sql")
			if !ok || start < 0 {
				t.Fatalf("missing rollback query in %s", root)
			}
			var got int
			if err := owner.QueryRow(t.Context(), before[start+len("```sql"):]+"AS changes;").Scan(&got); err != nil {
				t.Fatal(err)
			}
			if got != want {
				t.Errorf("%s: counted %d changes, want %d", root, got, want)
			}
		}
	}
	check(0)
	// Bob's old name was invalid. His first profile has equal creation and update times.
	if err := sqlcgen.New(owner).ImportProfile(t.Context(), sqlcgen.ImportProfileParams{
		ID: uuid.New(), AccountID: bob.user, DisplayName: "Bob",
	}); err != nil {
		t.Fatal(err)
	}
	check(1)
}

// The step before the import only adds: the previous release goes on reading and writing, and the
// import waits until its last connection is gone.
func TestImportWaitsForThePreviousRelease(t *testing.T) {
	t.Parallel()
	database, owner := previousRelease(t)
	alice := seed(t, owner, "alice")
	legacySignIn(t, owner, alice.user)
	old := pool(t, database.App)
	if err := old.Ping(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(t.Context(), database.Owner, quiet); !errors.Is(err, db.ErrOldServerRuns) {
		t.Fatalf("the import beside a server: %v", err)
	}
	if err := db.RequireAccounts(t.Context(), old); !errors.Is(err, db.ErrImportMissing) {
		t.Errorf("a server without the import: %v", err)
	}
	if got := column(t, owner, "SELECT id::text FROM accounts_go.accounts"); len(got) != 0 {
		t.Errorf("accounts exist: %v", got)
	}
	// The statements of the previous release for a sign-in, a session and a change.
	dave := uuid.New()
	exec(t, old, "INSERT INTO users (id, issuer, subject, email, name, locale) VALUES ($1, 'i', 'dave', 'dave@example.com', 'Dave', 'en-US') ON CONFLICT (issuer, subject) DO NOTHING", dave)
	legacySignIn(t, old, dave)
	exec(t, old, "UPDATE users SET name = 'Alice', updated_at = now() WHERE issuer = 'i' AND subject = 'alice'")
	if got := column(t, old, "SELECT u.name FROM web_sessions s JOIN users u ON u.id = s.user_id ORDER BY 1"); !cmp.Equal(got, []string{"Alice", "Dave"}) {
		t.Errorf("sessions of the previous release: %v", got)
	}
	old.Close()
	if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
		t.Fatal(err)
	}
	if got := column(t, owner, "SELECT display_name FROM accounts_go.account_profiles ORDER BY 1"); !cmp.Equal(got, []string{"Alice", "Dave"}) {
		t.Errorf("the import misses late writes: %v", got)
	}
}

func TestImportRefusal(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		change string
		want   db.ImportRefusal
	}{
		"same address in another case": {"UPDATE users SET email = 'ALICE@example.com ' WHERE subject = 'bob'", db.ImportRefusal{Duplicates: 1}},
		"no address":                   {"UPDATE users SET email = '' WHERE subject = 'bob'", db.ImportRefusal{Addresses: 1}},
		"no domain":                    {"UPDATE users SET email = 'secret-name@localhost' WHERE subject = 'bob'", db.ImportRefusal{Addresses: 1}},
		"a display name around it":     {"UPDATE users SET email = 'Bob <bob@example.com>' WHERE subject = 'bob'", db.ImportRefusal{Addresses: 1}},
		"too long":                     {"UPDATE users SET email = repeat('b', 250) || '@example.com' WHERE subject = 'bob'", db.ImportRefusal{Addresses: 1}},
		"a letter that turns to ASCII": {"UPDATE users SET email = U&'\\212Aob@example.com' WHERE subject = 'bob'", db.ImportRefusal{Addresses: 1}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			database, owner := previousRelease(t)
			alice := seed(t, owner, "alice")
			seed(t, owner, "bob")
			legacySignIn(t, owner, alice.user)
			exec(t, owner, tc.change)
			before := content(t, owner)
			err := db.Migrate(t.Context(), database.Owner, quiet)
			var refusal *db.ImportRefusal
			if !errors.As(err, &refusal) || *refusal != tc.want {
				t.Fatalf("got %v, want %+v", err, tc.want)
			}
			if text := strings.ToLower(err.Error()); strings.Contains(text, "example.com") || strings.Contains(text, "secret-name") {
				t.Errorf("the error names a person: %s", text)
			}
			if diff := cmp.Diff(before, content(t, owner)); diff != "" {
				t.Error(diff)
			}
			if got := column(t, owner, "SELECT id::text FROM accounts_go.accounts UNION ALL SELECT id::text FROM accounts_go.account_imports"); len(got) != 0 {
				t.Errorf("rows are left: %v", got)
			}
			if got := column(t, owner, "SELECT user_id::text FROM web_sessions"); len(got) != 1 {
				t.Errorf("old sessions: %v", got)
			}
			// Repaired, the same command finishes.
			exec(t, owner, "UPDATE users SET subject = 'bob', email = 'bob@example.com' WHERE id <> $1", alice.user)
			if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
				t.Error(err)
			}
		})
	}
}

// Everything of the import is one transaction: a failure in its last statement leaves nothing.
func TestImportInterruptedAtTheEnd(t *testing.T) {
	t.Parallel()
	database, owner := previousRelease(t)
	alice := seed(t, owner, "alice")
	legacySignIn(t, owner, alice.user)
	exec(t, owner, "CREATE FUNCTION stop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stop'; END $$")
	exec(t, owner, "CREATE TRIGGER stop BEFORE DELETE ON login_attempts FOR EACH ROW EXECUTE FUNCTION stop()")
	if err := db.Migrate(t.Context(), database.Owner, quiet); err == nil {
		t.Fatal("the import did not stop")
	}
	if got := column(t, owner, "SELECT id::text FROM accounts_go.accounts UNION ALL SELECT id::text FROM accounts_go.account_imports"); len(got) != 0 {
		t.Errorf("rows are left: %v", got)
	}
	if got := column(t, owner, "SELECT id::text FROM web_sessions"); len(got) != 1 {
		t.Errorf("old sessions: %v", got)
	}
	exec(t, owner, "DROP TRIGGER stop ON login_attempts")
	if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
		t.Fatal(err)
	}
}

func TestImportRunsOnce(t *testing.T) {
	t.Parallel()
	database, owner := previousRelease(t)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	var wg sync.WaitGroup
	results := make([]error, 3)
	for i := range results {
		wg.Go(func() { results[i] = db.Migrate(t.Context(), database.Owner, quiet) })
	}
	wg.Wait()
	if err := errors.Join(results...); err != nil {
		t.Fatal(err)
	}
	if n := len(column(t, owner, "SELECT id::text FROM accounts_go.accounts")); n != 2 {
		t.Fatalf("%d accounts", n)
	}
	// Alice is gone and Bob removed the link to the provider. The next start brings neither back,
	// also while a server runs.
	exec(t, owner, "DELETE FROM accounts_go.oidc_identity_emails")
	exec(t, owner, "DELETE FROM accounts_go.oidc_identities")
	exec(t, owner, "DELETE FROM accounts_go.account_profiles")
	exec(t, owner, "DELETE FROM accounts_go.accounts WHERE id = $1", alice.user)
	if err := pool(t, database.App).Ping(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
		t.Fatal(err)
	}
	if got := column(t, owner, "SELECT id::text FROM accounts_go.accounts"); !cmp.Equal(got, []string{bob.user.String()}) {
		t.Errorf("accounts: %v", got)
	}
	if got := column(t, owner, "SELECT subject FROM accounts_go.oidc_identities"); len(got) != 0 {
		t.Errorf("identities: %v", got)
	}
}

func TestImportOfAnEmptyInstallation(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	if err := db.RequireAccounts(t.Context(), pool(t, database.App)); err != nil {
		t.Error(err)
	}
	owner := pool(t, database.Owner)
	if n := column(t, owner, "SELECT count(*)::text FROM accounts_go.account_imports"); n[0] != "1" {
		t.Errorf("%s imports", n[0])
	}
	if n := column(t, owner, "SELECT count(*)::text FROM accounts_go.accounts_go_version WHERE version_id > 0"); n[0] == "0" {
		t.Error("the library has no history of its own")
	}
	if n := column(t, owner, "SELECT count(*)::text FROM goose_db_version WHERE version_id = "+importVersion); n[0] != "1" {
		t.Error("the history of the app misses the migration")
	}
}

// Down removes an unused table and refuses once the import is recorded.
func TestImportHistoryStays(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner := pool(t, database.Owner)
	data, err := os.ReadFile("migrations/" + importVersion + "_account_imports.sql")
	if err != nil {
		t.Fatal(err)
	}
	_, down, _ := strings.Cut(string(data), "-- +goose Down")
	if _, err := owner.Exec(t.Context(), down); err == nil || !strings.Contains(err.Error(), "must stay") {
		t.Fatalf("down with a history: %v", err)
	}
	if n := len(column(t, owner, "SELECT name FROM accounts_go.account_imports")); n != 1 {
		t.Errorf("%d rows", n)
	}
}

// The grants cover every statement of the library, and nobody else reads its tables.
func TestAccountGrants(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner := pool(t, database.Owner)
	if got := column(t, owner, `SELECT DISTINCT table_name || ' ' || grantee FROM information_schema.role_table_grants
		WHERE table_schema = 'accounts_go' AND grantee NOT IN ('inbox_agent_owner', 'inbox_agent_app')`); len(got) != 0 {
		t.Errorf("other grants: %v", got)
	}
	grants := column(t, owner, `SELECT privilege_type FROM information_schema.role_table_grants
		WHERE table_schema = 'accounts_go' AND table_name = 'apple_refresh_tokens'
		AND grantee = 'inbox_agent_app' ORDER BY 1`)
	if diff := cmp.Diff([]string{"DELETE", "SELECT"}, grants); diff != "" {
		t.Errorf("Apple token cleanup privileges:\n%s", diff)
	}
	bare := column(t, owner, `SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'accounts_go'::regnamespace AND c.relkind = 'r'
		AND NOT has_table_privilege('inbox_agent_app', c.oid, 'SELECT') ORDER BY 1`)
	if diff := cmp.Diff([]string{"accounts_go_version"}, bare); diff != "" {
		t.Errorf("tables the server cannot read:\n%s", diff)
	}
}

func TestValidAddressFollowsTheLibrary(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	store, err := db.AccountStorage.NewPostgres(pool(t, database.App))
	if err != nil {
		t.Fatal(err)
	}
	service, err := accounts.New(accounts.Config{
		Store: store, Clock: systemClock{}, Lifetime: time.Hour,
		Admit: func(context.Context, accounts.Account) bool { return true },
		Allow: func(context.Context, string) bool { return true },
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, email := range []string{"new@example.com", "ä@example.com", "a@b", "a", "", "K@example.com", "a b@example.com", "<x@example.com>", strings.Repeat("a", 243) + "@example.com", "a\x00@example.com"} {
		_, err := service.Signup(t.Context(), email, "a long enough passphrase")
		if got, want := db.ValidAddress(email), !errors.Is(err, accounts.ErrInvalid); got != want {
			t.Errorf("%q: %v, the library says %v (%v)", email, got, want, err)
		}
	}
}

type systemClock struct{}

func (systemClock) Now() time.Time { return time.Now() }

func TestModelPreparationLeavesConnectionsForOtherUsers(t *testing.T) {
	t.Parallel()
	database, owner := previousRelease(t)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
		t.Fatal(err)
	}
	cfg, err := pgxpool.ParseConfig(database.App)
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 4
	app, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	var wg sync.WaitGroup
	defer wg.Wait()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	started := make(chan struct{}, 4)
	for range 4 {
		wg.Go(func() {
			err := db.DispatchHTTP(ctx, app, alice.user, func(ctx context.Context, _ *sqlcgen.Queries) error {
				started <- struct{}{}
				<-ctx.Done()
				return ctx.Err()
			})
			if !errors.Is(err, context.Canceled) {
				t.Error(err)
			}
		})
	}
	for range 2 {
		select {
		case <-started:
		case <-time.After(5 * time.Second):
			t.Fatal("dispatch did not start")
		}
	}
	select {
	case <-started:
		t.Fatal("more than two dispatches hold connections")
	case <-time.After(150 * time.Millisecond):
	}
	other, stop := context.WithTimeout(ctx, time.Second)
	defer stop()
	if err := db.InActiveTx(other, app, bob.user, func(*sqlcgen.Queries) error { return nil }); err != nil {
		t.Fatal(err)
	}
}

func TestStalledDraftsLeaveConnectionsForOtherAccounts(t *testing.T) {
	t.Parallel()
	database, owner := previousRelease(t)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	carol, dan := seed(t, owner, "carol"), seed(t, owner, "dan")
	if err := db.Migrate(t.Context(), database.Owner, quiet); err != nil {
		t.Fatal(err)
	}
	cfg, err := pgxpool.ParseConfig(database.App)
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 4
	app, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	writes := db.NewMailWrites(app)
	var active, aliceWrites atomic.Int32
	started := make(chan struct{}, 6)
	writer, reader := net.Pipe()
	defer func() { _ = writer.Close() }()

	for _, id := range []uuid.UUID{alice.user, alice.user, alice.user, alice.user, bob.user, carol.user} {
		wg.Go(func() {
			err := writes.Dispatch(ctx, id)(func() error {
				if active.Add(1) > 2 {
					t.Error("more than half the pool held by mail writes")
				}
				defer active.Add(-1)
				if id == alice.user {
					if aliceWrites.Add(1) > 1 {
						t.Error("concurrent writes for one account")
					}
					defer aliceWrites.Add(-1)
				}
				started <- struct{}{}
				_, err := writer.Write(make([]byte, 250000))
				return err
			})
			if !errors.Is(err, io.ErrClosedPipe) {
				t.Errorf("draft write: %v", err)
			}
		})
	}
	defer wg.Wait()
	defer func() { _ = reader.Close() }()
	for range 2 {
		select {
		case <-started:
		case <-ctx.Done():
			t.Fatal("two accounts could not start writing")
		}
	}
	other, stop := context.WithTimeout(ctx, time.Second)
	defer stop()
	if err := db.InActiveTx(other, app, dan.user, func(*sqlcgen.Queries) error { return nil }); err != nil {
		t.Fatal(err)
	}
}
