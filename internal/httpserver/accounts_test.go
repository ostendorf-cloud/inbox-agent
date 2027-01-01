// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha1" //nolint:gosec // RFC 6238 names it for authenticator apps.
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/ostendorf-cloud/accounts-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
)

const passphrase = "a long enough passphrase"

// prove signs in again at the provider for one change.
func (c *browser) prove(email, operation string) string {
	c.e.t.Helper()
	c.e.oidc.SetClaims(c.e.claims(email))
	return challenge(c.e.t, c.atProvider("/accounts/current/credential-changes/oidc/start", map[string]any{"operation": operation}))
}

// key makes an API key for Ada.
func (c *browser) key(scope string) (id, value string) {
	c.e.t.Helper()
	var out struct {
		Key    struct{ ID string }
		Secret string
	}
	c.call(http.MethodPost, "/auth/v1/accounts/current/api-keys",
		map[string]any{"name": "Calendar", "scope": scope, "challenge": c.prove(ada, "create_api_key")}, http.StatusCreated, &out)
	return out.Key.ID, out.Secret
}

// authenticator is the code that an authenticator app shows.
func (e *env) authenticator(uri string) string {
	e.t.Helper()
	u, err := url.Parse(uri)
	if err != nil {
		e.t.Fatal(err)
	}
	key, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(u.Query().Get("secret"))
	if err != nil {
		e.t.Fatal(err)
	}
	mac := hmac.New(sha1.New, key)
	_ = binary.Write(mac, binary.BigEndian, e.clock.Now().Unix()/30)
	sum := mac.Sum(nil)
	return fmt.Sprintf("%06d", binary.BigEndian.Uint32(sum[sum[19]&15:])&0x7fffffff%1_000_000)
}

func TestKeys(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{allowed: []string{ada, grace}})
	c, other := e.signIn(ada), e.signIn(grace)
	c.connectMailbox()
	_, reads := c.key("read")
	id, writes := c.key("write")
	reader, writer := &browser{e: e, bearer: reads}, &browser{e: e, bearer: writes}
	if !strings.HasPrefix(reads, "ia_") {
		t.Error("a key without its prefix")
	}

	var list gen.MailboxList
	reader.call(http.MethodGet, "/v1/mailboxes", nil, http.StatusOK, &list)
	if len(list.Items) != 1 {
		t.Fatalf("mailboxes: %+v", list)
	}
	sync := "/v1/mailboxes/" + list.Items[0].Id.String() + "/sync"
	reader.call(http.MethodPost, sync, nil, http.StatusForbidden, nil)
	if w := writer.request(http.MethodPost, sync, nil); w.Code >= 300 {
		t.Errorf("a key with write: %d %s", w.Code, w.Body)
	}
	for _, path := range []string{"/auth/v1/accounts/current/sign-in-methods", "/auth/v1/accounts/current/profile", "/auth/v1/accounts/current/api-keys"} {
		if w := writer.request(http.MethodGet, path, nil); w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
			t.Errorf("a key manages the account at %s: %d", path, w.Code)
		}
	}
	// A wrong key does not fall back to the session next to it.
	r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, appURL+"/v1/me", nil)
	for _, cookie := range c.cookies {
		r.AddCookie(cookie)
	}
	r.Header.Set("Authorization", "Bearer ia_wrong")
	if w := e.do(r); w.Code != http.StatusUnauthorized {
		t.Errorf("a wrong key with a session: %d", w.Code)
	}

	// The answer does not tell that the key of another person exists, and the key stays.
	other.call(http.MethodDelete, "/auth/v1/accounts/current/api-keys/"+id, nil, http.StatusNoContent, nil)
	writer.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
	c.call(http.MethodDelete, "/auth/v1/accounts/current/api-keys/"+id, nil, http.StatusNoContent, nil)
	writer.call(http.MethodGet, "/v1/me", nil, http.StatusUnauthorized, nil)

	// The allow list holds for keys as well.
	if _, err := e.admin.Exec(t.Context(), "UPDATE accounts_go.accounts SET email = 'gone@example.com', email_key = 'gone@example.com' WHERE email = $1", ada); err != nil {
		t.Fatal(err)
	}
	reader.call(http.MethodGet, "/v1/me", nil, http.StatusUnauthorized, nil)
	if strings.Contains(e.logs.String(), reads) || strings.Contains(e.logs.String(), writes) {
		t.Error("the log holds a key")
	}
}

