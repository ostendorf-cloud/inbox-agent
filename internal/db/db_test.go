// SPDX-License-Identifier: Elastic-2.0

package db_test

import (
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	ai "github.com/ostendorf-cloud/ai-go"
	"github.com/pressly/goose/v3"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/dbtest"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
)

func TestMain(m *testing.M) { os.Exit(dbtest.Run(m)) }

// globalTables have no row-level policy: they are read before a person is known.
var globalTables = []string{"ai_go_version", "ai_operator_totals", "goose_db_version", "login_attempts", "users", "web_sessions"}

func pool(t *testing.T, url string) *pgxpool.Pool {
	t.Helper()
	p, err := db.Connect(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Close)
	return p
}

func column(t *testing.T, p *pgxpool.Pool, query string, args ...any) []string {
	t.Helper()
	rows, err := p.Query(t.Context(), query, args...)
	if err != nil {
		t.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return out
}

const tables = `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') ORDER BY 1`

func policyTables(t *testing.T, p *pgxpool.Pool) []string {
	t.Helper()
	return slices.DeleteFunc(column(t, p, tables), func(name string) bool { return slices.Contains(globalTables, name) })
}

// A table added later is found by the catalog: it is global by name or has a forced policy.
func TestEveryTableIsGlobalOrHasAForcedPolicy(t *testing.T) {
	t.Parallel()
	p := pool(t, dbtest.NewMigrated(t).Owner)
	protected := column(t, p, `SELECT relname FROM pg_class c WHERE relnamespace = 'public'::regnamespace
		AND relrowsecurity AND relforcerowsecurity AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid) ORDER BY 1`)
	if diff := cmp.Diff(policyTables(t, p), protected); diff != "" {
		t.Errorf("tables without a forced policy:\n%s", diff)
	}
}

func TestEveryTableHasTimesAndAnIndexPerForeignKey(t *testing.T) {
	t.Parallel()
	p := pool(t, dbtest.NewMigrated(t).Owner)
	for _, table := range column(t, p, tables) {
		if table == "ai_go_version" || table == "goose_db_version" {
			continue
		}
		times := column(t, p, `SELECT column_name FROM information_schema.columns WHERE table_name = $1
			AND column_name IN ('created_at', 'updated_at') AND is_nullable = 'NO' AND column_default = 'now()'
			AND data_type = 'timestamp with time zone' ORDER BY 1`, table)
		if diff := cmp.Diff([]string{"created_at", "updated_at"}, times); diff != "" {
			t.Errorf("%s:\n%s", table, diff)
		}
	}
	// A foreign key is served by an index that begins with its columns.
	bare := column(t, p, `SELECT c.conname::text FROM pg_constraint c WHERE c.contype = 'f' AND NOT EXISTS (
		SELECT FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indpred IS NULL
		   AND (string_to_array(i.indkey::text, ' ')::smallint[])[1:cardinality(c.conkey)] @> c.conkey)`)
	if len(bare) > 0 {
		t.Errorf("foreign keys without an index: %v", bare)
	}
}

type person struct{ user, mailbox, message, action, scan, scanMail, cleanup uuid.UUID }

func seed(t *testing.T, p *pgxpool.Pool, name string) person {
	t.Helper()
	ids := person{uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()}
	insert(t, p, []statement{
		{`INSERT INTO users (id, issuer, subject, email) VALUES ($1, 'i', $2, $3)`, []any{ids.user, name, strings.ReplaceAll(name, " ", "-") + "@example.com"}},
		{`INSERT INTO mailboxes (id, user_id, name, host, port, security, username, password, key_id)
			VALUES ($1, $2, 'm', 'h', 993, 'tls', 'u', 'x', 'k')`, []any{ids.mailbox, ids.user}},
		{`INSERT INTO messages (id, user_id, mailbox_id, uid_validity, uid, message_id_hash, received_at)
			VALUES ($1, $2, $3, 1, 1, 'h', now())`, []any{ids.message, ids.user, ids.mailbox}},
		{`INSERT INTO actions (id, user_id, message_id, kind, proposed_by, state)
			VALUES ($1, $2, $3, 'mark_read', 'model', 'proposed')`, []any{ids.action, ids.user, ids.message}},
	})
	return ids
}

type statement struct {
	sql  string
	args []any
}

func insert(t *testing.T, p *pgxpool.Pool, statements []statement) {
	t.Helper()
	for _, step := range statements {
		if _, err := p.Exec(t.Context(), step.sql, step.args...); err != nil {
			t.Fatal(err)
		}
	}
}

// seedCleanup adds a row to each table of the cleanup, for a person that seed made.
func seedCleanup(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	insert(t, p, []statement{
		{`INSERT INTO inbox_scans (id, user_id, mailbox_id) VALUES ($1, $2, $3)`, []any{ids.scan, ids.user, ids.mailbox}},
		{`INSERT INTO scan_mails (id, user_id, scan_id, uid, received_at, seen, unsubscribable)
			VALUES ($1, $2, $3, 1, now(), false, false)`, []any{ids.scanMail, ids.user, ids.scan}},
		{`INSERT INTO cleanups (id, user_id, mailbox_id, kind, sender_address, uid_validity, uids, total_count)
			VALUES ($1, $2, $3, 'mark_read', 'a@example.com', 1, '{1}', 1)`, []any{ids.cleanup, ids.user, ids.mailbox}},
	})
}

// seedPush adds one browser that gets notifications.
func seedPush(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	insert(t, p, []statement{
		{
			`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, label)
			VALUES ($1, $2, 'https://push.example.com/a', decode(repeat('04', 65), 'hex'), decode(repeat('00', 16), 'hex'), 'Firefox, Linux')`,
			[]any{uuid.New(), ids.user},
		},
	})
}

// seedRuns adds a run of a rule with one mail, for a person that seed made.
func seedRuns(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	run := uuid.New()
	insert(t, p, []statement{
		{
			`INSERT INTO rule_runs (id, user_id, mailbox_id, kind) VALUES ($1, $2, $3, 'mark_read')`,
			[]any{run, ids.user, ids.mailbox},
		},
		{`INSERT INTO rule_run_mails (id, user_id, run_id, uid, message_id_hash, was_unread)
			VALUES ($1, $2, $3, 1, sha256('m'), true)`, []any{uuid.New(), ids.user, run}},
		{`UPDATE actions SET state = 'confirmed', automatic = true WHERE id = $1`, []any{ids.action}},
	})
}

// seedRules adds what the migration of the rules brought, with a mail that a rule decided.
func seedRules(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	rule := uuid.New()
	insert(t, p, []statement{
		{`INSERT INTO rules (id, user_id, mailbox_id, position, sender, category, action)
			VALUES ($1, $2, $3, 1, 's', 'info', 'mark_read')`, []any{rule, ids.user, ids.mailbox}},
		{`INSERT INTO refused_suggestions (id, user_id, mailbox_id, fingerprint)
			VALUES ($1, $2, $3, sha256('f'))`, []any{uuid.New(), ids.user, ids.mailbox}},
		{`UPDATE messages SET rule_id = $1, state = 'ruled' WHERE id = $2`, []any{rule, ids.message}},
		{`UPDATE actions SET proposed_by = 'rule' WHERE id = $1`, []any{ids.action}},
	})
}

func seedServices(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	service, sender := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	insert(t, p, []statement{
		{"INSERT INTO services (id,user_id,mailbox_id,group_key,display_name,kind) VALUES ($1,$2,$3,'domain:example.org','Example','service')", []any{service, ids.user, ids.mailbox}},
		{"INSERT INTO service_senders (id,user_id,mailbox_id,service_id,sender) VALUES ($1,$2,$3,$4,'a@example.org')", []any{sender, ids.user, ids.mailbox, service}},
		{"INSERT INTO service_observations (user_id,mailbox_id,sender_id,message_id_hash) VALUES ($1,$2,$3,sha256('message'))", []any{ids.user, ids.mailbox, sender}},
	})
}

func seedDone(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	insert(t, p, []statement{{"INSERT INTO done_folders (id,user_id,mailbox_id,key_kind,key_value,folder) VALUES ($1,$2,$3,'sender','a@example.org','Work')", []any{uuid.Must(uuid.NewV7()), ids.user, ids.mailbox}}})
}

// The role of the server reads and changes only the rows of the person of the transaction, also
// with a query without a filter.
func TestRowLevelSecurity(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner, app := pool(t, database.Owner), pool(t, database.App)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	seedCleanup(t, owner, alice)
	seedCleanup(t, owner, bob)
	seedRules(t, owner, alice)
	seedRules(t, owner, bob)
	seedPush(t, owner, alice)
	seedPush(t, owner, bob)
	seedRuns(t, owner, alice)
	seedRuns(t, owner, bob)
	seedDone(t, owner, alice)
	seedDone(t, owner, bob)

	asUser := func(user uuid.UUID, fn func(tx pgx.Tx)) {
		tx, err := app.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(t.Context()) }()
		if user != uuid.Nil {
			if _, err := tx.Exec(t.Context(), "SELECT set_config('app.user_id', $1, true)", user.String()); err != nil {
				t.Fatal(err)
			}
		}
		fn(tx)
	}
	for _, id := range []person{alice, bob} {
		seedApproval(t, owner, id)
		seedServices(t, owner, id)
		seedSort(t, owner, id)
	}
	protected := slices.DeleteFunc(policyTables(t, owner), func(table string) bool { return strings.HasPrefix(table, "ai_") })
	if len(protected) == 0 {
		t.Fatal("no table has a policy")
	}
	for _, table := range protected {
		count := func(tx pgx.Tx, where string, args ...any) int {
			var n int
			if err := tx.QueryRow(t.Context(), "SELECT count(*) FROM "+table+where, args...).Scan(&n); err != nil {
				t.Fatal(err)
			}
			return n
		}
		asUser(uuid.Nil, func(tx pgx.Tx) {
			if n := count(tx, ""); n != 0 {
				t.Errorf("%s: %d rows without a person", table, n)
			}
		})
		asUser(alice.user, func(tx pgx.Tx) {
			if n := count(tx, ""); n != 1 {
				t.Errorf("%s: alice reads %d rows", table, n)
			}
			for _, statement := range []string{"UPDATE " + table + " SET updated_at = now() WHERE user_id = $1", "DELETE FROM " + table + " WHERE user_id = $1"} {
				tag, err := tx.Exec(t.Context(), statement, bob.user)
				if table == "service_observations" || (strings.HasPrefix(statement, "DELETE") && (table == "services" || table == "service_senders")) {
					var denied *pgconn.PgError
					if !errors.As(err, &denied) || denied.Code != "42501" {
						t.Errorf("expected permission denied on %s: %v", table, err)
					}
					break
				}
				if err != nil || tag.RowsAffected() != 0 {
					t.Errorf("%s: alice changes %d rows of bob, %v", table, tag.RowsAffected(), err)
				}
			}
		})
		// A row cannot be written for another person: not inserted and not handed over.
		for _, statement := range []string{
			"UPDATE " + table + " SET user_id = $1",
			"INSERT INTO " + table + " SELECT * FROM jsonb_populate_record(NULL::" + table + ", (SELECT to_jsonb(x) || jsonb_build_object('id', gen_random_uuid(), 'user_id', $1::uuid) FROM " + table + " x LIMIT 1))",
		} {
			asUser(alice.user, func(tx pgx.Tx) {
				_, err := tx.Exec(t.Context(), statement, bob.user)
				if err == nil {
					t.Errorf("%s: %q succeeded", table, statement)
				}
			})
		}
	}
}

