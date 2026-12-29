// SPDX-License-Identifier: Elastic-2.0

// Package models binds provider selection and approval to an account.
package models

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
)

// ErrDisabled covers absent and stale consent.
var ErrDisabled = errors.New("model selection needs approval")

// Manager holds immutable installation policy.
type Manager struct {
	pool   *pgxpool.Pool
	store  ai.Postgres
	policy config.AI
	config ai.Config
	key    ai.Secret
}

// Operator preserves keyless installations.
func Operator(c config.AI) ai.Config {
	cfg := ai.Config{AllowLocalOperator: true}
	if c.BaseURL != "" {
		cfg.Operator = &ai.Credentials{Model: ai.Model{Provider: ai.OpenAI, Endpoint: c.BaseURL, Name: c.Model}}
		if c.Key.Reveal() != "" {
			cfg.Operator.Key = ai.NewSecret(c.Key.Reveal())
		}
	}
	return cfg
}

// New uses a separate runtime pool for ai-go transactions so callers
// holding account locks cannot exhaust the connections needed by the store.
func New(ctx context.Context, p *pgxpool.Pool, c config.AI, secret []byte) (*Manager, error) {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("inbox-agent/ai-go/credentials/v1"))
	cfg := Operator(c)
	cfg.AllowOwn = c.AllowOwn
	m := &Manager{pool: p, policy: c, config: cfg, key: ai.NewSecret(string(mac.Sum(nil)))}
	if _, err := ai.New(cfg, m.store, m.key); err != nil {
		return nil, err
	}
	pool, err := pgxpool.NewWithConfig(ctx, p.Config())
	if err != nil {
		return nil, err
	}
	m.store.Pool = pool
	return m, nil
}

// Close releases the library pool.
func (m *Manager) Close() { m.store.Pool.Close() }

type snapshot struct {
	ai.Store
	record *ai.Record
}

func (s snapshot) Read(context.Context, string) (*ai.Record, error) { return s.record, nil }

func selection(source ai.Source, model ai.Model, provider, country string, eligible, key bool) *gen.ModelSelection {
	if provider == "" {
		u, _ := url.Parse(model.Endpoint)
		provider = u.Host
	}
	data, _ := json.Marshal([]string{string(source), string(model.Provider), model.Endpoint, model.Name, provider, country})
	hash := sha256.Sum256(data)
	return &gen.ModelSelection{Id: hex.EncodeToString(hash[:]), Name: model.Name, Protocol: gen.ModelSelectionProtocol(model.Provider), Endpoint: model.Endpoint, Provider: provider, Country: country, Eligible: eligible, HasKey: key}
}

type session struct {
	service *ai.Service
	state   gen.ModelState
	current *gen.ModelSelection
}

func (m *Manager) load(ctx context.Context, q *sqlcgen.Queries, user uuid.UUID, email, expected string) (session, error) {
	id := user.String()
	allowed := len(m.policy.AllowedEmails) == 0 || slices.Contains(m.policy.AllowedEmails, strings.ToLower(email))
	admission := ai.Admission{OperatorSubjects: []string{}, OperatorLimit: m.policy.DailyTokens, Store: budget{Postgres: m.store, queries: q, manager: m, user: user, expected: expected}}
	if allowed {
		admission.OperatorSubjects = []string{id}
	}
	store := snapshot{Store: m.store}
	var err error
	if m.config.AllowOwn {
		store.record, err = m.store.Read(ctx, id)
		if err != nil {
			return session{}, ai.ErrStorage
		}
	}
	svc, err := ai.NewWithAdmission(m.config, store, m.key, admission)
	if err != nil {
		return session{}, err
	}
	s := session{service: svc, state: gen.ModelState{AllowOwn: m.config.AllowOwn}}
	if op := m.config.Operator; op != nil && allowed {
		s.state.Operator = selection(ai.Operator, op.Model, m.policy.Provider, m.policy.Country, allowed, false)
	}
	choice, err := svc.Resolve(ctx, id)
	switch {
	case errors.Is(err, ai.ErrNoModel):
		return s, nil
	case err != nil:
		return s, err
	case choice.Source == ai.Own:
		s.state.Own = selection(ai.Own, choice.Model, "", "", true, true)
		s.current = s.state.Own
	case allowed:
		s.current = s.state.Operator
		if m.policy.DailyTokens != nil {
			used, err := q.SharedTokens(ctx, id)
			if err != nil {
				return s, ai.ErrStorage
			}
			s.state.Exhausted = used >= *m.policy.DailyTokens
		}
	default:
		return s, nil
	}
	s.state.Effective = &s.current.Id
	approval, err := q.ModelApproval(ctx, user)
	if err != nil && !db.IsNoRows(err) {
		return s, ai.ErrStorage
	}
	s.state.Enabled = hex.EncodeToString(approval) == s.current.Id
	return s, nil
}