func TestWriteKeyCannotActOnMail(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	_, value := e.signIn(ada).key("write")
	keyed := &browser{e: e, bearer: value}
	id := uuid.NewString()
	for _, route := range []struct{ method, path string }{
		{http.MethodPost, "/v1/mailboxes/" + id + "/folders"},
		{http.MethodPost, "/v1/messages/" + id + "/actions"},
		{http.MethodPost, "/v1/actions"},
		{http.MethodPost, "/v1/actions/confirm"},
		{http.MethodPost, "/v1/actions/undo"},
		{http.MethodPost, "/v1/mailboxes/" + id + "/archive-sorts/" + id + "/confirm"},
		{http.MethodPost, "/v1/mailboxes/" + id + "/archive-sorts/" + id + "/undo"},
		{http.MethodPost, "/v1/cleanups/" + id + "/undo"},
		{http.MethodPatch, "/v1/mailboxes/" + id + "/services/" + id},
		{http.MethodPost, "/v1/mailboxes/" + id + "/services/" + id + "/regroup"},
		{http.MethodPut, "/v1/rules/" + id},
		{http.MethodPost, "/v1/rules/" + id + "/convert"},
		{http.MethodPatch, "/v1/done-folders/" + id},
		{http.MethodPost, "/v1/done-folders/" + id + "/convert"},
		{http.MethodPost, "/v1/rules/" + id + "/continue"},
		{http.MethodPost, "/v1/rule-runs/" + id + "/undo"},
	} {
		w := keyed.request(route.method, route.path, nil)
		if w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "This needs a session of the web app.") {
			t.Errorf("%s %s: got %d %s", route.method, route.path, w.Code, w.Body)
		}
	}
}

// Every operation that api/openapi.yaml gives to a session alone refuses a key, and no other one.
func TestBrowserOnlyRoutesMatchTheContract(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	e := newEnv(t, options{})
	c := e.signIn(ada)
	_, value := c.key("write")
	keyed := &browser{e: e, bearer: value}
	id := uuid.NewString()
	path, method, security := "", "", ""
	parameter := regexp.MustCompile(`\{[^}]+\}`)
	seen := 0
	check := func() {
		if method == "" || path == "/v1/events" {
			return
		}
		seen++
		address := parameter.ReplaceAllString(path, id)
		w := keyed.request(strings.ToUpper(method), address, nil)
		refused := w.Code == http.StatusForbidden
		if want := strings.Contains(security, "session") && !strings.Contains(security, "apiKey"); refused != want {
			t.Errorf("%s %s with a key: %d, only for a session: %v", method, path, w.Code, want)
		}
	}
	inSecurity, inPaths := false, false
	for line := range strings.Lines(string(raw)) {
		line = strings.TrimRight(line, "\n")
		switch {
		case line == "paths:":
			inPaths = true
		case !inPaths || strings.TrimSpace(line) == "":
		case !strings.HasPrefix(line, " "):
			check()
			method, inPaths = "", false
		case strings.HasPrefix(line, "  /"):
			check()
			path, method = strings.TrimSuffix(strings.TrimSpace(line), ":"), ""
		case regexp.MustCompile(`^    (get|put|post|patch|delete):$`).MatchString(line):
			check()
			method, security, inSecurity = strings.TrimSuffix(strings.TrimSpace(line), ":"), "", false
		case strings.HasPrefix(line, "      security:"):
			inSecurity = true
			security += line
		case inSecurity && strings.HasPrefix(strings.TrimSpace(line), "- "):
			security += line
		default:
			inSecurity = false
		}
	}
	if seen < 40 {
		t.Fatalf("only %d operations found", seen)
	}
}