func TestCheckRole(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	if err := db.CheckRole(t.Context(), pool(t, database.App)); err != nil {
		t.Errorf("the role of the server: %v", err)
	}
	for name, url := range map[string]string{"superuser": database.Admin, "owner": database.Owner} {
		if err := db.CheckRole(t.Context(), pool(t, url)); !errors.Is(err, db.ErrRole) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// The functions of the background work return ids, look across people and are all the role of the
// server can do there.
func TestBackgroundFunctions(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner, app := pool(t, database.Owner), pool(t, database.App)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	q := sqlcgen.New(app)
	now := time.Now().Add(time.Minute)
	claimed := map[uuid.UUID]uuid.UUID{}
	for range 3 {
		rows, err := q.ClaimMailbox(t.Context(), sqlcgen.ClaimMailboxParams{Now: now, LeaseUntil: now.Add(time.Minute)})
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			claimed[r.ID] = r.UserID
		}
	}
	if diff := cmp.Diff(map[uuid.UUID]uuid.UUID{alice.mailbox: alice.user, bob.mailbox: bob.user}, claimed); diff != "" {
		t.Errorf("claimed:\n%s", diff)
	}
	// A proposal is not claimed.
	rows, err := q.ClaimAction(t.Context(), sqlcgen.ClaimActionParams{Now: now, LeaseUntil: now.Add(time.Minute)})
	if err != nil || len(rows) != 0 {
		t.Errorf("a proposal is claimed: %v %v", rows, err)
	}
	if _, err := owner.Exec(t.Context(), "UPDATE actions SET state = 'confirmed' WHERE id = $1", alice.action); err != nil {
		t.Fatal(err)
	}
	for i, want := range []int{1, 0} {
		rows, err := q.ClaimAction(t.Context(), sqlcgen.ClaimActionParams{Now: now, LeaseUntil: now.Add(time.Minute)})
		if err != nil || len(rows) != want {
			t.Errorf("claim %d: %v %v", i, rows, err)
		}
	}
	for _, tc := range []struct {
		before time.Time
		want   int64
	}{{time.Now().Add(-time.Hour), 0}, {now, 2}} {
		n, err := q.DeleteOldMessages(t.Context(), tc.before)
		if err != nil || n != tc.want {
			t.Errorf("delete before %v: %d %v", tc.before, n, err)
		}
	}
	if left := column(t, owner, "SELECT id::text FROM actions"); len(left) != 0 {
		t.Errorf("actions are left: %v", left)
	}
}

// snapshot lists what the migrations create, with the rows of the tables.
func snapshot(t *testing.T, p *pgxpool.Pool) []string {
	t.Helper()
	return column(t, p, `
		SELECT 'column ' || table_schema || '.' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '')
		  FROM information_schema.columns WHERE table_schema IN ('public', 'accounts_go') AND table_name <> 'goose_db_version'
		UNION ALL SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname IN ('public', 'accounts_go') AND tablename <> 'goose_db_version'
		UNION ALL SELECT 'constraint ' || conrelid::regclass::text || ' ' || pg_get_constraintdef(oid)
		  FROM pg_constraint WHERE connamespace IN ('public'::regnamespace, 'accounts_go'::regnamespace) AND conrelid::regclass::text <> 'goose_db_version'
		UNION ALL SELECT 'function ' || proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace
		UNION ALL SELECT 'grant ' || table_name || ' ' || privilege_type FROM information_schema.role_table_grants
		 WHERE table_schema = 'accounts_go' AND grantee <> 'inbox_agent_owner'
		ORDER BY 1`)
}

// Every migration goes up, down and up again, with rows in the tables.
func TestMigrationsUpDownUp(t *testing.T) {
	t.Parallel()
	database := dbtest.New(t)
	conn, err := sql.Open("pgx", database.Owner)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	p := pool(t, database.Owner)
	provider, err := goose.NewProvider(goose.DialectPostgres, conn, os.DirFS("migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(ai.Migrate(t.Context(), p), db.AccountStorage.Migrate(t.Context(), p)); err != nil {
		t.Fatal(err)
	}
	for i, source := range provider.ListSources() {
		before := snapshot(t, p)
		apply := func(up bool) {
			if _, err := provider.ApplyVersion(t.Context(), source.Version, up); err != nil {
				t.Fatalf("%d up=%v: %v", source.Version, up, err)
			}
		}
		apply(true)
		up := snapshot(t, p)
		// "Down" of the first migration empties the database, so each one gets rows of its own.
		ids := seed(t, p, fmt.Sprintf("rows %d", i))
		switch i {
		case 1:
			seedRules(t, p, ids)
		case 2:
			seedCleanup(t, p, ids)
		case 4:
			seedPush(t, p, ids)
		case 6:
			seedApproval(t, p, ids)
		case 5:
			seedRules(t, p, ids)
			seedRuns(t, p, ids)
		}
		const data = "SELECT id::text || state || kind FROM actions ORDER BY id"
		var preserved []string
		if source.Version == 20261228153542 {
			seedDone(t, p, ids)
			preserved = column(t, p, data)
		}
		const observed = "SELECT id::text || sender_id::text FROM service_observations ORDER BY id"
		var observations []string
		if source.Version == 20261229175456 {
			seedServices(t, p, ids)
			observations = column(t, p, observed)
		}
		const settings = "SELECT id::text || sort_by_service::text || service_minimum::text || coalesce(people_folder, '') FROM mailboxes ORDER BY id"
		var choices []string
		if source.Version == 20261229180407 {
			if _, err := p.Exec(t.Context(), "UPDATE mailboxes SET sort_by_service = true, service_minimum = 7, people_folder = 'People' WHERE id = $1", ids.mailbox); err != nil {
				t.Fatal(err)
			}
			choices = column(t, p, settings)
		}
		const sorted = "SELECT id::text || sort_id::text || state FROM archive_sort_mails WHERE sort_id IS NOT NULL ORDER BY id"
		var sortRows []string
		if source.Version == 20261229181546 {
			seedSort(t, p, ids)
			sortRows = column(t, p, sorted)
		}
		const remembered = "SELECT id::text || enabled::text FROM done_folders ORDER BY id"
		var states []string
		if source.Version == 20270101225018 {
			seedDone(t, p, ids)
			if _, err := p.Exec(t.Context(), "UPDATE done_folders SET enabled = false WHERE user_id = $1", ids.user); err != nil {
				t.Fatal(err)
			}
			states = column(t, p, remembered)
		}
		runtimePool := pool(t, database.App)
		verify := rollbackRoutes(t, p, runtimePool, ids, source.Version)
		apply(false)
		verify(false)
		switch source.Version {
		case 20261229180558, 20261229181546, 20261229182556:
			stopOrdinaryJobs(t, p, runtimePool, source.Version)
		}
		runtimePool.Close()
		if preserved != nil {
			if diff := cmp.Diff(preserved, column(t, p, data)); diff != "" {
				t.Error(diff)
			}
		}
		if diff := cmp.Diff(before, snapshot(t, p)); diff != "" {
			t.Errorf("down %d does not restore the schema:\n%s", source.Version, diff)
		}
		apply(true)
		verify(true)
		if preserved != nil {
			if diff := cmp.Diff(preserved, column(t, p, data)); diff != "" {
				t.Error(diff)
			}
		}
		if sortRows != nil {
			if diff := cmp.Diff(sortRows, column(t, p, sorted)); diff != "" {
				t.Error(diff)
			}
		}
		if choices != nil {
			if diff := cmp.Diff(choices, column(t, p, settings)); diff != "" {
				t.Error(diff)
			}
		}
		if states != nil {
			if diff := cmp.Diff(states, column(t, p, remembered)); diff != "" {
				t.Error(diff)
			}
		}
		if observations != nil {
			if diff := cmp.Diff(observations, column(t, p, observed)); diff != "" {
				t.Error(diff)
			}
		}
		if diff := cmp.Diff(up, snapshot(t, p)); diff != "" {
			t.Errorf("up again %d differs:\n%s", source.Version, diff)
		}
		// The first migration took its rows with it. The later ones run over these.
		if i == 0 {
			seed(t, p, "kept")
		}
	}
	if err := db.Migrate(t.Context(), database.Owner, slog.New(slog.DiscardHandler)); err != nil {
		t.Fatal(err)
	}
}

// A migration that merges late has a lower version than one the database already has.
func TestMigrateAppliesALowerVersionLate(t *testing.T) {
	t.Parallel()
	database := dbtest.New(t)
	conn, err := sql.Open("pgx", database.Owner)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	logger := slog.New(slog.DiscardHandler)
	files := fstest.MapFS{"20260102000000_later.sql": {Data: []byte("-- +goose Up\nCREATE TABLE later (id uuid PRIMARY KEY);\n")}}
	if err := db.ApplyMigrations(t.Context(), conn, files, logger); err != nil {
		t.Fatal(err)
	}
	files["20260101000000_earlier.sql"] = &fstest.MapFile{Data: []byte("-- +goose Up\nCREATE TABLE earlier (id uuid PRIMARY KEY);\n")}
	if err := db.ApplyMigrations(t.Context(), conn, files, logger); err != nil {
		t.Fatalf("apply the lower version: %v", err)
	}
	if got := column(t, pool(t, database.Owner), "SELECT to_regclass('earlier') IS NOT NULL || ''"); got[0] != "true" {
		t.Error("the lower version is not applied")
	}
}

func TestBackgroundFunctionsOfTheCleanup(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner, app := pool(t, database.Owner), pool(t, database.App)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	seedCleanup(t, owner, alice)
	seedCleanup(t, owner, bob)
	q := sqlcgen.New(app)
	now := time.Now().Add(time.Minute)
	lease := now.Add(time.Minute)

	scans := map[uuid.UUID]uuid.UUID{}
	for range 3 {
		rows, err := q.ClaimScan(t.Context(), sqlcgen.ClaimScanParams{Now: now, LeaseUntil: lease})
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			scans[r.ID] = r.UserID
		}
	}
	if diff := cmp.Diff(map[uuid.UUID]uuid.UUID{alice.scan: alice.user, bob.scan: bob.user}, scans); diff != "" {
		t.Errorf("claimed scans:\n%s", diff)
	}

	claim := func() []sqlcgen.ClaimCleanupRow {
		rows, err := q.ClaimCleanup(t.Context(), sqlcgen.ClaimCleanupParams{Now: now, LeaseUntil: lease})
		if err != nil {
			t.Fatal(err)
		}
		return rows
	}
	if rows := claim(); len(rows) != 0 {
		t.Errorf("a preview is claimed: %v", rows)
	}
	if _, err := owner.Exec(t.Context(), "UPDATE cleanups SET state = 'running' WHERE id = $1", alice.cleanup); err == nil {
		t.Error("a cleanup runs without a click")
	}
	if _, err := owner.Exec(t.Context(), "UPDATE cleanups SET state = 'running', confirmed_at = now() WHERE id = $1", alice.cleanup); err != nil {
		t.Fatal(err)
	}
	want := []sqlcgen.ClaimCleanupRow{{ID: alice.cleanup, UserID: alice.user, MailboxID: alice.mailbox}}
	if diff := cmp.Diff(want, claim()); diff != "" {
		t.Errorf("claimed cleanup:\n%s", diff)
	}
	if rows := claim(); len(rows) != 0 {
		t.Errorf("claimed twice: %v", rows)
	}

	gone := func(before, previewsBefore time.Time) int64 {
		n, err := q.DeleteOldCleanup(t.Context(), sqlcgen.DeleteOldCleanupParams{Before: before, PreviewsBefore: previewsBefore})
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	past := time.Now().Add(-time.Hour)
	if n := gone(past, past); n != 0 {
		t.Errorf("new rows are deleted: %d", n)
	}
	// The preview of bob goes, the running cleanup of alice stays.
	if n := gone(past, now); n != 1 {
		t.Errorf("previews: %d", n)
	}
	if n := gone(now, past); n != 3 {
		t.Errorf("old rows: %d", n)
	}
	if left := column(t, owner, "SELECT id::text FROM scan_mails"); len(left) != 0 {
		t.Errorf("mails of a scan are left: %v", left)
	}
}

// Down of the automatic rules leaves nothing for an older program to carry out by itself.
func TestDownOfAutomaticRulesKeepsProposals(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	conn, err := sql.Open("pgx", database.Owner)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	p := pool(t, database.Owner)
	seedRuns(t, p, seed(t, p, "alice"))
	provider, err := goose.NewProvider(goose.DialectPostgres, conn, os.DirFS("migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.ApplyVersion(t.Context(), 20261225195500, false); err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{"proposed"}, column(t, p, "SELECT state FROM actions")); diff != "" {
		t.Error(diff)
	}
}

func TestBackgroundFunctionsOfTheAutomaticRules(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner, app := pool(t, database.Owner), pool(t, database.App)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	seedRuns(t, owner, alice)
	seedRuns(t, owner, bob)
	seedDone(t, owner, alice)
	seedDone(t, owner, bob)
	q := sqlcgen.New(app)
	now := time.Now().Add(time.Minute)
	lease := now.Add(time.Minute)

	runs := map[uuid.UUID]uuid.UUID{}
	for range 3 {
		rows, err := q.ClaimRun(t.Context(), sqlcgen.ClaimRunParams{Now: now, LeaseUntil: lease})
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			runs[r.MailboxID] = r.UserID
		}
	}
	if diff := cmp.Diff(map[uuid.UUID]uuid.UUID{alice.mailbox: alice.user, bob.mailbox: bob.user}, runs); diff != "" {
		t.Errorf("claimed runs:\n%s", diff)
	}
	if _, err := owner.Exec(t.Context(), "UPDATE rule_runs SET state = 'running' WHERE user_id = $1", alice.user); err == nil {
		t.Error("a run works without a click")
	}

	undo := func() []sqlcgen.ClaimUndoRow {
		rows, err := q.ClaimUndo(t.Context(), sqlcgen.ClaimUndoParams{Now: now, LeaseUntil: lease})
		if err != nil {
			t.Fatal(err)
		}
		return rows
	}
	if rows := undo(); len(rows) != 0 {
		t.Errorf("claimed without a request: %v", rows)
	}
	if _, err := owner.Exec(t.Context(), `UPDATE actions SET state = 'done', undo_state = 'requested', undo_requested_at = now()
		WHERE id = $1`, alice.action); err != nil {
		t.Fatal(err)
	}
	want := []sqlcgen.ClaimUndoRow{{ID: alice.action, UserID: alice.user, MailboxID: alice.mailbox}}
	if diff := cmp.Diff(want, undo()); diff != "" {
		t.Errorf("claimed undo:\n%s", diff)
	}
	if rows := undo(); len(rows) != 0 {
		t.Errorf("claimed twice: %v", rows)
	}

	gone := func(before, previewsBefore time.Time) int64 {
		n, err := q.DeleteOldRuleRuns(t.Context(), sqlcgen.DeleteOldRuleRunsParams{Before: before, PreviewsBefore: previewsBefore})
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	past := time.Now().Add(-time.Hour)
	if _, err := owner.Exec(t.Context(), "UPDATE rule_runs SET state = 'running', confirmed_at = now() WHERE user_id = $1", alice.user); err != nil {
		t.Fatal(err)
	}
	if n := gone(past, past); n != 0 {
		t.Errorf("new rows are deleted: %d", n)
	}
	// The run of bob that nobody confirmed goes, the one of alice stays.
	if n := gone(past, now); n != 1 {
		t.Errorf("without a click: %d", n)
	}
	if n := gone(now, past); n != 1 {
		t.Errorf("old rows: %d", n)
	}
	if left := column(t, owner, "SELECT id::text FROM rule_run_mails"); len(left) != 0 {
		t.Errorf("mails of a run are left: %v", left)
	}
}

func TestDoneFolderScope(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	p := pool(t, database.Owner)
	first := seed(t, p, "first")
	second := seed(t, p, "second")
	seedDone(t, p, first)
	if _, err := p.Exec(t.Context(), "UPDATE done_folders SET mailbox_id=$1 WHERE user_id=$2", second.mailbox, first.user); err == nil {
		t.Fatal("cross-account mailbox accepted")
	}
	other := uuid.Must(uuid.NewV7())
	insert(t, p, []statement{{"INSERT INTO mailboxes (id,user_id,name,host,port,security,username,password,key_id) VALUES ($1,$2,'another','server',993,'tls','another','x','k')", []any{other, first.user}}})
	seedDone(t, p, person{user: first.user, mailbox: other})
	if _, err := p.Exec(t.Context(), "DELETE FROM mailboxes WHERE id=$1", first.mailbox); err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{other.String()}, column(t, p, "SELECT mailbox_id::text FROM done_folders WHERE created_at=updated_at")); diff != "" {
		t.Error(diff)
	}
}

// Rows of the last release stay on, and a rollback keeps what was off without hiding it from the
// program before.
func TestDoneFolderStateOutlivesARollback(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	database := dbtest.New(t)
	conn, err := sql.Open("pgx", database.Owner)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, conn, os.DirFS("migrations"))
	if err != nil {
		t.Fatal(err)
	}
	owner := pool(t, database.Owner)
	if err := errors.Join(ai.Migrate(ctx, owner), db.AccountStorage.Migrate(ctx, owner)); err != nil {
		t.Fatal(err)
	}
	const version = 20270101225018
	if _, err := provider.UpTo(ctx, version-1); err != nil {
		t.Fatal(err)
	}
	people := map[string]person{}
	for _, name := range []string{"on", "off", "again", "gone"} {
		people[name] = seed(t, owner, name)
		seedDone(t, owner, people[name])
	}
	states := func() map[string]string {
		t.Helper()
		out := map[string]string{}
		for name, p := range people {
			out[name] = strings.Join(column(t, owner, "SELECT enabled::text FROM done_folders WHERE user_id = $1", p.user), ",")
		}
		return out
	}
	migrate := func(up bool) {
		t.Helper()
		if _, err := provider.ApplyVersion(ctx, version, up); err != nil {
			t.Fatal(err)
		}
	}
	migrate(true)
	if diff := cmp.Diff(map[string]string{"on": "true", "off": "true", "again": "true", "gone": "true"}, states()); diff != "" {
		t.Fatalf("legacy rows:\n%s", diff)
	}
	for _, name := range []string{"off", "again", "gone"} {
		insert(t, owner, []statement{{"UPDATE done_folders SET enabled = false WHERE user_id = $1", []any{people[name].user}}})
	}
	migrate(false)
	app := pool(t, database.App)
	var denied *pgconn.PgError
	if _, err := app.Exec(ctx, "SELECT id FROM done_folders_rollback.disabled"); !errors.As(err, &denied) || denied.Code != "42501" {
		t.Errorf("the role of the server reads the rollback: %v", err)
	}
	insert(t, owner, []statement{
		{"UPDATE done_folders SET folder = 'Again', updated_at = now() WHERE user_id = $1", []any{people["again"].user}},
		{"DELETE FROM done_folders WHERE user_id = $1", []any{people["gone"].user}},
	})
	migrate(true)
	if diff := cmp.Diff(map[string]string{"on": "true", "off": "false", "again": "true", "gone": ""}, states()); diff != "" {
		t.Errorf("after the rollback:\n%s", diff)
	}
	if left := column(t, owner, "SELECT nspname::text FROM pg_namespace WHERE nspname = 'done_folders_rollback'"); len(left) != 0 {
		t.Error("the rollback storage is left")
	}
	// Somebody else's schema of that name is not touched.
	migrate(false)
	admin := pool(t, database.Admin)
	insert(t, admin, []statement{{"ALTER SCHEMA done_folders_rollback OWNER TO CURRENT_USER", nil}})
	if _, err := provider.ApplyVersion(ctx, version, true); err == nil || !strings.Contains(err.Error(), "rollback schema in use") {
		t.Errorf("a foreign schema is used: %v", err)
	}
}

func TestDoneFolderQueries(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	database := dbtest.NewMigrated(t)
	owner, app := pool(t, database.Owner), pool(t, database.App)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	other := uuid.Must(uuid.NewV7())
	insert(t, owner, []statement{
		{"INSERT INTO mailboxes (id,user_id,name,host,port,security,username,password,key_id) VALUES ($1,$2,'another','server',993,'tls','another','x','k')", []any{other, alice.user}},
		{"UPDATE messages SET sender_address = 'A@Example.org' WHERE id = ANY($1)", []any{[]uuid.UUID{alice.message, bob.message}}},
	})
	as := func(user uuid.UUID, fn func(q *sqlcgen.Queries) error) {
		t.Helper()
		if err := db.InUserTx(ctx, app, user, fn); err != nil {
			t.Fatal(err)
		}
	}
	save := func(p person, kind, key, folder string) (id uuid.UUID) {
		t.Helper()
		as(p.user, func(q *sqlcgen.Queries) (err error) {
			id, err = q.SaveDoneFolder(ctx, sqlcgen.SaveDoneFolderParams{ID: uuid.Must(uuid.NewV7()), UserID: p.user, MailboxID: p.mailbox, KeyKind: kind, KeyValue: key, Folder: folder})
			return err
		})
		return id
	}
	first := save(alice, "sender", " a@example.ORG ", "Work")
	elsewhere := save(person{user: alice.user, mailbox: other}, "sender", "a@example.org", "Else")
	foreign := save(bob, "sender", "a@example.org", "Bob")
	if again := save(alice, "sender", "A@example.org", "Bills"); again != first {
		t.Errorf("remembering again changes the id from %s to %s", first, again)
	}
	set := func(enabled bool) {
		t.Helper()
		as(alice.user, func(q *sqlcgen.Queries) error {
			_, err := q.UpdateDoneFolder(ctx, sqlcgen.UpdateDoneFolderParams{UserID: alice.user, ID: first, Folder: "Bills", Enabled: enabled})
			return err
		})
	}
	// The folder that Done and the sorting of the archive use, and the one the picker starts with.
	check := func(want, picker string) {
		t.Helper()
		as(alice.user, func(q *sqlcgen.Queries) error {
			text := func(p *string) string {
				if p == nil {
					return ""
				}
				return *p
			}
			m, err := q.GetMessage(ctx, sqlcgen.GetMessageParams{UserID: alice.user, ID: alice.message})
			if err != nil {
				return err
			}
			routes, err := q.SortRoutes(ctx, sqlcgen.SortRoutesParams{UserID: alice.user, MailboxID: alice.mailbox, Senders: []string{"a@example.org"}, Lists: []string{""}, Uids: []int64{1}})
			if err != nil {
				return err
			}
			if text(m.SenderFolder) != want || len(routes) != 1 || text(routes[0].SenderFolder) != want || text(m.PreferenceFolder) != picker {
				t.Errorf("folders %q %+v and picker %q, want %q and %q", text(m.SenderFolder), routes, text(m.PreferenceFolder), want, picker)
			}
			return nil
		})
	}
	check("Bills", "Bills")
	set(false)
	check("", "Bills")
	// A list is another key than its sender.
	insert(t, owner, []statement{{"UPDATE messages SET list_id = 'News.example.org' WHERE id = $1", []any{alice.message}}})
	set(true)
	check("Bills", "")
	insert(t, owner, []statement{{"UPDATE messages SET list_id = '' WHERE id = $1", []any{alice.message}}})
	set(false)
	if again := save(alice, "sender", "a@example.org", "Bills"); again != first {
		t.Error("switching on by remembering changes the id")
	}
	check("Bills", "Bills")

	as(bob.user, func(q *sqlcgen.Queries) error {
		if _, err := q.GetDoneFolder(ctx, sqlcgen.GetDoneFolderParams{UserID: alice.user, ID: first}); !db.IsNoRows(err) {
			t.Errorf("bob reads the folder of alice: %v", err)
		}
		n, err := q.DeleteDoneFolder(ctx, sqlcgen.DeleteDoneFolderParams{UserID: alice.user, ID: first})
		if n != 0 {
			t.Error("bob deletes the folder of alice")
		}
		return err
	})
	set(false)
	var ids []uuid.UUID
	as(alice.user, func(q *sqlcgen.Queries) error {
		before := uuid.Max
		for {
			rows, err := q.ListDoneFolders(ctx, sqlcgen.ListDoneFoldersParams{UserID: alice.user, BeforeID: before, MaxRows: 1})
			if err != nil || len(rows) == 0 {
				return err
			}
			before = rows[0].ID
			ids = append(ids, before)
		}
	})
	if diff := cmp.Diff([]uuid.UUID{elsewhere, first}, ids); diff != "" {
		t.Errorf("pages with the one that is off:\n%s", diff)
	}
	insert(t, owner, []statement{{"DELETE FROM mailboxes WHERE id = $1", []any{alice.mailbox}}})
	if diff := cmp.Diff([]string{elsewhere.String(), foreign.String()}, column(t, owner, "SELECT id::text FROM done_folders ORDER BY id")); diff != "" {
		t.Errorf("after the mailbox is gone:\n%s", diff)
	}
}

func seedApproval(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	insert(t, p, []statement{{"INSERT INTO model_approvals(user_id,choice_hash) VALUES($1,$2)", []any{ids.user, make([]byte, 32)}}})
}

func TestModelStorage(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	database := dbtest.NewMigrated(t)
	if err := db.Migrate(ctx, database.Owner, slog.New(slog.DiscardHandler)); err != nil {
		t.Fatal(err)
	}
	owner, app := pool(t, database.Owner), pool(t, database.App)
	alice, bob := seed(t, owner, "alice"), seed(t, owner, "bob")
	store := ai.Postgres{Pool: app}
	for _, person := range []person{alice, bob} {
		seedApproval(t, owner, person)
		id := person.user.String()
		if _, err := store.Reserve(ctx, id, ai.Operator, 10, ai.Limits{}); err != nil {
			t.Fatal(err)
		}
		insert(t, owner, []statement{{"INSERT INTO ai_models(subject_id,provider,endpoint,model,sealed_key) VALUES($1,'openai','https://example.com','m','x')", []any{id}}})
	}
	for _, table := range []string{"ai_models", "ai_subject_totals", "ai_reservations"} {
		if len(column(t, app, "SELECT subject_id FROM "+table)) != 0 {
			t.Fatal(table)
		}
		tx, err := app.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, "SELECT set_config('ai.subject_id',$1,true)", alice.user.String()); err != nil {
			t.Fatal(err)
		}
		var n int
		if err = tx.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&n); err != nil || n != 1 {
			t.Fatal(table, n, err)
		}
		if _, err = tx.Exec(ctx, "UPDATE "+table+" SET subject_id=$1", bob.user.String()); err == nil {
			t.Fatal(table)
		}
		_ = tx.Rollback(ctx)
	}
	for _, query := range []string{"SELECT * FROM ai_go_version", "DELETE FROM ai_operator_totals", "DELETE FROM ai_subject_totals", "DELETE FROM ai_reservations"} {
		if _, err := app.Exec(ctx, query); err == nil {
			t.Fatal(query)
		}
	}
	if err := db.InUserTx(ctx, app, alice.user, func(q *sqlcgen.Queries) error { return q.DeleteUser(ctx, alice.user) }); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"ai_models", "ai_subject_totals", "ai_reservations"} {
		if diff := cmp.Diff([]string{bob.user.String()}, column(t, owner, "SELECT subject_id FROM "+table)); diff != "" {
			t.Error(diff)
		}
	}
	if diff := cmp.Diff([]string{"20"}, column(t, owner, "SELECT tokens::text FROM ai_operator_totals")); diff != "" {
		t.Error(diff)
	}
}