// Update holds exactly one settings operation.
type Update struct {
	Save            *gen.ModelEntry
	Remove, Disable bool
	Approve         *string
	Test            *gen.ModelTest
}

func credentials(e gen.ModelEntry) (ai.Credentials, error) {
	c := ai.Credentials{Model: ai.Model{Provider: ai.Provider(e.Protocol), Endpoint: e.Endpoint, Name: e.Name}}
	if e.Retain == (e.Key != nil) {
		return c, ai.ErrInvalid
	}
	if e.Key != nil {
		c.Key = ai.NewSecret(*e.Key)
	}
	return c, nil
}

func (m *Manager) apply(ctx context.Context, q *sqlcgen.Queries, user uuid.UUID, s session, u Update) error {
	switch {
	case u.Disable:
		return q.DisableModel(ctx, user)
	case u.Approve != nil:
		if s.current == nil || s.current.Id != *u.Approve {
			return ErrDisabled
		}
		hash, _ := hex.DecodeString(s.current.Id)
		return q.ApproveModel(ctx, sqlcgen.ApproveModelParams{UserID: user, ChoiceHash: hash})
	case u.Remove:
		if err := s.service.Remove(ctx, user.String()); err != nil {
			return err
		}
		return q.DisableModel(ctx, user)
	case u.Save != nil:
		c, err := credentials(*u.Save)
		if err != nil {
			return err
		}
		if err = s.service.Save(ctx, user.String(), c); err != nil {
			return err
		}
		if s.state.Own == nil || s.state.Own.Id != selection(ai.Own, c.Model, "", "", true, true).Id {
			return q.DisableModel(ctx, user)
		}
	}
	return nil
}

// budget serializes the reservation with account deletion. Settle only
// updates an existing hold, so it cannot recreate a deleted account's data.
type budget struct {
	queries *sqlcgen.Queries
	ai.Postgres
	manager  *Manager
	user     uuid.UUID
	expected string
}

func (b budget) Reserve(ctx context.Context, id string, source ai.Source, estimate int64, limits ai.Limits) (string, error) {
	q := b.queries
	email, err := q.LockModelUser(ctx, b.user)
	if err != nil {
		return "", ai.ErrStorage
	}
	// Only shared calls have limits. Recheck access after waiting for the
	// lock. Explicit tests use invented data and need no approval.
	s, err := b.manager.load(ctx, q, b.user, email, "")
	if err != nil {
		return "", err
	}
	if s.current == nil || s.current != s.state.Operator || (b.expected != "" && (!s.state.Enabled || s.current.Id != b.expected)) {
		return "", ErrDisabled
	}
	return b.Postgres.Reserve(ctx, id, source, estimate, limits)
}

// use prepares the request under the account lock. Reserve uses the same transaction
// so it cannot wait for another connection or queue behind a pending deletion.
func (m *Manager) use(ctx context.Context, user uuid.UUID, expected string, fn func(context.Context, session) error) error {
	return db.DispatchHTTP(ctx, m.pool, user, func(ctx context.Context, q *sqlcgen.Queries) error {
		account, err := q.GetUser(ctx, user)
		if err != nil {
			return ai.ErrStorage
		}
		s, err := m.load(ctx, q, user, account.Email, expected)
		if err != nil {
			return err
		}
		return fn(ctx, s)
	})
}