func TestPasswordAndSecondFactor(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	c := e.signIn(ada)
	// Nobody registers with a password, also not with an address from the list.
	if w := e.newBrowser().request(http.MethodPost, "/auth/v1/accounts", map[string]any{"email": grace, "password": passphrase}); w.Code < 400 {
		t.Fatalf("registration: %d", w.Code)
	}
	var offered struct{ Password, Signup, Passkey bool }
	e.newBrowser().call(http.MethodGet, "/auth/v1/sign-in-methods", nil, http.StatusOK, &offered)
	if !offered.Password || offered.Signup || !offered.Passkey {
		t.Errorf("%+v", offered)
	}

	const change = "/auth/v1/accounts/current/password"
	// A sign-in counts as a proof for ten minutes.
	e.clock.Advance(11 * time.Minute)
	c.call(http.MethodPost, change, map[string]any{"new_password": passphrase}, http.StatusForbidden, nil)
	c.call(http.MethodPost, change, map[string]any{"new_password": passphrase, "challenge": c.prove(ada, "change_password")}, http.StatusNoContent, nil)
	byPassword := func(value string) (*browser, *httptest.ResponseRecorder) {
		b := e.newBrowser()
		w := b.request(http.MethodPost, "/auth/v1/sessions", map[string]any{"email": ada, "password": value})
		b.keep(w)
		return b, w
	}
	c, w := byPassword(passphrase)
	if w.Code >= 300 || c.cookie("_session") == "" {
		t.Fatalf("sign-in with the password: %d %s", w.Code, w.Body)
	}
	if _, w := byPassword("another passphrase"); w.Code != http.StatusUnauthorized {
		t.Errorf("a wrong password: %d", w.Code)
	}

	var setup struct {
		URI string `json:"provisioning_uri"`
	}
	c.call(http.MethodPost, "/auth/v1/accounts/current/totp-enrollments", map[string]any{"current_password": passphrase}, http.StatusCreated, &setup)
	var codes struct {
		Codes []string `json:"recovery_codes"`
	}
	c.call(http.MethodPost, "/auth/v1/accounts/current/totp-enrollments/confirm", map[string]any{"totp_code": e.authenticator(setup.URI)}, http.StatusOK, &codes)
	e.clock.Advance(time.Minute)

	// Each way in asks for the second factor now.
	e.oidc.SetClaims(e.claims(ada))
	viaProvider := e.newBrowser()
	pending := challenge(t, viaProvider.atProvider(loginPath, nil))
	if viaProvider.cookie("_session") != "" {
		t.Error("a session before the second factor")
	}
	complete := func(b *browser, proof map[string]any) int {
		w := b.request(http.MethodPost, "/auth/v1/sessions/complete", proof)
		b.keep(w)
		return w.Code
	}
	if got := complete(viaProvider, map[string]any{"challenge": pending, "totp_code": "000000"}); got != http.StatusUnauthorized {
		t.Errorf("a wrong code: %d", got)
	}
	if got := complete(viaProvider, map[string]any{"challenge": pending, "totp_code": e.authenticator(setup.URI)}); got != http.StatusOK {
		t.Fatalf("the second factor: %d", got)
	}
	viaProvider.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
	b, w := byPassword(passphrase)
	if got := complete(b, map[string]any{"challenge": challenge(t, w), "recovery_code": codes.Codes[0]}); got != http.StatusOK {
		t.Errorf("a recovery code: %d", got)
	}
	b, w = byPassword(passphrase)
	if got := complete(b, map[string]any{"challenge": challenge(t, w), "recovery_code": codes.Codes[0]}); got != http.StatusUnauthorized {
		t.Errorf("a recovery code twice: %d", got)
	}
}