func TestUpgradeModelStorage(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	database := dbtest.New(t)
	conn, err := sql.Open("pgx", database.Owner)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, conn, os.DirFS("migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = provider.UpTo(ctx, 20261225195500); err != nil {
		t.Fatal(err)
	}
	owner := pool(t, database.Owner)
	alice := seed(t, owner, "alice")
	if err = db.Migrate(ctx, database.Owner, slog.New(slog.DiscardHandler)); err != nil {
		t.Fatal(err)
	}
	app := pool(t, database.App)
	if len(column(t, owner, "SELECT user_id::text FROM model_approvals")) != 0 {
		t.Fatal("upgrade enabled processing")
	}
	if _, err = app.Exec(ctx, "DELETE FROM ai_reservations"); err == nil {
		t.Fatal("unexpected delete grant")
	}
	seedApproval(t, owner, alice)
	if _, err = provider.ApplyVersion(ctx, 20261228145700, false); err != nil {
		t.Fatal(err)
	}
	if _, err = app.Exec(ctx, "SELECT * FROM approval_rollback.model_approvals"); err == nil {
		t.Fatal("rollback is readable")
	}
	if err = db.Migrate(ctx, database.Owner, slog.New(slog.DiscardHandler)); err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{alice.user.String()}, column(t, owner, "SELECT user_id::text FROM model_approvals")); diff != "" {
		t.Error(diff)
	}
}

