// SPDX-License-Identifier: Elastic-2.0

// Package auth connects accounts-go to Inbox Agent: who may sign in, how the OpenID provider proves
// it, and what a session and an API key may do. No error and no log line of this package holds an
// address, a client secret, a code or a token.
package auth

import (
	"context"
	"crypto/hkdf"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ostendorf-cloud/accounts-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/secret"
)

const (
	// httpTimeout bounds every call to the provider.
	httpTimeout = 10 * time.Second
	// Mount is where the API of accounts-go is served.
	Mount = "/auth"
	// ProviderID names the one OpenID provider.
	ProviderID = "openid"
	// CallbackPath is the path of the redirect address at the provider.
	CallbackPath = Mount + providerCallback
	// KeyPrefix starts every API key.
	KeyPrefix = "ia_"

	maxKeys = 20
	product = "Inbox Agent"
	channel = "api"
)

// Scope says what an API key may do.
type Scope string

// The scopes of an API key. Write includes read.
const (
	Read  Scope = "read"
	Write Scope = "write"
)

var (
	// ErrUnauthenticated says that there is no valid session or key.
	ErrUnauthenticated = errors.New("not signed in")
	// ErrScope says that the key is valid and may not do this.
	ErrScope = errors.New("the key may not do this")
	// ErrCSRF says that a writing request does not prove that the app sent it.
	ErrCSRF = errors.New("the CSRF token is missing or wrong")
)

// Options are the inputs of a Service.
type Options struct {
	Mail         *accounts.MailConfig
	Pool         *pgxpool.Pool
	Logger       *slog.Logger
	Issuer       string
	ClientID     string
	ClientSecret secret.String
	// ProviderName is on the button of the sign-in page. Empty shows a general text.
	ProviderName string
	ProviderKind string
	// AllowedEmails are the verified addresses that may use the service.
	AllowedEmails []string
	// AppURL is the origin of the app, which also serves /v1 and /auth. Plain HTTP is for a loopback
	// address only and has no passkeys.
	AppURL string
	// EncryptionKey is the key of the installation. The key of the second factors derives from it.
	EncryptionKey []byte
	SessionTTL    time.Duration
	Now           func() time.Time
	Client        *http.Client
	// Limit counts an attempt of the client whose key is in the context.
	Limit func(client string) bool
}

type clock func() time.Time

func (c clock) Now() time.Time { return c() }

// storage is what accounts-go offers on PostgreSQL and this app uses.
type storage interface {
	accounts.TOTPStore
	accounts.APIKeyStore
	accounts.OIDCReturnStore
	accounts.DeletionStore
	accounts.MailStore
	accounts.PasskeyStore
	accounts.ProfileStore
	accounts.ProfileIdentityStore
}

// store knows the provider, which accounts-go does not see: the last passkey may go when the
// person can still sign in there.
type store struct {
	queries *sqlcgen.Queries
	storage
	factors accounts.FirstFactors
}

func (s store) RemovePasskey(ctx context.Context, c accounts.Credential, h [32]byte, clock accounts.Clock, id []byte, _ accounts.FirstFactors, a accounts.Authorization) error {
	return s.storage.RemovePasskey(ctx, c, h, clock, id, s.factors, a)
}

// RedeemMail discards earlier provider and passkey proofs before the address
// becomes eligible for deletion. The library has already checked the token.
func (s store) RedeemMail(ctx context.Context, c accounts.Credential, h [32]byte, purpose accounts.MailPurpose, hash string, clock accounts.Clock) error {
	if purpose == accounts.Confirmation {
		if err := s.queries.ForgetDeletionProofs(ctx, c.ID); err != nil {
			return err
		}
	}
	return s.storage.RedeemMail(ctx, c, h, purpose, hash, clock)
}

// ConfirmDeletion stops jobs only when spending the link. A pending request stays usable.
func (s store) ConfirmDeletion(ctx context.Context, c accounts.Credential, h [32]byte, clock accounts.Clock, check accounts.DeletionCheck) error {
	return s.storage.ConfirmDeletion(ctx, c, h, clock, func(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
		if err := check(ctx, tx, id); err != nil {
			return err
		}
		return db.StopJobs(ctx, tx, id)
	})
}

// Service holds the accounts, their sessions and their keys.
type Service struct {
	o       Options
	allowed []string
	secure  bool
	clock   clock
	store   store
	config  accounts.Config
	totp    accounts.TOTPConfig
	svc     *accounts.Service
	handler http.Handler
	// wake starts the cleanup of a deleted account at once.
	wake chan struct{}
}

type clientKey struct{}