func TestLinkedIdentities(t *testing.T) {
	t.Parallel()
	const second = "ada.second@example.com"
	e := newEnv(t, options{allowed: []string{ada, grace, second}})
	c := e.signIn(ada)
	unlink := func(b *browser, email string, proof map[string]any) *httptest.ResponseRecorder {
		body := map[string]any{"provider": "openid", "subject": "sub-" + email}
		for k, v := range proof {
			body[k] = v
		}
		return b.request(http.MethodPost, "/auth/v1/accounts/current/oidc/unlink", body)
	}
	if w := unlink(c, ada, map[string]any{"challenge": c.prove(ada, "unlink_oidc")}); w.Code != http.StatusConflict {
		t.Errorf("the only way in was removed: %d %s", w.Code, w.Body)
	}

	link := func(b *browser, email, target string) *httptest.ResponseRecorder {
		proof := b.prove(email, "link_oidc")
		e.oidc.SetClaims(e.claims(target))
		return b.atProvider("/accounts/current/oidc/start", map[string]any{"challenge": proof})
	}
	// A sign-in counts as a proof for ten minutes.
	e.clock.Advance(11 * time.Minute)
	if w := c.request(http.MethodPost, "/auth/v1/accounts/current/oidc/start", map[string]any{"provider": "openid", "redirect": true}); w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized {
		t.Errorf("a link without a proof: %d", w.Code)
	}
	if w := link(c, ada, second); w.Code != http.StatusNoContent {
		t.Fatalf("link: %d %s", w.Code, w.Body)
	}
	// The second identity opens the same account, whose address stays.
	again := e.signIn(second)
	if again == nil {
		t.Fatal("the linked identity does not sign in")
	}
	var me gen.Me
	again.call(http.MethodGet, "/v1/me", nil, http.StatusOK, &me)
	if me.Email != ada || e.count("SELECT count(*) FROM users") != 1 {
		t.Errorf("%+v", me)
	}
	other := e.signIn(grace)
	if w := link(other, grace, second); w.Code < 400 {
		t.Errorf("the identity of another account: %d %s", w.Code, w.Body)
	}
	if w := unlink(other, second, map[string]any{"challenge": other.prove(grace, "unlink_oidc")}); w.Code < 400 {
		t.Errorf("removed the identity of another account: %d", w.Code)
	}
	if w := unlink(c, ada, map[string]any{"challenge": c.prove(second, "unlink_oidc")}); w.Code != http.StatusNoContent {
		t.Fatalf("unlink: %d %s", w.Code, w.Body)
	}
	// The removed identity is not made again from the columns of the old sign-in.
	if e.signIn(ada) != nil {
		t.Error("a removed identity signs in")
	}
	if e.signIn(second) == nil {
		t.Error("the other identity is gone")
	}
}

func picture(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 300, 200))); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func (c *browser) upload(body []byte) *httptest.ResponseRecorder {
	r := httptest.NewRequestWithContext(c.e.t.Context(), http.MethodPut, appURL+"/auth/v1/accounts/current/profile/picture", bytes.NewReader(body))
	r.Header.Set("Content-Type", "image/png")
	r.Header.Set("Origin", appURL)
	r.Header.Set("X-CSRF-Token", c.cookie("_csrf"))
	for _, cookie := range c.cookies {
		r.AddCookie(cookie)
	}
	return c.e.do(r)
}

func TestProfileAndExport(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	c, other := e.signIn(ada), e.signIn(grace)
	e.deliver("1", "Secret-Subject", "Zebrafant")
	c.connectMailbox()
	e.drain()
	const profile = "/auth/v1/accounts/current/profile"
	c.call(http.MethodPut, profile, map[string]any{"display_name": "Ada L."}, http.StatusOK, nil)
	var saved struct {
		Account uuid.UUID  `json:"account_id"`
		Version *uuid.UUID `json:"picture_version"`
	}
	w := c.upload(picture(t))
	if err := json.Unmarshal(w.Body.Bytes(), &saved); err != nil || w.Code != http.StatusOK || saved.Version == nil {
		t.Fatalf("picture: %d %s", w.Code, w.Body)
	}
	if w := c.upload(make([]byte, 5<<20+100)); w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("a large picture: %d", w.Code)
	}
	address := fmt.Sprintf("/auth/v1/accounts/%s/pictures/%s", saved.Account, saved.Version)
	if w := c.request(http.MethodGet, address, nil); w.Code != http.StatusOK || w.Header().Get("Content-Type") != "image/jpeg" {
		t.Errorf("own picture: %d %s", w.Code, w.Header())
	}
	if w := other.request(http.MethodGet, address, nil); w.Code < 400 {
		t.Errorf("the picture of another person: %d", w.Code)
	}
	if w := e.newBrowser().request(http.MethodGet, address, nil); w.Code < 400 {
		t.Errorf("a picture without a session: %d", w.Code)
	}
	_, value := c.key("read")

	w = c.request(http.MethodGet, "/v1/me/export", nil)
	var export gen.AccountExport
	if err := json.Unmarshal(w.Body.Bytes(), &export); err != nil || w.Code != http.StatusOK {
		t.Fatalf("export: %d %s", w.Code, w.Body)
	}
	if !strings.Contains(w.Header().Get("Cache-Control"), "no-store") || !strings.HasPrefix(w.Header().Get("Content-Disposition"), "attachment;") {
		t.Errorf("headers: %v", w.Header())
	}
	if export.Email != ada || export.DisplayName == nil || *export.DisplayName != "Ada L." || export.PictureJpeg == nil || len(*export.PictureJpeg) == 0 ||
		len(export.Identities) != 1 || export.Identities[0].Subject != "sub-"+ada || len(export.ApiKeys) != 1 || export.ApiKeys[0].Name != "Calendar" || export.Locale != gen.DeDE {
		t.Errorf("%+v", export)
	}
	for _, private := range []string{value, c.cookie("_session"), c.cookie("_csrf"), mailUser, mailPass, "Secret-Subject", "Zebrafant", "INBOX", grace, "hash"} {
		if strings.Contains(w.Body.String(), private) {
			t.Errorf("the export holds %q", private)
		}
	}

	// A cleared name and picture stay cleared after the next sign-in.
	c.call(http.MethodPut, profile, map[string]any{"display_name": nil}, http.StatusOK, nil)
	c.call(http.MethodDelete, profile+"/picture", nil, http.StatusOK, nil)
	var me gen.Me
	e.signIn(ada).call(http.MethodGet, "/v1/me", nil, http.StatusOK, &me)
	if me.Name != "" {
		t.Errorf("the provider wrote the name %q", me.Name)
	}
}

