// SPDX-License-Identifier: Elastic-2.0

package auth

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/ostendorf-cloud/accounts-go"
	"golang.org/x/oauth2"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/token"
)

const (
	// Landing is the page of the app that takes the result of the provider.
	Landing = "/account/return"
	// providerCallback is CallbackPath below Mount.
	providerCallback = "/v1/oidc/" + ProviderID + "/callback"
	// attemptTTL is how long the person may take at the provider.
	attemptTTL = 5 * time.Minute
	maxInput   = 8192
)

// provider answers the routes of accounts-go that concern the OpenID provider. The library would
// accept an address that the provider did not verify, so this app checks the ID token itself and
// leaves the storage of attempts, results, links and challenges to the library.
type provider struct {
	openID
	binding [32]byte
}

func newProvider(s *Service, next http.Handler) http.Handler {
	p := &provider{openID: openID{Service: s}}
	// An attempt that began with other settings is not finished.
	p.binding = sha256.Sum256([]byte(strings.Join([]string{s.o.Issuer, s.o.ClientID, s.o.AppURL + CallbackPath, Landing}, "\x00")))
	mux := http.NewServeMux()
	mux.Handle("/", next)
	mux.HandleFunc("GET /v1/sign-in-methods", p.offered)
	mux.HandleFunc("GET /v1/accounts/current/sign-in-methods", p.methods)
	mux.HandleFunc("GET "+providerCallback, p.callback)
	mux.HandleFunc("POST /v1/oidc/results", p.post(p.redeem))
	mux.HandleFunc("POST /v1/accounts/current/oidc/unlink", p.post(p.unlink))
	for path, kind := range map[string]string{
		"/v1/sessions/oidc/start":                            "login",
		"/v1/accounts/current/oidc/start":                    "link",
		"/v1/accounts/current/deletion/oidc/start":           "deletion",
		"/v1/accounts/current/credential-changes/oidc/start": "credential",
	} {
		mux.HandleFunc("POST "+path, p.post(func(w http.ResponseWriter, r *http.Request, in input) { p.start(w, r, kind, in) }))
	}
	return mux
}

func (p *provider) label() map[string]string {
	name := p.o.ProviderName
	if name == "" {
		name = "OpenID Connect"
	}
	kind := p.o.ProviderKind
	if kind == "" {
		kind = "oidc"
	}
	return map[string]string{"id": ProviderID, "display_name": name, "kind": kind}
}