func TestSharedReservationsAcrossPools(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	database := dbtest.NewMigrated(t)
	user := seed(t, pool(t, database.Owner), "alice").user.String()
	results := make(chan error, 2)
	limit := int64(100)
	for range 2 {
		store := ai.Postgres{Pool: pool(t, database.App)}
		go func() {
			_, err := store.Reserve(ctx, user, ai.Operator, 60, ai.Limits{Subject: &limit})
			results <- err
		}()
	}
	first, second := <-results, <-results
	if first != nil {
		first, second = second, first
	}
	if first != nil || !errors.Is(second, ai.ErrOperatorLimit) {
		t.Fatal(first, second)
	}
}

func TestObservationRetention(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner, app := pool(t, database.Owner), pool(t, database.App)
	ids := seed(t, owner, "alice")
	seedServices(t, owner, ids)
	ctx := t.Context()
	var sender uuid.UUID
	if err := owner.QueryRow(ctx, "SELECT id FROM service_senders WHERE user_id=$1", ids.user).Scan(&sender); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)
	observation := sqlcgen.ObserveServiceParams{UserID: ids.user, MailboxID: ids.mailbox, SenderID: sender, MessageIDHash: make([]byte, 32), ObservedAt: at}
	q := sqlcgen.New(owner)
	if n, err := q.ObserveService(ctx, observation); err != nil || n != 1 {
		t.Fatalf("first observation %d %v", n, err)
	}
	observation.ObservedAt = at.AddDate(0, 0, 91)
	if n, err := q.ObserveService(ctx, observation); err != nil || n != 0 {
		t.Fatalf("repeat observation %d %v", n, err)
	}
	if err := sqlcgen.New(app).ExpireServices(ctx, at.AddDate(0, 0, 1)); err != nil {
		t.Fatal(err)
	}
	if got := column(t, owner, "SELECT sender_id::text FROM service_observations"); !slices.Equal(got, []string{sender.String()}) {
		t.Fatalf("remaining observations %v", got)
	}
	insert(t, owner, []statement{
		{"UPDATE services SET manual=true, display_name='Edited' WHERE user_id=$1", []any{ids.user}},
		{"INSERT INTO service_senders(user_id,mailbox_id,service_id,sender,last_observed_at,manual) SELECT user_id,mailbox_id,id,x.sender,$1,x.manual FROM services CROSS JOIN (VALUES ('new@example.org',false),('chosen@example.org',true)) x(sender,manual)", []any{at}},
	})
	if err := sqlcgen.New(app).ExpireServices(ctx, observation.ObservedAt.AddDate(0, 0, -90)); err != nil {
		t.Fatal(err)
	}
	if got := column(t, owner, "SELECT sender FROM service_senders JOIN services ON service_id=services.id WHERE display_name='Edited' ORDER BY sender"); !slices.Equal(got, []string{"a@example.org", "chosen@example.org"}) {
		t.Fatalf("retained senders %v", got)
	}
	if _, err := owner.Exec(ctx, "DELETE FROM mailboxes WHERE id=$1", ids.mailbox); err != nil {
		t.Fatal(err)
	}
	if got := column(t, owner, "SELECT id::text FROM service_observations UNION ALL SELECT id::text FROM services UNION ALL SELECT id::text FROM service_senders"); len(got) != 0 {
		t.Fatal("mailbox deletion left service records")
	}
}