func TestDeletionIsImmediateAndRepeats(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{allowed: []string{ada, grace}})
	c, second, other := e.signIn(ada), e.signIn(ada), e.signIn(grace)
	_, value := c.key("read")
	c.connectMailbox()
	c.call(http.MethodPost, "/auth/v1/accounts/current/deletion", map[string]any{"challenge": strings.Repeat("A", 43)}, http.StatusUnauthorized, nil)

	// The cleanup fails at first.
	if _, err := e.admin.Exec(t.Context(), `CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no'; END $$;
		CREATE TRIGGER refuse BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION refuse()`); err != nil {
		t.Fatal(err)
	}
	c.requestDeletion()
	for name, b := range map[string]*browser{"this session": c, "another session": second, "a key": {e: e, bearer: value}} {
		if w := b.request(http.MethodGet, "/v1/me", nil); w.Code != http.StatusUnauthorized {
			t.Errorf("%s after the request: %d", name, w.Code)
		}
	}
	if e.signIn(ada) != nil {
		t.Error("signed in while the deletion waits")
	}
	if err := e.auth.Clean(t.Context()); err == nil {
		t.Error("a failed cleanup went unnoticed")
	}
	// The worker leaves the mailbox of a deleted account alone.
	e.sync()
	if e.count("SELECT count(*) FROM mailboxes WHERE lease_expires_at = 'infinity'") != 1 {
		t.Error("disabled mailbox did not stay out of the queue")
	}
	if n := e.count("SELECT count(*) FROM users"); n != 2 {
		t.Fatalf("%d people", n)
	}
	if _, err := e.admin.Exec(t.Context(), "DROP TRIGGER refuse ON users"); err != nil {
		t.Fatal(err)
	}
	// The service tries again when it starts.
	ctx, stop := context.WithTimeout(t.Context(), 20*time.Second)
	defer stop()
	done := make(chan struct{})
	go func() { defer close(done); e.auth.Run(ctx, 20*time.Millisecond) }()
	const rest = "SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM mailboxes) + (SELECT count(*) FROM accounts_go.accounts)"
	for e.count(rest) != 2 && ctx.Err() == nil {
		time.Sleep(10 * time.Millisecond)
	}
	stop()
	<-done
	if n := e.count(rest); n != 2 {
		t.Errorf("%d rows are left", n)
	}
	other.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
	// The same person starts anew.
	if e.signIn(ada) == nil {
		t.Error("no new account after the deletion")
	}
	for _, private := range []string{ada, "sub-", value} {
		if strings.Contains(e.logs.String(), private) {
			t.Errorf("the log holds %q", private)
		}
	}
}