func respond(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Cache-Control", "no-store")
	kind := "application/json"
	if status >= http.StatusBadRequest {
		kind = "application/problem+json"
	}
	w.Header().Set("Content-Type", kind)
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func refuse(w http.ResponseWriter, status int, code string) {
	respond(w, status, map[string]any{"code": code, "status": status, "detail": http.StatusText(status)})
}

// cause describes an error for the log. The text of the provider and of PostgreSQL can hold an
// address, so only the kind of the error is used.
func cause(err error) string {
	var pg *pgconn.PgError
	var exchange *oauth2.RetrieveError
	var network net.Error
	switch {
	case errors.As(err, &pg):
		return "SQLSTATE " + pg.Code
	case errors.As(err, &exchange) && exchange.Response != nil:
		return fmt.Sprintf("HTTP %d", exchange.Response.StatusCode)
	case errors.Is(err, syscall.ECONNREFUSED):
		return "connection refused"
	case errors.As(err, &network) && network.Timeout():
		return "timeout"
	}
	for errors.Unwrap(err) != nil {
		err = errors.Unwrap(err)
	}
	return fmt.Sprintf("%T", err)
}

func (p *provider) warn(w http.ResponseWriter, r *http.Request, reason string, err error) {
	log := p.o.Logger.With("request_id", w.Header().Get("X-Request-ID"), "reason", reason)
	if err != nil {
		log = log.With("cause", cause(err))
	}
	log.WarnContext(r.Context(), "a sign-in step at the provider failed")
}

// fail answers an error of accounts-go the way the library does.
func (p *provider) fail(w http.ResponseWriter, r *http.Request, what string, err error) {
	for _, known := range []struct {
		err    error
		status int
		code   string
	}{
		{ErrUnauthenticated, http.StatusUnauthorized, "unauthorized"},
		{accounts.ErrUnauthorized, http.StatusUnauthorized, "unauthorized"},
		{accounts.ErrFreshAuthenticationRequired, http.StatusForbidden, "fresh_authentication_required"},
		{accounts.ErrConflict, http.StatusConflict, "conflict"},
		{ErrCSRF, http.StatusForbidden, "forbidden"},
		{accounts.ErrForbidden, http.StatusForbidden, "forbidden"},
		{accounts.ErrInvalid, http.StatusBadRequest, "invalid"},
		{accounts.ErrLimited, http.StatusTooManyRequests, "limited"},
	} {
		if errors.Is(err, known.err) {
			refuse(w, known.status, known.code)
			return
		}
	}
	p.warn(w, r, what, err)
	refuse(w, http.StatusInternalServerError, "internal")
}

type input struct {
	Operation accounts.CredentialOperation `json:"operation"`
	Subject   string                       `json:"subject"`
	Password  string                       `json:"current_password"`
	Challenge string                       `json:"challenge"`
	Code      string                       `json:"totp_code"`
	Recovery  string                       `json:"recovery_code"`
	Provider  string                       `json:"provider"`
	Redirect  bool                         `json:"redirect"`
	Attempt   uuid.UUID                    `json:"attempt_id"`
}

func (p *provider) post(next func(http.ResponseWriter, *http.Request, input)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != p.o.AppURL {
			refuse(w, http.StatusForbidden, "forbidden")
			return
		}
		if !p.allow(r.Context(), "oidc") {
			refuse(w, http.StatusTooManyRequests, "limited")
			return
		}
		var in input
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxInput))
		d.DisallowUnknownFields()
		if r.URL.RawQuery != "" || len(r.CookiesNamed(p.SessionCookieName())) > 1 || d.Decode(&in) != nil || !errors.Is(d.Decode(new(any)), io.EOF) {
			refuse(w, http.StatusBadRequest, "invalid")
			return
		}
		next(w, r, in)
	}
}

func digest(value string) [32]byte { return sha256.Sum256([]byte(value)) }

// cookieDigest is the hash of a cookie, or zero without exactly one.
func cookieDigest(r *http.Request, name string) [32]byte {
	c := r.CookiesNamed(name)
	if len(c) != 1 || len(c[0].Value) != 43 {
		return [32]byte{}
	}
	return digest(c[0].Value)
}

func (p *provider) loginCookie() string { return p.cookieName("oidc") }

// current is the account of a writing request.
func (p *provider) current(r *http.Request) (accounts.Credential, error) {
	if _, err := p.Session(r, true); err != nil {
		return accounts.Credential{}, err
	}
	c, _, _, err := p.active(r)
	return c, err
}

// captured takes the authorization that accounts-go builds from a proof, in place of the operation
// that it is built for.
type captured struct {
	store
	proof accounts.Authorization
}

func (c *captured) DisableEnrollment(_ context.Context, _ accounts.Credential, _ [32]byte, _ accounts.Clock, a accounts.Authorization) error {
	c.proof = a
	return nil
}

// authorize lets accounts-go check the password, the challenge and the second factor of a request,
// so that there is one implementation of these checks. The result is spent with the operation.
func (p *provider) authorize(r *http.Request, in input) (accounts.Authorization, error) {
	capture := &captured{store: p.store}
	config := p.config
	config.Store = capture
	svc, err := accounts.NewWithTOTP(config, p.totp)
	if err != nil {
		return accounts.Authorization{}, err
	}
	var session string
	if c := r.CookiesNamed(p.SessionCookieName()); len(c) == 1 {
		session = c[0].Value
	}
	err = svc.DisableTOTP(r.Context(), session, r.Header.Get("X-CSRF-Token"), accounts.CredentialProof{
		Password: in.Password, Challenge: in.Challenge, Factor: accounts.Proof{TOTPCode: in.Code, RecoveryCode: in.Recovery},
	})
	return capture.proof, err
}