// New builds a Service. It does not call the provider: the first sign-in does.
func New(o Options) (*Service, error) {
	if o.Now == nil {
		o.Now = time.Now
	}
	if o.Logger == nil {
		o.Logger = slog.Default()
	}
	if o.Limit == nil {
		o.Limit = func(string) bool { return true }
	}
	if o.Client == nil {
		o.Client = &http.Client{
			Timeout: httpTimeout,
			// A redirect of the token endpoint would carry the client secret to another host.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		}
	}
	app, err := url.Parse(o.AppURL)
	if err != nil {
		return nil, errors.New("the address of the app is not valid")
	}
	s := &Service{o: o, secure: app.Scheme == "https", clock: clock(o.Now), wake: make(chan struct{}, 1)}
	for _, e := range o.AllowedEmails {
		s.allowed = append(s.allowed, db.AddressKey(e))
	}
	raw, err := db.AccountStorage.NewPostgres(o.Pool)
	if err != nil {
		return nil, fmt.Errorf("open the account storage: %w", err)
	}
	full, ok := raw.(storage)
	if !ok {
		return nil, errors.New("the account storage misses an operation")
	}
	s.store = store{sqlcgen.New(o.Pool), full, accounts.FirstFactors{
		Password: true, Passkey: s.secure, Issuers: func(time.Time) []string { return []string{o.Issuer} },
	}}
	s.config = accounts.Config{
		Store: s.store, Clock: s.clock, Lifetime: o.SessionTTL,
		Admit: s.admit,
		Allow: s.allow,
	}
	if s.totp, err = totpConfig(o.EncryptionKey); err != nil {
		return nil, err
	}
	if s.svc, err = s.build(app.Hostname()); err != nil {
		return nil, fmt.Errorf("configure the accounts: %w", err)
	}
	next, err := s.svc.Handler(o.AppURL, s.SessionCookieName(), s.CSRFCookieName())
	if err != nil {
		return nil, fmt.Errorf("build the account routes: %w", err)
	}
	s.handler = newProvider(s, next)
	return s, nil
}

// totpConfig derives a key of its own, so that no key encrypts for two purposes. The version names
// the key, so a factor of another key is refused and not misread.
func totpConfig(master []byte) (accounts.TOTPConfig, error) {
	key, err := hkdf.Key(sha256.New, master, nil, "inbox-agent second factor", 32)
	if err != nil {
		return accounts.TOTPConfig{}, fmt.Errorf("derive the key of the second factors: %w", err)
	}
	sum := sha256.Sum256(key)
	current := hex.EncodeToString(sum[:4])
	return accounts.TOTPConfig{Issuer: product, CurrentVersion: current, Key: func(version string) []byte {
		if version != current {
			return nil
		}
		return key
	}}, nil
}

func (s *Service) build(host string) (*accounts.Service, error) {
	svc, err := accounts.NewWithTOTP(s.config, s.totp)
	if err != nil {
		return nil, err
	}
	// Only the provider admits a new person: a password proves no address.
	if svc, err = svc.WithSignInPolicy(accounts.SignInPolicy{DisableSignup: true}); err != nil {
		return nil, err
	}
	// The host of the app only, with HTTPS: a browser offers no passkey elsewhere.
	if s.secure {
		if svc, err = svc.WithPasskeys(accounts.PasskeyConfig{
			RPID: host, DisplayName: product, CookieName: s.cookieName("passkey"), Origins: []string{s.o.AppURL},
		}); err != nil {
			return nil, err
		}
	}
	if svc, err = svc.WithAPIKeys(accounts.APIKeyConfig{
		Prefix: KeyPrefix, Limit: maxKeys,
		Create: func(_ context.Context, _ accounts.Account, scope string, _ *time.Time) bool {
			return scope == string(Read) || scope == string(Write)
		},
		// What the key may do is decided by Key, so that a wrong scope is not a missing sign-in.
		Use: func(_ context.Context, _ accounts.Account, _ accounts.APIKey, via, _ string) bool {
			return via == channel
		},
	}); err != nil {
		return nil, err
	}
	if svc, err = svc.WithProfiles(func(_ context.Context, viewer accounts.Account, target uuid.UUID) bool {
		return viewer.ID == target
	}); err != nil {
		return nil, err
	}
	deletion := accounts.DeletionConfig{Cleanup: s.cleanup, Check: db.StopJobs}
	if s.o.Mail != nil {
		if svc, err = svc.WithMail(*s.o.Mail); err != nil {
			return nil, err
		}
		deletion.Check = func(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
			verified, err := sqlcgen.New(tx).VerifiedForDeletion(ctx, id)
			if err != nil {
				return err
			}
			if !verified {
				return accounts.DeletionRefusal("email_verification_required")
			}
			return nil
		}
	}
	return svc.WithDeletion(deletion)
}

// MailEnabled reports whether deletion requires a link.
func (s *Service) MailEnabled() bool { return s.o.Mail != nil }

// Allowed reports whether an address is on the list.
func (s *Service) Allowed(email string) bool {
	return email != "" && slices.Contains(s.allowed, db.AddressKey(email))
}

// The library accepts only a boolean. Keep the error for the caller of
// VerifyAPIKey so it can distinguish a failed check from an invalid key.
type admissionKey struct{}

func (s *Service) admit(ctx context.Context, a accounts.Account) bool {
	ok, err := s.Admitted(ctx, a.ID, a.Email)
	if err != nil {
		if failure, found := ctx.Value(admissionKey{}).(*error); found {
			*failure = err
		} else {
			s.o.Logger.ErrorContext(ctx, "checking account access failed", "cause", cause(err))
		}
		return false
	}
	return ok
}

// admissionError keeps database details out of request and worker logs.
type admissionError struct{ err error }

func (e admissionError) Error() string { return "check the account address: " + cause(e.err) }
func (e admissionError) Unwrap() error { return e.err }

// Admitted checks both the list and the last verified primary address.
func (s *Service) Admitted(ctx context.Context, id uuid.UUID, email string) (bool, error) {
	if !s.Allowed(email) {
		return false, nil
	}
	current, err := sqlcgen.New(s.o.Pool).CurrentAddress(ctx, sqlcgen.CurrentAddressParams{ID: id, Email: email})
	if err != nil {
		return false, admissionError{err}
	}
	return current, nil
}

func (s *Service) allow(ctx context.Context, _ string) bool {
	client, ok := ctx.Value(clientKey{}).(string)
	return ok && s.o.Limit(client)
}

func (s *Service) cookieName(kind string) string {
	if s.secure {
		return "__Host-inbox_agent_" + kind
	}
	return "inbox_agent_" + kind
}

// SessionCookieName is the name of the session cookie.
func (s *Service) SessionCookieName() string { return s.cookieName("session") }

// CSRFCookieName is the name of the cookie that the app repeats in a header.
func (s *Service) CSRFCookieName() string { return s.cookieName("csrf") }

// ServeHTTP answers the routes below Mount for one client.
func (s *Service) ServeHTTP(w http.ResponseWriter, r *http.Request, client string) {
	http.StripPrefix(Mount, s.handler).ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), clientKey{}, client)))
	if r.Method == http.MethodPost && (r.URL.Path == Mount+"/v1/accounts/current/deletion" || r.URL.Path == Mount+"/v1/account-deletions/confirm") {
		select {
		case s.wake <- struct{}{}:
		default:
		}
	}
}