func TestRelinkWithChangedAddress(t *testing.T) {
	t.Parallel()
	for _, address := range []string{"free@example.com", grace} {
		t.Run(address, func(t *testing.T) {
			const second = "ada.second@example.com"
			e := newEnv(t, options{allowed: []string{ada, grace, second, "free@example.com"}})
			if e.signIn(grace) == nil {
				t.Fatal("no other account")
			}
			c := e.signIn(ada)
			_, key := c.key("read")
			proof := c.prove(ada, "link_oidc")
			e.oidc.SetClaims(e.claims(second))
			if w := c.atProvider("/accounts/current/oidc/start", map[string]any{"challenge": proof}); w.Code != http.StatusNoContent {
				t.Fatalf("link: %d", w.Code)
			}
			c.call(http.MethodPost, "/auth/v1/accounts/current/oidc/unlink", map[string]any{
				"provider": "openid", "subject": "sub-" + ada, "challenge": c.prove(second, "unlink_oidc"),
			}, http.StatusNoContent, nil)
			proof = c.prove(second, "link_oidc")
			claims := e.claims(ada)
			claims["email"] = address
			e.oidc.SetClaims(claims)
			if w := c.atProvider("/accounts/current/oidc/start", map[string]any{"challenge": proof}); w.Code != http.StatusConflict || code(w) != "conflict" {
				t.Errorf("relink: %d %s", w.Code, code(w))
			}
			var me gen.Me
			c.call(http.MethodGet, "/v1/me", nil, http.StatusOK, &me)
			reader := &browser{e: e, bearer: key}
			reader.call(http.MethodGet, "/v1/me", nil, http.StatusOK, nil)
			if me.Email != ada || e.signIn(second) == nil {
				t.Error("lost the original account")
			}
		})
	}
}

type capturedMail []accounts.Message

func (m *capturedMail) Send(_ context.Context, msg accounts.Message) error {
	if msg.Purpose != accounts.NewSignIn {
		*m = append(*m, msg)
	}
	return nil
}