func (p *provider) start(w http.ResponseWriter, r *http.Request, kind string, in input) {
	if in.Provider != ProviderID || !in.Redirect || in.Attempt != uuid.Nil {
		refuse(w, http.StatusBadRequest, "invalid")
		return
	}
	ctx := r.Context()
	state, nonce, browser, verifier := token.New(""), token.New(""), token.New(""), oauth2.GenerateVerifier()
	now := p.o.Now().UTC()
	result := accounts.OIDCReturn{
		ID: uuid.Must(uuid.NewV7()), Path: Landing, Phase: "pending", SessionHash: cookieDigest(r, p.SessionCookieName()),
		Attempt: accounts.OIDCAttempt{
			State: digest(state), Nonce: digest(nonce), Browser: digest(browser), Config: p.binding, Kind: kind, Provider: ProviderID,
			Issuer: p.o.Issuer, ClientID: p.o.ClientID, RedirectURI: p.o.AppURL + CallbackPath, Method: "S256", Verifier: &verifier,
			CreatedAt: now, ExpiresAt: now.Add(attemptTTL),
		},
	}
	options := []oauth2.AuthCodeOption{oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier)}
	var c accounts.Credential
	var proof accounts.Authorization
	if kind != "login" {
		var err error
		if c, err = p.current(r); err != nil {
			p.fail(w, r, "read the session", err)
			return
		}
		result.Attempt.AccountID = c.ID
		// The person proves again who they are: a session that is open somewhere is not enough.
		options = append(options, oauth2.SetAuthURLParam("prompt", "login"), oauth2.SetAuthURLParam("max_age", "0"))
	}
	var operation accounts.CredentialOperation
	switch kind {
	case "link":
		operation = accounts.LinkOIDC
		var err error
		if proof, err = p.authorize(r, in); err != nil {
			p.fail(w, r, "authorize a link", err)
			return
		}
	case "credential":
		if !changes(in.Operation) || (!p.secure && (in.Operation == accounts.RegisterPasskey || in.Operation == accounts.RemovePasskey)) {
			refuse(w, http.StatusBadRequest, "invalid")
			return
		}
		operation, result.Operation = in.Operation, in.Operation
	}
	idp, err := p.discover(ctx)
	if err != nil {
		p.warn(w, r, "the provider cannot be reached", err)
		refuse(w, http.StatusBadGateway, "oidc_failed")
		return
	}
	if err := p.store.SaveReturn(ctx, result, c, p.clock, operation, proof); err != nil {
		p.fail(w, r, "store the attempt", err)
		return
	}
	http.SetCookie(w, p.cookie(p.loginCookie(), browser, true, attemptTTL))
	respond(w, http.StatusOK, map[string]any{"authorization_url": p.oauth(idp).AuthCodeURL(state, options...), "attempt_id": result.ID})
}

func changes(op accounts.CredentialOperation) bool {
	switch op {
	case accounts.RegisterPasskey, accounts.RemovePasskey, accounts.LinkOIDC, accounts.UnlinkOIDC, accounts.ChangePassword,
		accounts.SetupTOTP, accounts.DisableTOTP, accounts.RegenerateCodes, accounts.CreateAPIKey:
		return true
	}
	return false
}

