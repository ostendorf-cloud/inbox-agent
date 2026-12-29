// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
)

const loginPath = "/sessions/oidc/start"

// code reads the stable name of an error.
func code(w *httptest.ResponseRecorder) string {
	var out struct{ Code string }
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	return out.Code
}

func TestSignInRefusals(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	for _, tc := range []struct {
		name   string
		change map[string]any
		tamper func(*browser, string) string
		status int
		want   string
	}{
		{"an address off the list", map[string]any{"email": "mallory@example.com"}, nil, 403, "oidc_refused"},
		{"an unverified address", map[string]any{"email_verified": false}, nil, 403, "oidc_refused"},
		{"no word about the address", map[string]any{"email_verified": nil}, nil, 403, "oidc_refused"},
		{"a wrong nonce", map[string]any{"nonce": "another"}, nil, 502, "oidc_failed"},
		{"another audience", map[string]any{"aud": "another"}, nil, 502, "oidc_failed"},
		{"another issuer", map[string]any{"iss": "https://evil.example.net"}, nil, 502, "oidc_failed"},
		{"another authorized party", map[string]any{"azp": "another"}, nil, 502, "oidc_failed"},
		{"an old token", map[string]any{"exp": 1}, nil, 502, "oidc_failed"},
		{"a blank subject", map[string]any{"sub": " \t"}, nil, 502, "oidc_failed"},
		{"a refusal at the provider", nil, func(_ *browser, address string) string {
			u, _ := url.Parse(address)
			return appURL + u.Path + "?" + url.Values{"state": {u.Query().Get("state")}, "error": {"access_denied"}}.Encode()
		}, 403, "oidc_refused"},
		{"a wrong state", nil, func(_ *browser, address string) string {
			return strings.Replace(address, "state=", "state=x", 1)
		}, 410, "oidc_stale"},
		{"another browser", nil, func(c *browser, address string) string { c.cookies = nil; return address }, 410, "oidc_stale"},
	} {
		claims := e.claims(ada)
		for k, v := range tc.change {
			claims[k] = v
		}
		e.oidc.SetClaims(claims)
		c := e.newBrowser()
		attempt, address := c.begin(loginPath, nil)
		if tc.tamper != nil {
			address = tc.tamper(c, address)
		}
		c.callback(address)
		w := c.redeem(attempt)
		if w.Code != tc.status || code(w) != tc.want {
			t.Errorf("%s: %d %s", tc.name, w.Code, w.Body)
		}
		if c.cookie("_session") != "" {
			t.Errorf("%s: a session is set", tc.name)
		}
	}
	if n := e.count("SELECT (SELECT count(*) FROM accounts_go.sessions) + (SELECT count(*) FROM accounts_go.accounts) + (SELECT count(*) FROM users)"); n != 0 {
		t.Errorf("%d rows after refused sign-ins", n)
	}
	// A result works once.
	e.oidc.SetClaims(e.claims(ada))
	c := e.newBrowser()
	attempt, address := c.begin(loginPath, nil)
	c.callback(address)
	if w := c.redeem(attempt); w.Code != http.StatusOK {
		t.Fatalf("sign-in: %d %s", w.Code, w.Body)
	}
	c.callback(address)
	if w := c.redeem(attempt); w.Code != http.StatusGone {
		t.Errorf("a second result: %d", w.Code)
	}
	for _, private := range []string{ada, "mallory@example.com", "sub-", attempt, c.cookie("_session")} {
		if strings.Contains(e.logs.String(), private) {
			t.Errorf("the log holds %q", private)
		}
	}
}

func TestSessionCookieAndSignOut(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	c := e.signIn(ada)
	if len(c.cookies) != 2 {
		t.Fatalf("cookies: %v", c.cookies)
	}
	for _, cookie := range c.cookies {
		if cookie.HttpOnly != strings.HasSuffix(cookie.Name, "_session") || !cookie.Secure || cookie.SameSite != http.SameSiteLaxMode || !strings.HasPrefix(cookie.Name, "__Host-") {
			t.Errorf("cookie = %+v", cookie)
		}
	}
	if n := e.count("SELECT count(*) FROM accounts_go.sessions s WHERE s::text LIKE '%' || $1 || '%'", c.cookie("_session")); n != 0 {
		t.Error("the database holds the token of the session")
	}
	stolen := *c
	c.call(http.MethodDelete, "/auth/v1/sessions/current", nil, http.StatusNoContent, nil)
	stolen.call(http.MethodGet, "/v1/me", nil, http.StatusUnauthorized, nil)
	stolen.call(http.MethodGet, "/auth/v1/accounts/current/profile", nil, http.StatusUnauthorized, nil)
}