func TestDeletionWithMail(t *testing.T) {
	t.Parallel()
	var messages capturedMail
	e := newEnv(t, options{allowed: []string{ada, grace}, delivery: &accounts.MailConfig{Mail: &messages, Submit: func(job func(context.Context)) bool { job(t.Context()); return true }}})
	c, other, anon := e.signIn(ada), e.signIn(grace), e.newBrowser()
	const current = "/auth/v1/accounts/current/"
	const confirm = "/auth/v1/account-deletions/confirm"
	const verify = "/auth/v1/email-confirmations/confirm"
	e.oidc.SetClaims(e.claims(ada))
	proof := challenge(t, c.atProvider("/accounts/current/deletion/oidc/start", nil))
	c.call(http.MethodPost, current+"deletion", map[string]string{"challenge": proof}, 409, nil)
	c.call(http.MethodGet, "/v1/me", nil, 200, nil)
	for _, b := range []*browser{{e: e, origin: "https://other.example.com", cookies: c.cookies}, {e: e, origin: appURL, cookies: c.cookies, noCSRF: true}} {
		if b.request(http.MethodPost, current+"email-confirmation", nil).Code < 400 {
			t.Fatal("untrusted request accepted")
		}
	}
	c.call(http.MethodPost, current+"email-confirmation", nil, 202, nil)
	token := func(i int, purpose accounts.MailPurpose) map[string]string {
		t.Helper()
		if len(messages) != i+1 || messages[i].Purpose != purpose || messages[i].Recipient != ada {
			t.Fatalf("unexpected delivery at %d, count %d", i, len(messages))
		}
		return map[string]string{"token": messages[i].Token}
	}
	first := token(0, accounts.Confirmation)
	if anon.request(http.MethodPost, confirm, first).Code < 400 {
		t.Fatal("verification accepted as deletion")
	}
	anon.call(http.MethodPost, verify, first, 204, nil)
	if anon.request(http.MethodPost, verify, first).Code < 400 {
		t.Fatal("verification reused")
	}
	c.call(http.MethodGet, "/v1/me", nil, 200, nil)
	if c.request(http.MethodPost, current+"deletion", map[string]string{"challenge": proof}).Code < 400 {
		t.Fatal("old proof accepted")
	}
	c.requestDeletion()
	old := token(1, accounts.DeletionConfirmation)
	c.call(http.MethodDelete, current+"deletion", nil, 204, nil)
	if anon.request(http.MethodPost, confirm, old).Code < 400 {
		t.Fatal("withdrawn link accepted")
	}
	c.requestDeletion()
	link := token(2, accounts.DeletionConfirmation)
	anon.call(http.MethodPost, "/auth/v1/account-deletions/preview", link, 200, nil)
	c.call(http.MethodGet, "/v1/me", nil, 200, nil)
	other.call(http.MethodPost, confirm, link, 202, nil)
	if anon.request(http.MethodPost, confirm, link).Code < 400 {
		t.Fatal("link reused")
	}
	c.call(http.MethodGet, "/v1/me", nil, 401, nil)
	other.call(http.MethodGet, "/v1/me", nil, 200, nil)
	if len(messages) != 3 {
		t.Fatal("early notice")
	}
	for range 2 {
		if err := e.auth.Clean(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	if token(3, accounts.DeletionCompleted)["token"] != "" {
		t.Fatal("notice carries a token")
	}
}

type unreliableMail struct {
	capturedMail
	fail bool
}

func (m *unreliableMail) Send(ctx context.Context, msg accounts.Message) error {
	if err := m.capturedMail.Send(ctx, msg); err != nil {
		return err
	}
	if m.fail {
		return context.DeadlineExceeded
	}
	return nil
}

func TestDeletionDeliveryFailure(t *testing.T) {
	t.Parallel()
	full := false
	m := &unreliableMail{fail: true}
	e := newEnv(t, options{allowed: []string{ada}, delivery: &accounts.MailConfig{Mail: m, Submit: func(work func(context.Context)) bool {
		if full {
			return false
		}
		work(t.Context())
		return true
	}}})
	c := e.signIn(ada)
	anon := e.newBrowser()
	const verify = "/auth/v1/email-confirmations/confirm"
	const request = "/auth/v1/accounts/current/email-confirmation"
	const deletion = "/auth/v1/accounts/current/deletion"
	const confirm = "/auth/v1/account-deletions/confirm"
	latest := func() map[string]string {
		t.Helper()
		if len(m.capturedMail) == 0 {
			t.Fatal("missing delivery")
		}
		return map[string]string{"token": m.capturedMail[len(m.capturedMail)-1].Token}
	}
	c.call("POST", request, nil, 202, nil)
	anon.call("POST", verify, latest(), 400, nil)
	m.fail = false
	c.call("POST", request, nil, 202, nil)
	anon.call("POST", verify, latest(), 204, nil)
	full = true
	e.oidc.SetClaims(e.claims(ada))
	proof := challenge(t, c.atProvider("/accounts/current/deletion/oidc/start", nil))
	c.call("POST", deletion, map[string]string{"challenge": proof}, 429, nil)
	full = false
	m.fail = true
	c.requestDeletion()
	anon.call("POST", confirm, latest(), 400, nil)
	m.fail = false
	c.requestDeletion()
	previous := latest()
	c.requestDeletion()
	anon.call("POST", confirm, previous, 400, nil)
	e.clock.Advance(31 * time.Minute)
	anon.call("POST", confirm, latest(), 400, nil)
	c.call("GET", "/v1/me", nil, 200, nil)
	if e.count("SELECT count(*) FROM accounts_go.account_deletions") != 0 {
		t.Fatal("unexpected deletion")
	}
}

func TestVerifiedDeletionConfirmedConcurrently(t *testing.T) {
	t.Parallel()
	var messages capturedMail
	e := newEnv(t, options{delivery: &accounts.MailConfig{Mail: &messages, Submit: func(work func(context.Context)) bool { work(t.Context()); return true }}})
	c := e.signIn(ada)
	if _, err := e.admin.Exec(t.Context(), "UPDATE accounts_go.accounts SET email_verified_at=now() WHERE email=$1", ada); err != nil {
		t.Fatal(err)
	}
	c.requestDeletion()
	if len(messages) != 1 || messages[0].Purpose != accounts.DeletionConfirmation {
		t.Fatal("expected just the deletion link")
	}
	link := map[string]string{"token": messages[0].Token}
	results := make(chan int, 2)
	for range 2 {
		go func() { results <- e.newBrowser().request("POST", "/auth/v1/account-deletions/confirm", link).Code }()
	}
	a, b := <-results, <-results
	if min(a, b) != http.StatusAccepted || max(a, b) != http.StatusBadRequest {
		t.Fatalf("confirmation statuses %d and %d", a, b)
	}
	if err := e.auth.Clean(t.Context()); err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 || messages[1].Purpose != accounts.DeletionCompleted {
		t.Fatal("expected one notice")
	}
}

func TestPublicProvider(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{providerName: "Example ID", providerKind: "keycloak"})
	var offered struct{ Providers []map[string]string }
	e.newBrowser().call(http.MethodGet, "/auth/v1/sign-in-methods", nil, http.StatusOK, &offered)
	if len(offered.Providers) != 1 {
		t.Fatal("expected one provider")
	}
	p := offered.Providers[0]
	if len(p) != 3 || p["id"] != "openid" || p["display_name"] != "Example ID" || p["kind"] != "keycloak" {
		t.Fatal("unexpected public provider fields")
	}
}