// callback takes the browser from the provider and sends it to the app in every case. The app asks
// for the result, so the address of the page holds nothing.
func (p *provider) callback(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	defer http.Redirect(w, r, p.o.AppURL+Landing, http.StatusSeeOther) //nolint:gosec // The configured app and a fixed path.
	ctx := r.Context()
	q := r.URL.Query()
	if len(q["state"]) != 1 {
		p.warn(w, r, "the state is missing", nil)
		return
	}
	if !p.allow(ctx, "oidc") {
		p.warn(w, r, "too many attempts", nil)
		return
	}
	result, err := p.store.ClaimReturn(ctx, ProviderID, digest(q.Get("state")), cookieDigest(r, p.loginCookie()), p.o.Now())
	if err != nil {
		p.warn(w, r, "the attempt is not known in this browser", err)
		return
	}
	p.verify(w, r, &result)
	if err := p.store.FinishReturn(ctx, result, p.o.Now()); err != nil {
		p.warn(w, r, "store the result", err)
	}
}

// verify decides the phase of a result from the answer of the provider.
func (p *provider) verify(w http.ResponseWriter, r *http.Request, result *accounts.OIDCReturn) {
	a, q := result.Attempt, r.URL.Query()
	result.Phase = "refused"
	switch {
	case q.Has("error"):
		p.warn(w, r, "the provider or the person refused", nil)
		return
	case len(q["code"]) != 1 || q.Get("code") == "":
		p.warn(w, r, "the code is missing", nil)
		return
	case a.Config != p.binding || a.Method != "S256" || a.Verifier == nil:
		p.warn(w, r, "the settings changed", nil)
		return
	case q.Has("iss") && (len(q["iss"]) != 1 || q.Get("iss") != p.o.Issuer):
		p.warn(w, r, "the answer comes from another provider", nil)
		return
	}
	var since time.Time
	if a.Kind != "login" {
		since = a.CreatedAt
	}
	got, err := p.exchange(r.Context(), *a.Verifier, a.Nonce, q.Get("code"), since)
	switch {
	case err != nil:
		p.warn(w, r, "the answer of the provider is not valid", err)
		result.Phase = "failed"
	case !got.Verified:
		p.warn(w, r, "the address is not verified", nil)
	case !p.Allowed(got.Email):
		// Record a verified change even if the browser never asks for the refused result.
		identity := accounts.Identity{Issuer: got.Issuer, Subject: got.Subject}
		err := p.reconcile(r.Context(), identity, got.Email, a.CreatedAt)
		p.warn(w, r, "the address is not allowed", err)
	default:
		result.Phase = "ready"
		result.Identity = accounts.Identity{Issuer: got.Issuer, Subject: got.Subject}
		result.Email = got.Email
	}
}

// redeem gives the browser that started an attempt its result, once.
func (p *provider) redeem(w http.ResponseWriter, r *http.Request, in input) {
	ctx := r.Context()
	w.Header().Set("Referrer-Policy", "no-referrer")
	if in.Attempt.Version() != 7 || in.Provider != "" || in.Redirect {
		refuse(w, http.StatusBadRequest, "invalid")
		return
	}
	stale := func(what string, err error) {
		if err == nil || errors.Is(err, accounts.ErrUnauthorized) || errors.Is(err, accounts.ErrForbidden) || errors.Is(err, ErrUnauthenticated) || errors.Is(err, ErrCSRF) {
			refuse(w, http.StatusGone, "oidc_stale")
			return
		}
		p.fail(w, r, what, err)
	}
	result, err := p.store.FindReturn(ctx, in.Attempt, cookieDigest(r, p.loginCookie()), p.o.Now())
	if err != nil || result.Path != Landing || result.Attempt.Config != p.binding || result.SessionHash != cookieDigest(r, p.SessionCookieName()) {
		stale("find the result", err)
		return
	}
	var c accounts.Credential
	if result.Attempt.Kind != "login" {
		if c, err = p.current(r); err != nil || c.ID != result.Attempt.AccountID {
			stale("read the session of the result", err)
			return
		}
	}
	if err := p.store.TakeReturn(ctx, result, p.o.Now()); err != nil {
		stale("take the result", err)
		return
	}
	http.SetCookie(w, p.cookie(p.loginCookie(), "", true, 0))
	switch {
	case result.Phase == "failed":
		refuse(w, http.StatusBadGateway, "oidc_failed")
	// The list can be shorter than when the provider answered.
	case result.Phase != "ready" || result.Identity.Issuer != p.o.Issuer || !p.Allowed(result.Email):
		refuse(w, http.StatusForbidden, "oidc_refused")
	case result.Attempt.Kind != "login":
		p.finish(w, r, result, c)
	default:
		p.signIn(w, r, result)
	}
}