func TestObserveHeadersReplay(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner := pool(t, database.Owner)
	ids := seed(t, owner, "alice")
	q := sqlcgen.New(owner)
	page := sqlcgen.ObserveHeadersParams{UserID: ids.user, MailboxID: ids.mailbox}
	for i := range 5 {
		hash := make([]byte, 32)
		hash[0] = byte(i)
		page.ObservedAt = append(page.ObservedAt, time.Date(2026, 1, 5-i, 0, 0, 0, 0, time.UTC))
		page.Hashes = append(page.Hashes, hash)
		page.Senders = append(page.Senders, fmt.Sprintf("sender%d@example.org", i%2))
		page.Names = append(page.Names, "Example")
		page.Kinds = append(page.Kinds, "service")
		page.Keys = append(page.Keys, "domain:example.org")
	}
	for range 2 {
		if err := q.ObserveHeaders(t.Context(), page); err != nil {
			t.Fatal(err)
		}
		for i := range page.ObservedAt {
			page.ObservedAt[i] = page.ObservedAt[i].AddDate(0, 0, -10)
		}
	}
	if got := column(t, owner, "SELECT to_char(last_observed_at AT TIME ZONE 'UTC','YYYY-MM-DD') FROM service_senders ORDER BY sender"); !slices.Equal(got, []string{"2026-01-05", "2026-01-04"}) {
		t.Fatalf("sender dates after replay %v", got)
	}
	if got := column(t, owner, "SELECT to_char(last_observed_at AT TIME ZONE 'UTC','YYYY-MM-DD') FROM services"); !slices.Equal(got, []string{"2026-01-05"}) {
		t.Fatalf("service dates after replay %v", got)
	}
	if got := column(t, owner, "SELECT count(*)::text FROM service_observations o JOIN service_senders s ON o.sender_id=s.id GROUP BY s.service_id"); !slices.Equal(got, []string{"5"}) {
		t.Fatalf("observations after replay %v", got)
	}
}