func TestWritesNeedTheCSRFToken(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	c, other := e.signIn(ada), e.signIn(grace)
	c.noCSRF = true
	for method, path := range map[string]string{
		http.MethodPatch: "/v1/me", http.MethodPost: "/v1/mailboxes", http.MethodDelete: "/auth/v1/sessions/current",
	} {
		if w := c.request(method, path, map[string]any{}); w.Code != http.StatusForbidden {
			t.Errorf("%s %s: %d", method, path, w.Code)
		}
	}
	c.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
	// The token belongs to one session.
	c.noCSRF = false
	for _, cookie := range c.cookies {
		if strings.HasSuffix(cookie.Name, "_csrf") {
			cookie.Value = other.cookie("_csrf") //nolint:gosec // The cookie of the server, with another value.
		}
	}
	c.call(http.MethodPatch, "/v1/me", map[string]any{"locale": "en-US"}, http.StatusForbidden, nil)
}

func TestHostHeadersAndLimits(t *testing.T) {
	t.Parallel()
	left := 3
	e := newEnv(t, options{limitAccounts: func(string) bool { left--; return left >= 0 }})
	get := func(address string, header ...string) *httptest.ResponseRecorder {
		r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, address, nil)
		for i := 0; i+1 < len(header); i += 2 {
			r.Header.Set(header[i], header[i+1])
		}
		return e.do(r)
	}
	// The probes are called by address, so the Host header is not checked there.
	for _, path := range []string{"/healthz", "/readyz"} {
		if w := get("http://10.0.0.1:8080" + path); w.Code != http.StatusOK {
			t.Errorf("%s: %d", path, w.Code)
		}
	}
	for _, path := range []string{"/v1/me", "/auth/v1/sign-in-methods"} {
		if w := get("https://evil.example.net" + path); w.Code != http.StatusMisdirectedRequest {
			t.Errorf("another host: %d", w.Code)
		}
		w := get(appURL + path + "?secret=Zebrafant")
		for name, value := range map[string]string{"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"} {
			if got := w.Header().Get(name); got != value {
				t.Errorf("%s: %s = %q, want %q", path, name, got, value)
			}
		}
		if w.Header().Get("Content-Security-Policy") == "" || w.Header().Get("X-Request-ID") == "" {
			t.Errorf("headers: %v", w.Header())
		}
		if got := get(appURL+path, "Origin", appURL).Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("CORS on one origin: %q", got)
		}
	}
	if strings.Contains(e.logs.String(), "Zebrafant") {
		t.Error("the log holds the query")
	}
	if e.signIn(ada) == nil {
		t.Fatal("a sign-in takes more than three attempts")
	}
	c := e.newBrowser()
	for path, body := range map[string]map[string]any{
		"/sessions/oidc/start": {"provider": "openid", "redirect": true},
		"/sessions":            {"email": ada, "password": "a long enough passphrase"},
	} {
		if w := c.request(http.MethodPost, "/auth/v1"+path, body); w.Code != http.StatusTooManyRequests {
			t.Errorf("%s without end: %d %s", path, w.Code, w.Body)
		}
	}
}