func (p *provider) signIn(w http.ResponseWriter, r *http.Request, result accounts.OIDCReturn) {
	c, session, csrf, challenge, err := p.login(r.Context(), result, language(r))
	switch {
	case errors.Is(err, accounts.ErrUnauthorized), errors.Is(err, accounts.ErrForbidden), errors.Is(err, accounts.ErrConflict):
		p.warn(w, r, "the identity may not sign in to an account", err)
		refuse(w, http.StatusForbidden, "oidc_refused")
	case err != nil:
		p.fail(w, r, "sign in", err)
	case challenge != "":
		respond(w, http.StatusAccepted, map[string]any{"kind": "login", "challenge": challenge, "expires_at": result.Attempt.ExpiresAt})
	default:
		http.SetCookie(w, p.cookie(p.SessionCookieName(), session, true, p.o.SessionTTL))
		http.SetCookie(w, p.cookie(p.CSRFCookieName(), csrf, false, p.o.SessionTTL))
		respond(w, http.StatusOK, map[string]any{"id": c.ID, "email": c.Email})
	}
}

// login makes a session for the account of an identity, or a challenge when it has a second factor.
// The first sign-in of an identity creates the account.
func (p *provider) login(ctx context.Context, result accounts.OIDCReturn, locale string) (c accounts.Credential, session, csrf, challenge string, err error) {
	session, csrf = token.New(""), token.New("")
	now := p.o.Now().UTC()
	grant := accounts.Session{
		ID: uuid.Must(uuid.NewV7()), CreatedAt: now, ExpiresAt: now.Add(p.o.SessionTTL), TokenHash: digest(session), CSRFHash: digest(csrf),
	}
	c, err = p.owner(ctx, result)
	if errors.Is(err, accounts.ErrUnauthorized) {
		c = accounts.Credential{Account: accounts.Account{ID: uuid.Must(uuid.NewV7()), Email: result.Email}, EmailKey: db.AddressKey(result.Email)}
		created := p.store.CreateIdentity(ctx, c, result.Identity, result.Email, grant)
		if created == nil {
			return c, session, csrf, "", p.ensureUser(ctx, c.ID, result.Identity, locale)
		}
		// Two first sign-ins at once: the other one made the account. Without one, the address
		// belongs to somebody else.
		if c, err = p.owner(ctx, result); err != nil {
			return c, "", "", "", errors.Join(created, err)
		}
	}
	if err != nil {
		return c, "", "", "", err
	}
	ok, err := p.Admitted(ctx, c.ID, c.Email)
	if err != nil {
		return c, "", "", "", err
	}
	if !ok {
		return c, "", "", "", accounts.ErrForbidden
	}
	if err = p.ensureUser(ctx, c.ID, result.Identity, locale); err != nil {
		return c, "", "", "", err
	}
	challenge = token.New("")
	h := digest(challenge)
	pending, err := p.store.LoginReturnIdentity(ctx, c, result.Identity, p.clock, &h, grant, result.Attempt.ExpiresAt)
	if err != nil {
		return c, "", "", "", fmt.Errorf("sign in the identity: %w", err)
	}
	if pending {
		return c, "", "", challenge, nil
	}
	return c, session, csrf, "", nil
}