func seedSort(t *testing.T, p *pgxpool.Pool, ids person) {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	insert(t, p, []statement{
		{"INSERT INTO archive_sorts(id,user_id,mailbox_id,source_folder) VALUES ($1,$2,$3,'Archive')", []any{id, ids.user, ids.mailbox}},
		{"INSERT INTO archive_sort_mails(user_id,mailbox_id,sort_id,uid,message_id_hash,was_unread) VALUES ($1,$2,$3,1,sha256('message'),true)", []any{ids.user, ids.mailbox, id}},
	})
}

func TestArchiveSortLeaseAndExpiry(t *testing.T) {
	t.Parallel()
	database := dbtest.NewMigrated(t)
	owner, app := pool(t, database.Owner), pool(t, database.App)
	ids := seed(t, owner, "alice")
	seedSort(t, owner, ids)
	ctx := t.Context()
	q := sqlcgen.New(app)
	now := time.Date(2030, 1, 1, 0, 0, 0, 0, time.UTC)
	if _, err := owner.Exec(ctx, "UPDATE archive_sorts SET created_at=$1, next_run_at=$1", now); err != nil {
		t.Fatal(err)
	}
	claim := func(at time.Time, want int) {
		t.Helper()
		rows, err := q.ClaimSort(ctx, sqlcgen.ClaimSortParams{AtTime: at, LeaseUntil: at.Add(time.Minute)})
		if err != nil || len(rows) != want {
			t.Fatalf("claimed %d jobs, want %d, error %v", len(rows), want, err)
		}
	}
	claim(now, 1)
	claim(now.Add(time.Second), 0)
	claim(now.Add(2*time.Minute), 1)
	expire := func(want int) {
		t.Helper()
		if err := q.ExpireSorts(ctx, sqlcgen.ExpireSortsParams{Before: now.Add(-time.Hour), Previews: now.Add(time.Hour)}); err != nil {
			t.Fatal(err)
		}
		var got int
		if err := owner.QueryRow(ctx, "SELECT count(*) FROM archive_sort_mails").Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Fatalf("kept %d mail records, want %d", got, want)
		}
	}
	expire(1)
	if _, err := owner.Exec(ctx, "UPDATE archive_sorts SET state='preview', updated_at=$1", now); err != nil {
		t.Fatal(err)
	}
	claim(now.Add(4*time.Minute), 0)
	expire(0)
}