// Person is who a request acts for.
type Person struct {
	ID uuid.UUID
	// token is the session of a browser, empty for an API key.
	token string
}

func (s *Service) active(r *http.Request) (accounts.Credential, [32]byte, string, error) {
	cookies := r.CookiesNamed(s.SessionCookieName())
	if len(cookies) != 1 || len(cookies[0].Value) != 43 {
		return accounts.Credential{}, [32]byte{}, "", ErrUnauthenticated
	}
	value := cookies[0].Value
	c, csrf, err := s.store.Active(r.Context(), sha256.Sum256([]byte(value)), s.o.Now())
	if errors.Is(err, accounts.ErrUnauthorized) {
		return accounts.Credential{}, [32]byte{}, "", ErrUnauthenticated
	}
	if err != nil {
		return accounts.Credential{}, [32]byte{}, "", fmt.Errorf("find the session: %w", err)
	}
	ok, err := s.Admitted(r.Context(), c.ID, c.Email)
	if err != nil {
		return accounts.Credential{}, [32]byte{}, "", err
	}
	if !ok {
		return accounts.Credential{}, [32]byte{}, "", ErrUnauthenticated
	}
	return c, csrf, value, nil
}

// Session finds the person of the session cookie. The list of allowed addresses is checked every
// time, so a person taken off it is out at once. A writing request also needs the CSRF token.
func (s *Service) Session(r *http.Request, writing bool) (Person, error) {
	c, csrf, value, err := s.active(r)
	if err != nil {
		return Person{}, err
	}
	if writing {
		sent := r.Header.Values("X-CSRF-Token")
		if len(sent) != 1 {
			return Person{}, ErrCSRF
		}
		got := sha256.Sum256([]byte(sent[0]))
		if subtle.ConstantTimeCompare(got[:], csrf[:]) != 1 {
			return Person{}, ErrCSRF
		}
	}
	return Person{ID: c.ID, token: value}, nil
}

// Key finds the person of an API key.
func (s *Service) Key(ctx context.Context, bearer string, need Scope) (Person, error) {
	var failure error
	ctx = context.WithValue(ctx, admissionKey{}, &failure)
	p, err := s.svc.VerifyAPIKey(ctx, bearer, channel, string(need))
	if failure != nil {
		return Person{}, failure
	}
	if errors.Is(err, accounts.ErrUnauthorized) || errors.Is(err, accounts.ErrForbidden) {
		return Person{}, ErrUnauthenticated
	}
	if err != nil {
		return Person{}, fmt.Errorf("check the API key: %w", err)
	}
	if p.Scope != string(Write) && p.Scope != string(need) {
		return Person{}, ErrScope
	}
	return Person{ID: p.Account.ID}, nil
}