// ensureUser gives an account its row with the settings and the owner of the mail data.
func (p *provider) ensureUser(ctx context.Context, id uuid.UUID, i accounts.Identity, locale string) error {
	err := sqlcgen.New(p.o.Pool).EnsureUser(ctx, sqlcgen.EnsureUserParams{ID: id, Issuer: i.Issuer, Subject: i.Subject, Locale: locale})
	if err != nil {
		return fmt.Errorf("create the settings of an account: %w", err)
	}
	return nil
}

// owner finds the account of an identity and takes over a changed address before sign-in.
func (p *provider) owner(ctx context.Context, result accounts.OIDCReturn) (accounts.Credential, error) {
	if err := p.reconcile(ctx, result.Identity, result.Email, result.Attempt.CreatedAt); err != nil {
		return accounts.Credential{}, fmt.Errorf("find the account of the identity: %w", err)
	}
	return p.store.Owner(ctx, result.Identity)
}

// reconcile updates an existing account by identity, never by address.
func (p *provider) reconcile(ctx context.Context, i accounts.Identity, email string, started time.Time) error {
	err := pgx.BeginFunc(ctx, p.o.Pool, func(tx pgx.Tx) error {
		q := sqlcgen.New(tx)
		id, err := q.LockIdentityAccount(ctx, sqlcgen.LockIdentityAccountParams{Issuer: i.Issuer, Subject: i.Subject})
		if db.IsNoRows(err) {
			return accounts.ErrUnauthorized
		}
		if err != nil {
			return err
		}
		row, err := q.IdentityAddress(ctx, sqlcgen.IdentityAddressParams{Issuer: i.Issuer, Subject: i.Subject, AccountID: id})
		if db.IsNoRows(err) {
			return accounts.ErrForbidden
		}
		if err != nil {
			return err
		}
		if row.IdentityEmail != nil && *row.IdentityEmail == email && (!row.PrimaryIdentity || row.AccountEmail == email) {
			return nil
		}
		// An older attempt that ends late must not bring an old address back.
		if row.IdentityUpdatedAt != nil && started.Before(*row.IdentityUpdatedAt) {
			return accounts.ErrForbidden
		}
		// The address of a second linked identity is not the one of the account.
		if row.PrimaryIdentity {
			// A savepoint lets us keep the verified identity address when the account
			// address is taken. Only a fresh primary sign-in can resolve the mismatch.
			err := pgx.BeginFunc(ctx, tx, func(sub pgx.Tx) error {
				return q.WithTx(sub).UpdateAccountAddress(ctx, sqlcgen.UpdateAccountAddressParams{
					ID: id, Email: email, EmailKey: db.AddressKey(email),
				})
			})
			if db.IsUniqueViolation(err) {
				if p.Allowed(email) {
					return accounts.ErrConflict
				}
			} else if err != nil {
				return err
			}
		} else if !p.Allowed(email) {
			return accounts.ErrForbidden
		}
		return q.SaveIdentityAddress(ctx, sqlcgen.SaveIdentityAddressParams{
			ID: uuid.Must(uuid.NewV7()), Issuer: i.Issuer, Subject: i.Subject, Email: email, At: p.o.Now().UTC(),
		})
	})
	if err != nil {
		return fmt.Errorf("reconcile the identity address: %w", err)
	}
	return nil
}