func rollbackRoutes(t *testing.T, p, app *pgxpool.Pool, ids person, version int64) func(bool) {
	t.Helper()
	var lock, exposure, stored, schema string
	switch version {
	case 20261229180558:
		schema = "service_actions_rollback"
		lock = "SELECT id FROM actions WHERE user_id<>$1 FOR UPDATE"
		exposure = `SELECT EXISTS(SELECT FROM actions) OR EXISTS(SELECT FROM inbox_agent_claim_action(now(),now(),NULL) WHERE user_id=$1)
			OR has_schema_privilege(current_user,$2,'USAGE')`
		insert(t, p, []statement{{"UPDATE actions SET state='confirmed',kind='archive',service_route=true,create_folder=true,moved_to='Archive/Test' WHERE id=$1", []any{ids.action}}})
		stored = "SELECT id::text||state||moved_to||service_route::text||create_folder::text FROM actions WHERE service_route AND lease_expires_at IS NULL AND undo_lease_expires_at IS NULL"
	case 20261229181546:
		schema = "sort_rollback"
		lock = "SELECT id FROM cleanups WHERE user_id<>$1 FOR UPDATE"
		exposure = `SELECT EXISTS(SELECT FROM cleanups) OR EXISTS(SELECT FROM inbox_agent_claim_cleanup(now(),now()) WHERE user_id=$1)
			OR has_schema_privilege(current_user,$2,'USAGE')`
		seedCleanup(t, p, ids)
		insert(t, p, []statement{
			{"UPDATE cleanups SET kind='archive',target_folder='Archive',created_at=now()-interval '2 days' WHERE id=$1", []any{ids.cleanup}},
			{"INSERT INTO cleanups(user_id,id,mailbox_id,kind,target_folder,sender_address,uid_validity,uids,total_count) VALUES($1,gen_random_uuid(),$2,'archive','Archive','y@example.org',1,'{1}',1)", []any{ids.user, ids.mailbox}},
			{"INSERT INTO cleanups(user_id,id,mailbox_id,kind,target_folder,sender_address,uid_validity,uids,total_count,state,confirmed_at) VALUES($1,gen_random_uuid(),$2,'archive','Archive','x@example.org',1,'{1}',1,'running',now())", []any{ids.user, ids.mailbox}},
			{"INSERT INTO archive_sort_mails(user_id,mailbox_id,cleanup_id,uid,message_id_hash,was_unread,target,state) SELECT user_id,mailbox_id,id,1,sha256('m'),true,'Archive/Test','ready' FROM cleanups WHERE user_id=$1", []any{ids.user}},
		})
		stored = "SELECT c.id::text||c.state||m.target FROM cleanups c JOIN archive_sort_mails m ON c.id=m.cleanup_id WHERE c.created_at > now()-interval '1 day' AND lease_expires_at IS NULL ORDER BY c.id"
	case 20261229182556:
		schema = "run_routes_rollback"
		lock = "SELECT id FROM rule_runs WHERE user_id<>$1 FOR UPDATE"
		exposure = `SELECT EXISTS(SELECT FROM rule_runs) OR EXISTS(SELECT FROM inbox_agent_claim_rule_run(now(),now()) WHERE user_id=$1)
			OR has_schema_privilege(current_user,$2,'USAGE')`
		seedRuns(t, p, ids)
		insert(t, p, []statement{
			{"UPDATE rule_runs SET sort_by_service=true,kind='archive',target_folder='Archive',state='running',confirmed_at=now() WHERE user_id=$1", []any{ids.user}},
			{"UPDATE rule_run_mails SET target='Archive/Test',create_folder=true WHERE user_id=$1", []any{ids.user}},
			{"INSERT INTO rule_runs(user_id,id,mailbox_id,kind,target_folder,state,sort_by_service) VALUES($1,gen_random_uuid(),$2,'archive','Archive','preview',true)", []any{ids.user, ids.mailbox}},
		})
		stored = "SELECT r.id::text||r.state||coalesce(m.target||m.create_folder::text,'') FROM rule_runs r LEFT JOIN rule_run_mails m ON r.id=m.run_id WHERE sort_by_service AND lease_expires_at IS NULL ORDER BY r.id"
	default:
		return func(bool) {}
	}
	before := column(t, p, stored)
	if len(before) == 0 {
		t.Fatal("missing route fixture")
	}
	return func(up bool) {
		t.Helper()
		if up {
			if diff := cmp.Diff(before, column(t, p, stored)); diff != "" {
				t.Error(diff)
			}
			return
		}
		if version == 20261229181546 {
			var expired int64
			if err := app.QueryRow(t.Context(), "SELECT inbox_agent_delete_old_cleanup(now()-interval '90 days',now()-interval '1 day')").Scan(&expired); err != nil || expired != 1 {
				t.Fatalf("expired %d previews: %v", expired, err)
			}
		}
		// Earlier migration fixtures can be due first. Isolate this claim
		// without changing their state after the transaction.
		ownerTx, err := p.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = ownerTx.Rollback(t.Context()) }()
		if _, err = ownerTx.Exec(t.Context(), lock, ids.user); err != nil {
			t.Fatal(err)
		}
		tx, err := app.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(t.Context()) }()
		if _, err = tx.Exec(t.Context(), "SELECT set_config('app.user_id',$1,true)", ids.user.String()); err != nil {
			t.Fatal(err)
		}
		var exposed bool
		if err = tx.QueryRow(t.Context(), exposure, ids.user, schema).Scan(&exposed); err != nil || exposed {
			t.Fatalf("rollback %s exposed=%v err=%v", schema, exposed, err)
		}
	}
}