// Settings serializes changes with account deletion.
func (m *Manager) Settings(ctx context.Context, user uuid.UUID, u Update) (gen.ModelState, error) {
	entry := u.Save
	if u.Test != nil {
		entry = u.Test.Entry
	}
	if entry != nil && (utf8.RuneCountInString(entry.Name) > config.MaxModelName ||
		utf8.RuneCountInString(entry.Endpoint) > 2048 ||
		(entry.Key != nil && (*entry.Key == "" || utf8.RuneCountInString(*entry.Key) > 8192))) {
		return gen.ModelState{}, ai.ErrInvalid
	}
	if u == (Update{}) || u.Test != nil {
		var state gen.ModelState
		err := m.use(ctx, user, "", func(ctx context.Context, s session) error {
			state = s.state
			if u.Test != nil {
				d := s.probe(ctx, user.String(), *u.Test)
				state.Diagnostic = &d
			}
			return nil
		})
		return state, err
	}
	return db.InUser(ctx, m.pool, user, func(q *sqlcgen.Queries) (gen.ModelState, error) {
		email, err := q.LockModelUser(ctx, user)
		if err != nil {
			return gen.ModelState{}, ai.ErrStorage
		}
		s, err := m.load(ctx, q, user, email, "")
		if err != nil && (u.Disable || u.Remove) {
			if u.Remove {
				svc, e := ai.New(m.config, m.store, m.key)
				if e != nil {
					return gen.ModelState{}, e
				}
				if e = svc.Remove(ctx, user.String()); e != nil {
					return gen.ModelState{}, e
				}
			}
			return gen.ModelState{AllowOwn: m.config.AllowOwn}, q.DisableModel(ctx, user)
		}
		if err != nil {
			return gen.ModelState{}, err
		}
		if err = m.apply(ctx, q, user, s, u); err != nil {
			return gen.ModelState{}, err
		}
		s, err = m.load(ctx, q, user, email, "")
		return s.state, err
	})
}

// Complete rechecks the exact selection seen before fetching mail after
// leaving the queue. Resolve and Complete read the same opaque record.
func (m Manager) Complete(ctx context.Context, user uuid.UUID, expected string, r ai.Request) (string, string, error) {
	// This request owns its copy of the config. Replies and probes use the default effort.
	if r.Schema != nil && r.Schema.Name == "summary" && m.config.Operator != nil {
		m.config.OperatorReasoningEffort = m.policy.ReasoningEffort
	}
	var text, name string
	err := m.use(ctx, user, expected, func(ctx context.Context, s session) error {
		if !s.state.Enabled || s.current.Id != expected {
			return ErrDisabled
		}
		result, err := s.service.Complete(ctx, user.String(), r)
		text, name = result.Answer, s.current.Name
		return err
	})
	return text, name, err
}

func (s session) probe(ctx context.Context, id string, t gen.ModelTest) gen.ModelStateDiagnostic {
	var d ai.Diagnostic
	var err error
	switch {
	case t.Entry != nil && t.Selection == nil:
		c, e := credentials(*t.Entry)
		if e != nil {
			return "invalidAddress"
		}
		d, err = s.service.CheckOwnCapability(ctx, id, c, ai.CapabilityJSONSchema, 300)
	case t.Entry == nil && t.Selection != nil && s.current != nil && *t.Selection == s.current.Id:
		d, err = s.service.CheckCapability(ctx, id, ai.CapabilityJSONSchema, 300)
	default:
		return "inconclusive"
	}
	switch {
	case errors.Is(err, ai.ErrOperatorLimit):
		return "budget"
	case errors.Is(err, ai.ErrInvalid):
		return "invalidAddress"
	case errors.Is(err, ai.ErrTruncated):
		return "truncated"
	case d.Status == ai.Supported:
		return "success"
	case d.Reason == ai.ReasonKeyRefused:
		return "refused"
	case d.Reason == ai.ReasonModelUnknown:
		return "unknown"
	case d.Reason == ai.ReasonUnreachable:
		return "unreachable"
	case d.Reason == ai.ReasonProviderLimit:
		return "limited"
	case d.Reason == ai.ReasonFeatureUnsupported:
		return "schema"
	}
	return "inconclusive"
}