// finish ends a link, or turns the repeated sign-in into a challenge for one change.
func (p *provider) finish(w http.ResponseWriter, r *http.Request, v accounts.OIDCReturn, c accounts.Credential) {
	ctx, a := r.Context(), v.Attempt
	challenge := token.New("")
	out := map[string]any{"kind": a.Kind, "challenge": challenge, "expires_at": a.ExpiresAt}
	var err error
	switch a.Kind {
	case "credential":
		out["operation"] = v.Operation
		err = p.store.VerifyCredentialIdentity(ctx, c, p.clock, a, v.Identity, digest(challenge))
	case "deletion":
		err = p.store.VerifyDeletionIdentity(ctx, c, p.clock, a, v.Identity, digest(challenge))
	case "link":
		// A link cannot change the account address. Refuse a mismatch before
		// restoring the identity that supplies it.
		if v.Email != c.Email {
			original, lookupErr := sqlcgen.New(p.o.Pool).OriginalIdentity(ctx, sqlcgen.OriginalIdentityParams{
				ID: c.ID, Issuer: v.Identity.Issuer, Subject: v.Identity.Subject,
			})
			if lookupErr != nil {
				err = lookupErr
				break
			}
			if original {
				err = accounts.ErrConflict
				break
			}
		}
		if err = p.store.LinkIdentity(ctx, c, a, v.Identity, v.Email, p.clock); err == nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
	default:
		err = accounts.ErrInvalid
	}
	if err != nil {
		p.fail(w, r, "finish a change", err)
		return
	}
	respond(w, http.StatusAccepted, out)
}

func (p *provider) unlink(w http.ResponseWriter, r *http.Request, in input) {
	if in.Provider != ProviderID || strings.TrimSpace(in.Subject) == "" {
		refuse(w, http.StatusBadRequest, "invalid")
		return
	}
	c, err := p.current(r)
	if err != nil {
		p.fail(w, r, "read the session", err)
		return
	}
	proof, err := p.authorize(r, in)
	if err == nil {
		err = p.store.UnlinkIdentity(r.Context(), c, cookieDigest(r, p.SessionCookieName()), p.clock,
			accounts.Identity{Issuer: p.o.Issuer, Subject: in.Subject}, p.store.factors, proof)
	}
	if err != nil {
		p.fail(w, r, "unlink an identity", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// offered tells the sign-in page what it can show.
func (p *provider) offered(w http.ResponseWriter, _ *http.Request) {
	respond(w, http.StatusOK, map[string]any{
		"password": true, "signup": false, "signup_mode": accounts.SignupClosed, "passkey": p.secure, "password_reset": false,
		"email_sign_in": false, "providers": []any{p.label()},
	})
}

func (p *provider) methods(w http.ResponseWriter, r *http.Request) {
	c, _, _, err := p.active(r)
	if err != nil {
		p.fail(w, r, "read the session", err)
		return
	}
	q := r.URL.Query()
	limit := int64(64)
	if q.Has("limit") {
		limit, err = strconv.ParseInt(q.Get("limit"), 10, 32)
	}
	cursor := q.Get("cursor")
	after, errCursor := hex.DecodeString(cursor)
	if err != nil || limit < 1 || limit > 64 || errCursor != nil || cursor != strings.ToLower(cursor) || (len(after) != 0 && len(after) != 32) {
		refuse(w, http.StatusBadRequest, "invalid")
		return
	}
	m, err := p.store.SignInSnapshot(r.Context(), c.ID, cookieDigest(r, p.SessionCookieName()), p.clock, p.store.factors, int32(limit), after)
	if err != nil {
		p.fail(w, r, "list the sign-in methods", err)
		return
	}
	items := make([]map[string]any, 0, len(m.Links))
	for _, link := range m.Links {
		item := map[string]any{"subject": link.Subject, "linked_at": link.LinkedAt, "removable": false}
		if link.Email != nil {
			item["email"] = *link.Email
		}
		if link.Issuer == p.o.Issuer {
			item["provider"] = p.label()
			item["removable"] = m.Remains(true)
		}
		items = append(items, item)
	}
	respond(w, http.StatusOK, map[string]any{
		"password_set": m.PasswordSet, "totp_enabled": m.TOTPEnabled, "recovery_codes_remaining": m.RecoveryCodesRemaining,
		"identities": map[string]any{"items": items, "next_cursor": hex.EncodeToString(m.Next)},
	})
}