// The address of a person changes at the provider. The identity finds the account, never the address.
func TestAddressChangesAtTheProvider(t *testing.T) {
	t.Parallel()
	t.Run("the primary address leaves the list", func(t *testing.T) { addressLeavesList(t, false) })
	t.Run("another account holds the unlisted address", func(t *testing.T) { addressLeavesList(t, true) })

	const renamed = "ada.new@example.com"
	e := newEnv(t, options{allowed: []string{ada, grace, renamed}})
	c := e.signIn(ada)
	var first, me gen.Me
	c.call(http.MethodGet, "/v1/me", nil, http.StatusOK, &first)

	if _, err := e.admin.Exec(t.Context(), "UPDATE accounts_go.accounts SET email_verified_at=now() WHERE id=$1", first.Id); err != nil {
		t.Fatal(err)
	}
	// An attempt that verified the old address and ends after the change.
	late := e.newBrowser()
	lateAttempt, address := late.begin(loginPath, nil)
	late.callback(address)
	e.clock.Advance(1e9)

	claims := e.claims(ada)
	claims["email"] = renamed
	e.oidc.SetClaims(claims)
	again := e.newBrowser()
	if w := again.atProvider(loginPath, nil); w.Code != http.StatusOK {
		t.Fatalf("after the change: %d %s", w.Code, w.Body)
	}
	again.call(http.MethodGet, "/v1/me", nil, http.StatusOK, &me)
	if e.count("SELECT count(*) FROM accounts_go.accounts WHERE id=$1 AND email_verified_at IS NOT NULL", first.Id) != 0 {
		t.Fatal("new address inherited verification")
	}
	if me.Id != first.Id || me.Email != renamed {
		t.Errorf("%+v", me)
	}
	if w := late.redeem(lateAttempt); w.Code != http.StatusForbidden {
		t.Errorf("an old address came back: %d", w.Code)
	}

	// The address of another account is refused, and so is one that is not on the list any more.
	if e.signIn(grace) == nil {
		t.Fatal("no second person")
	}
	for _, email := range []string{grace, "gone@example.com"} {
		claims["email"] = email
		e.oidc.SetClaims(claims)
		if w := e.newBrowser().atProvider(loginPath, nil); w.Code != http.StatusForbidden {
			t.Errorf("%s: %d", email, w.Code)
		}
	}
	// A new identity with the address of an account does not get that account.
	claims = e.claims(grace)
	claims["sub"] = "a stranger"
	e.oidc.SetClaims(claims)
	if w := e.newBrowser().atProvider(loginPath, nil); w.Code != http.StatusForbidden || code(w) != "oidc_refused" {
		t.Errorf("a new identity with a known address: %d %s", w.Code, w.Body)
	}
	if n := e.count("SELECT count(*) FROM users"); n != 2 {
		t.Errorf("%d people", n)
	}
}