func TestServiceMailboxReferences(t *testing.T) {
	t.Parallel()
	owner := pool(t, dbtest.NewMigrated(t).Owner)
	ids := seed(t, owner, "alice")
	seedServices(t, owner, ids)
	seedSort(t, owner, ids)
	other := uuid.New()
	insert(t, owner, []statement{{"INSERT INTO mailboxes(id,user_id,name,host,port,security,username,password,key_id) VALUES($1,$2,'other','h',993,'tls','other','x','k')", []any{other, ids.user}}})
	for _, query := range []string{
		"UPDATE service_senders SET mailbox_id=$1",
		"UPDATE service_observations SET mailbox_id=$1",
		"UPDATE archive_sort_mails SET mailbox_id=$1",
	} {
		_, err := owner.Exec(t.Context(), query, other)
		var fk *pgconn.PgError
		if !errors.As(err, &fk) || fk.Code != "23503" {
			t.Errorf("%s mailbox mismatch: %v", query, err)
		}
	}
}

func stopOrdinaryJobs(t *testing.T, owner, app *pgxpool.Pool, version int64) {
	t.Helper()
	ids := seed(t, owner, fmt.Sprintf("stop %d", version))
	seedCleanup(t, owner, ids)
	seedRuns(t, owner, ids)
	insert(t, owner, []statement{
		{"UPDATE cleanups SET state='running', confirmed_at=now() WHERE user_id=$1", []any{ids.user}},
		{"UPDATE rule_runs SET state='running', confirmed_at=now() WHERE user_id=$1", []any{ids.user}},
	})
	ctx := t.Context()
	tx, err := app.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// The previous release had no archive_sorts update. Give that part of
	// the current query an empty table on schemas without archive sorts.
	if version <= 20261229181546 {
		if _, err := tx.Exec(ctx, "CREATE TEMP TABLE archive_sorts(user_id uuid, lease_expires_at timestamptz)"); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.StopJobs(ctx, tx, ids.user); err != nil {
		t.Errorf("stop after down %d: %v", version, err)
		return
	}
	var stopped bool
	err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM actions WHERE lease_expires_at='infinity')
		AND EXISTS(SELECT FROM cleanups WHERE lease_expires_at='infinity')
		AND EXISTS(SELECT FROM rule_runs WHERE lease_expires_at='infinity')`).Scan(&stopped)
	if err != nil || !stopped {
		t.Fatalf("stop after down %d: stopped=%v err=%v", version, stopped, err)
	}
}