// cleanup deletes everything of the app that belongs to a deleted account. The rows go with the
// person. Nothing is done at a mail server.
func (s *Service) cleanup(ctx context.Context, id uuid.UUID, _ time.Time) (bool, error) {
	err := db.InUserTx(ctx, s.o.Pool, id, func(q *sqlcgen.Queries) error { return q.DeleteUser(ctx, id) })
	return err == nil, err
}

// Run deletes what is left of deleted accounts and expired sessions: at the start, after a deletion
// and every interval, until ctx ends.
func (s *Service) Run(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for ctx.Err() == nil {
		if err := s.Clean(ctx); err != nil && ctx.Err() == nil {
			s.o.Logger.ErrorContext(ctx, "cleaning up the accounts failed", "cause", cause(err))
		}
		select {
		case <-ctx.Done():
		case <-ticker.C:
		case <-s.wake:
		}
	}
}

// Clean is one pass of Run. An account whose cleanup fails stays for the next one.
func (s *Service) Clean(ctx context.Context) error {
	now := s.o.Now()
	pruned := db.InTx(ctx, s.o.Pool, func(q *sqlcgen.Queries) error {
		for _, step := range []func(context.Context, time.Time) error{
			q.PruneSessionAuthorizations, q.PruneSessionThrottles, q.PruneSessionChallenges, q.PruneSessionEnrollments, q.PruneSessions,
		} {
			if err := step(ctx, now); err != nil {
				return fmt.Errorf("remove expired sessions: %w", err)
			}
		}
		return nil
	})
	return errors.Join(s.svc.RunPendingDeletions(ctx), pruned)
}

// Export is what the account itself holds.
type Export struct {
	accounts.ProfileExport
	Email      string
	Methods    accounts.MethodSnapshot
	Identities []accounts.IdentityLink
	Passkeys   []accounts.Passkey
	Keys       []accounts.APIKey
}

// Export collects the account of a session, without a credential.
func (s *Service) Export(ctx context.Context, p Person) (Export, error) {
	const page = 64
	if p.token == "" {
		return Export{}, ErrUnauthenticated
	}
	account, err := s.svc.Current(ctx, p.token)
	if err != nil {
		return Export{}, fmt.Errorf("read the account: %w", err)
	}
	out := Export{Email: account.Email}
	if out.ProfileExport, err = s.svc.ExportProfile(ctx, p.ID); err != nil {
		return Export{}, fmt.Errorf("read the profile: %w", err)
	}
	for after := []byte(nil); ; after = out.Methods.Next {
		out.Methods, err = s.store.SignInSnapshot(ctx, p.ID, sha256.Sum256([]byte(p.token)), s.clock, s.store.factors, page, after)
		if err != nil {
			return Export{}, fmt.Errorf("read the sign-in methods: %w", err)
		}
		out.Identities = append(out.Identities, out.Methods.Links...)
		if len(out.Methods.Next) == 0 {
			break
		}
	}
	for cursor, first := "", true; s.secure && (first || cursor != ""); first = false {
		var items []accounts.Passkey
		if items, cursor, err = s.svc.ListPasskeys(ctx, p.token, page, cursor); err != nil {
			return Export{}, fmt.Errorf("read the passkeys: %w", err)
		}
		out.Passkeys = append(out.Passkeys, items...)
	}
	for cursor, first := "", true; first || cursor != ""; first = false {
		var items []accounts.APIKey
		if items, cursor, err = s.svc.ListAPIKeys(ctx, p.token, page, cursor); err != nil {
			return Export{}, fmt.Errorf("read the API keys: %w", err)
		}
		out.Keys = append(out.Keys, items...)
	}
	return out, nil
}

// cookie sets a cookie for a duration, or removes it when that is zero.
func (s *Service) cookie(name, value string, httpOnly bool, lifetime time.Duration) *http.Cookie {
	c := &http.Cookie{ //nolint:gosec // Secure is off only for plain HTTP on a loopback address, which accounts-go checks.
		Name: name, Value: value, Path: "/", HttpOnly: httpOnly, Secure: s.secure, SameSite: http.SameSiteLaxMode, MaxAge: -1,
	}
	if lifetime > 0 {
		c.MaxAge = int(lifetime / time.Second)
		c.Expires = s.o.Now().Add(lifetime).UTC()
	}
	return c
}

func language(r *http.Request) string {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Accept-Language"))), "de") {
		return "de-DE"
	}
	return "en-US"
}