func addressLeavesList(t *testing.T, collision bool) {
	const other = "other@example.com"
	e, c := notifyingWith(t, options{allowed: []string{ada, grace, other}})
	c.call(http.MethodPost, "/auth/v1/accounts/current/password", map[string]any{
		"new_password": passphrase, "challenge": c.prove(ada, "change_password"),
	}, http.StatusNoContent, nil)
	c = e.newBrowser()
	w := c.request(http.MethodPost, "/auth/v1/sessions", map[string]any{"email": ada, "password": passphrase})
	c.keep(w)
	if w.Code >= 300 || c.cookie("_session") == "" {
		t.Fatalf("sign-in with the password: %d", w.Code)
	}
	_, key := c.key("read")
	reader := &browser{e: e, bearer: key}
	proof := c.prove(ada, "link_oidc")
	e.oidc.SetClaims(e.claims(grace))
	if w := c.atProvider("/accounts/current/oidc/start", map[string]any{"challenge": proof}); w.Code != http.StatusNoContent {
		t.Fatalf("link: %d", w.Code)
	}
	e.deliver("1", "Release v2", "x")
	e.sync()
	e.expect("Sender Person / Release v2")

	const gone = "gone@example.com"
	change := func(identity string, verified bool) {
		t.Helper()
		claims := e.claims(identity)
		claims["email"], claims["email_verified"] = gone, verified
		e.oidc.SetClaims(claims)
		if w := e.newBrowser().atProvider(loginPath, nil); w.Code != http.StatusForbidden || code(w) != "oidc_refused" {
			t.Fatalf("address outside the list: %d", w.Code)
		}
	}
	var holder gen.Me
	if collision {
		b := e.signIn(other)
		if b == nil {
			t.Fatal("no other account")
		}
		b.call(http.MethodGet, "/v1/me", nil, http.StatusOK, &holder)
		change(other, true)
		b.call(http.MethodGet, "/v1/me", nil, http.StatusUnauthorized, nil)
	}
	change(ada, false)
	// Two subjects can report the same address. Only the original one owns it.
	linked := e.claims(grace)
	linked["email"] = ada
	e.oidc.SetClaims(linked)
	if w := e.newBrowser().atProvider(loginPath, nil); w.Code != http.StatusOK {
		t.Fatalf("shared address: %d", w.Code)
	}
	change(grace, true)
	c.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
	reader.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)

	late := e.newBrowser()
	e.oidc.SetClaims(e.claims(ada))
	attempt, address := late.begin(loginPath, nil)
	late.callback(address)
	e.clock.Advance(1e9)
	change(ada, true)
	if w := late.redeem(attempt); w.Code != http.StatusForbidden {
		t.Errorf("stale login: %d", w.Code)
	}
	c.call(http.MethodGet, "/v1/me", nil, http.StatusUnauthorized, nil)
	reader.call(http.MethodGet, "/v1/me", nil, http.StatusUnauthorized, nil)
	oldStatus, newStatus := http.StatusUnauthorized, http.StatusForbidden
	if collision {
		oldStatus, newStatus = http.StatusForbidden, http.StatusUnauthorized
	}
	for email, status := range map[string]int{ada: oldStatus, gone: newStatus} {
		e.newBrowser().call(http.MethodPost, "/auth/v1/sessions", map[string]any{
			"email": email, "password": passphrase,
		}, status, nil)
	}
	e.oidc.SetClaims(e.claims(grace))
	if w := e.newBrowser().atProvider(loginPath, nil); w.Code != http.StatusForbidden || code(w) != "oidc_refused" {
		t.Errorf("linked identity: %d", w.Code)
	}
	e.deliver("2", "Release v3", "x")
	e.sync()
	e.expect()
	if collision {
		b := e.signIn(other)
		if b == nil {
			t.Fatal("the other person cannot return")
		}
		var me gen.Me
		b.call(http.MethodGet, "/v1/me", nil, http.StatusOK, &me)
		if me.Id != holder.Id || me.Email != other {
			t.Error("the other account changed")
		}
		reader.call(http.MethodGet, "/v1/me", nil, http.StatusUnauthorized, nil)
		if e.signIn(ada) == nil {
			t.Error("a fresh verified address did not restore access")
		}
	}
}

func TestFirstSignInsAtOnce(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	e.oidc.SetClaims(e.claims(ada))
	const n = 6
	browsers, attempts := make([]*browser, n), make([]string, n)
	for i := range n {
		browsers[i] = e.newBrowser()
		var address string
		attempts[i], address = browsers[i].begin(loginPath, nil)
		browsers[i].callback(address)
	}
	results := make(chan int, n)
	for i := range n {
		go func() { results <- browsers[i].redeem(attempts[i]).Code }()
	}
	for range n {
		if got := <-results; got != http.StatusOK {
			t.Errorf("status %d", got)
		}
	}
	if got := e.count("SELECT count(*) * 10 + (SELECT count(*) FROM accounts_go.accounts a JOIN users u ON u.id = a.id AND u.email = a.email) FROM users"); got != 11 {
		t.Errorf("people and accounts: %d", got)
	}
	for _, c := range browsers {
		c.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
	}
}

func TestAdmissionQueryFailure(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	c := e.signIn(ada)
	_, key := c.key("read")
	reader := &browser{e: e, bearer: key}
	// The session and key lookups still work. Only the admission check
	// needs the verified addresses of the identities.
	if _, err := e.admin.Exec(t.Context(), "REVOKE SELECT ON accounts_go.oidc_identity_emails FROM inbox_agent_app"); err != nil {
		t.Fatal(err)
	}
	for name, client := range map[string]*browser{"session": c, "key": reader} {
		w := client.request(http.MethodGet, "/v1/me", nil)
		if w.Code != http.StatusInternalServerError || code(w) != "internal" {
			t.Errorf("%s: %d %s", name, w.Code, code(w))
		}
	}
	if _, err := e.admin.Exec(t.Context(), "GRANT SELECT ON accounts_go.oidc_identity_emails TO inbox_agent_app"); err != nil {
		t.Fatal(err)
	}
	c.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
	reader.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
}
