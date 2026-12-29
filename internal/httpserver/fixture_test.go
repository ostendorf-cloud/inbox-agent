// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/json"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ostendorf-cloud/accounts-go"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"

	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/auth"
	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/dbtest"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/httpserver"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailstub"
	"github.com/ostendorf-cloud/inbox-agent/internal/metrics"
	"github.com/ostendorf-cloud/inbox-agent/internal/models"
	"github.com/ostendorf-cloud/inbox-agent/internal/oidcstub"
	"github.com/ostendorf-cloud/inbox-agent/internal/push"
	"github.com/ostendorf-cloud/inbox-agent/internal/seal"
	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
	"github.com/ostendorf-cloud/inbox-agent/internal/worker"
)

func TestMain(m *testing.M) { os.Exit(dbtest.Run(m)) }

const (
	appURL   = "https://app.example.com"
	ada      = "ada@example.com"
	grace    = "grace@example.com"
	mailUser = "mail-user@example.org"
	mailPass = "correct-horse-battery"
)

// lockedBuffer is a bytes.Buffer that several goroutines may write to.
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// clock starts at noon in Berlin and runs with the real time. A test moves it by hand.
type clock struct {
	mu     sync.Mutex
	offset time.Duration
}

func newClock(t *testing.T) *clock {
	t.Helper()
	now := time.Now()
	return &clock{offset: lastNoon(now, mustZone(t, "Europe/Berlin")).Sub(now)}
}

// lastNoon returns the last 12:00 in the zone that is not after now.
// It is not in the future, because the ID token of the sign-in ends five minutes after the real time.
func lastNoon(now time.Time, zone *time.Location) time.Time {
	year, month, day := now.In(zone).Date()
	noon := time.Date(year, month, day, 12, 0, 0, 0, zone)
	if noon.After(now) {
		noon = time.Date(year, month, day-1, 12, 0, 0, 0, zone)
	}
	return noon
}

func (c *clock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return time.Now().Add(c.offset).UTC()
}

func (c *clock) Advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.offset += d
}

// fakeModel answers by the subject of the mail it gets.
type fakeModel struct {
	mu       sync.Mutex
	down     bool
	content  string
	delay    time.Duration
	requests []ai.Request
	// meanwhile runs once while the next request waits for its answer.
	meanwhile func()
}

func (f *fakeModel) during(fn func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.meanwhile = fn
}

func (f *fakeModel) Model() string { return "fake" }

func (f *fakeModel) Complete(ctx context.Context, req ai.Request) (string, error) {
	f.mu.Lock()
	delay := f.delay
	f.mu.Unlock()
	select {
	case <-time.After(delay):
	case <-ctx.Done():
		return "", ctx.Err()
	}
	f.mu.Lock()
	meanwhile := f.meanwhile
	f.meanwhile = nil
	f.mu.Unlock()
	if meanwhile != nil {
		meanwhile()
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.requests = append(f.requests, req)
	if f.down {
		return "", ai.ErrProvider
	}
	if f.content == "cut off" || (f.content == "retry" && req.MaxTokens == 800) {
		return "", ai.ErrTruncated
	}
	if f.content != "" && f.content != "retry" {
		return f.content, nil
	}
	if req.Schema.Name == "reply" {
		return `{"reply":"` + proposed + `"}`, nil
	}
	answer := map[string]any{"category": "info", "summary": "A summary.", "action": "archive", "folder": 0}
	switch {
	case strings.Contains(req.Messages[1].Content, "Subject: Question"):
		answer["category"], answer["action"] = "needs_you", "archive"
	case strings.Contains(req.Messages[1].Content, "Subject: Report"):
		answer["category"], answer["action"] = "automated", "mark_read"
	case strings.Contains(req.Messages[1].Content, "Subject: Bill"):
		answer["action"], answer["folder"] = "move", 1
	}
	raw, _ := json.Marshal(answer)
	return string(raw), nil
}

func (f *fakeModel) set(down bool, content string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.down, f.content = down, content
}

func (f *fakeModel) asked() []ai.Request {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]ai.Request(nil), f.requests...)
}

type env struct {
	t       *testing.T
	clock   *clock
	logs    *lockedBuffer
	metrics *sdkmetric.ManualReader
	mail    *mailstub.Server
	model   *fakeModel
	oidc    *oidcstub.Stub
	worker  *worker.Worker
	auth    *auth.Service
	handler http.Handler
	app     *pgxpool.Pool
	admin   *pgxpool.Pool
	bus     *events.Bus
	push    *pushService
	// dead is where a mailbox on port 143 goes instead of the stub, when set.
	dead int
}

type options struct {
	providerName, providerKind string
	delivery                   *accounts.MailConfig
	limitAccounts              func(string) bool
	policy                     *config.AI
	daily                      int
	allowed                    []string
	mail                       mailstub.Options
	noModel                    bool
	noPush                     bool
	// limit is the most mails a rule changes by itself per look.
	limit       int
	imapTimeout time.Duration
	// replyTimeout is 90 seconds when 0, replyDeadline the default of the server.
	replyTimeout  time.Duration
	replyDeadline time.Duration
}

func connect(t *testing.T, url string) *pgxpool.Pool {
	t.Helper()
	pool, err := db.Connect(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func newEnv(t *testing.T, o options) *env {
	t.Helper()
	if o.daily == 0 {
		o.daily = 300
	}
	if o.allowed == nil {
		o.allowed = []string{ada, grace}
	}
	if o.imapTimeout == 0 {
		o.imapTimeout = 5 * time.Second
	}
	if o.replyTimeout == 0 {
		o.replyTimeout = 90 * time.Second
	}
	o.mail.Username, o.mail.Password = mailUser, mailPass
	mail, err := mailstub.Start(o.mail)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(mail.Close)
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(mail.CA)

	stub, err := oidcstub.New(oidcstub.Options{ClientID: "inbox-agent", ClientSecret: "browser-secret", RedirectURLs: []string{appURL + auth.CallbackPath}})
	if err != nil {
		t.Fatal(err)
	}
	issuer := httptest.NewServer(stub.Handler())
	t.Cleanup(issuer.Close)
	stub.SetIssuer(issuer.URL)

	database := dbtest.NewMigrated(t)
	e := &env{
		t: t, clock: newClock(t), logs: &lockedBuffer{}, metrics: sdkmetric.NewManualReader(), mail: mail, model: &fakeModel{}, oidc: stub,
		app: connect(t, database.App), admin: connect(t, database.Admin),
	}
	logger := slog.New(slog.NewJSONHandler(e.logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	provider := sdkmetric.NewMeterProvider(sdkmetric.WithReader(e.metrics))
	counters, err := metrics.New(t.Context(), provider)
	if err != nil {
		t.Fatal(err)
	}
	cipher, err := seal.New(make([]byte, seal.KeySize))
	if err != nil {
		t.Fatal(err)
	}
	// The stub listens on a free port, the mailbox is entered with the port of IMAPS.
	dialer := &mailbox.Dialer{
		PrivateHosts: []string{"127.0.0.1"}, Roots: roots, Timeout: o.imapTimeout,
		DialPort: func(port int) int {
			if port == 143 && e.dead != 0 {
				return e.dead
			}
			return mail.Port()
		},
	}
	e.bus = events.NewBus(e.app, logger)
	e.auth, err = auth.New(auth.Options{
		Mail:         o.delivery,
		ProviderName: o.providerName, ProviderKind: o.providerKind,
		Pool: e.app, Logger: logger, EncryptionKey: make([]byte, seal.KeySize), Limit: o.limitAccounts, Issuer: issuer.URL, ClientID: "inbox-agent", ClientSecret: "browser-secret",
		AllowedEmails: o.allowed, AppURL: appURL, SessionTTL: 10000 * time.Hour, Now: e.clock.Now,
	})
	if err != nil {
		t.Fatal(err)
	}
	var model *triage.Triage
	if o.policy != nil {
		manager, err := models.New(t.Context(), e.app, *o.policy, make([]byte, 32))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(manager.Close)
		model = triage.NewManaged(manager)
	} else if !o.noModel {
		model = triage.New(e.model)
	}
	e.push = newPushService(t)
	var sender *push.Sender
	if !o.noPush {
		if sender, err = push.New(push.Options{PrivateKey: vapidKey, Subject: "mailto:ops@example.com", Client: e.push.client()}); err != nil {
			t.Fatal(err)
		}
	}
	e.worker = worker.New(worker.Options{
		Push: sender, Allowed: e.auth.Admitted,
		Pool: e.app, Cipher: cipher, Dialer: dialer, Triage: model, Logger: logger, Metrics: counters,
		Now: e.clock.Now, SyncInterval: 15 * time.Minute, DailyMessages: o.daily, AutomaticLimit: o.limit,
	})
	e.handler = httpserver.New(httpserver.Options{
		Logger: logger, MeterProvider: provider, Pool: e.app, Auth: e.auth, Cipher: cipher, Dialer: dialer,
		Triage: model, ReplyTimeout: o.replyTimeout, ReplyDeadline: o.replyDeadline,
		Metrics: counters, Events: e.bus, Push: sender, KeepAlive: 50 * time.Millisecond, Now: e.clock.Now, AppURL: appURL, AllowedHosts: []string{"app.example.com"},
	})
	return e
}

// browser is a browser of one person.
type browser struct {
	e       *env
	cookies []*http.Cookie
	origin  string
	// noCSRF leaves the header of the token out.
	noCSRF bool
	// bearer is sent in place of the cookies.
	bearer string
}

func (e *env) do(r *http.Request) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	e.handler.ServeHTTP(w, r)
	return w
}

// claims are what the provider says about the person with this address.
func (e *env) claims(email string) map[string]any {
	now := e.clock.Now()
	return map[string]any{
		"sub": "sub-" + email, "email": email, "email_verified": true, "name": "Person",
		"iat": now.Unix(), "auth_time": now.Unix(), "exp": now.Add(5 * time.Minute).Unix(),
	}
}

// keep stores the cookies of an answer like a browser.
func (c *browser) keep(w *httptest.ResponseRecorder) {
	for _, set := range w.Result().Cookies() {
		c.cookies = slices.DeleteFunc(slices.Clone(c.cookies), func(old *http.Cookie) bool { return old.Name == set.Name })
		if set.MaxAge > 0 {
			c.cookies = append(c.cookies, set)
		}
	}
}

func (c *browser) cookie(suffix string) string {
	for _, cookie := range c.cookies {
		if strings.HasSuffix(cookie.Name, suffix) {
			return cookie.Value
		}
	}
	return ""
}

// begin starts at the provider with the operation behind path. It returns the attempt and the
// address of the callback.
func (c *browser) begin(path string, body map[string]any) (attempt, callback string) {
	c.e.t.Helper()
	in := map[string]any{"provider": auth.ProviderID, "redirect": true}
	maps.Copy(in, body)
	w := c.request(http.MethodPost, "/auth/v1"+path, in)
	if w.Code != http.StatusOK {
		c.e.t.Fatalf("%s: %d %s", path, w.Code, w.Body)
	}
	c.keep(w)
	var out struct {
		URL     string `json:"authorization_url"`
		Attempt string `json:"attempt_id"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		c.e.t.Fatal(err)
	}
	request, err := http.NewRequestWithContext(c.e.t.Context(), http.MethodGet, out.URL, nil)
	if err != nil {
		c.e.t.Fatal(err)
	}
	noFollow := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	answer, err := noFollow.Do(request)
	if err != nil {
		c.e.t.Fatal(err)
	}
	_ = answer.Body.Close()
	return out.Attempt, answer.Header.Get("Location")
}

// callback follows the browser from the provider to the app.
func (c *browser) callback(address string) {
	c.e.t.Helper()
	r := httptest.NewRequestWithContext(c.e.t.Context(), http.MethodGet, address, nil)
	for _, cookie := range c.cookies {
		r.AddCookie(cookie)
	}
	w := c.e.do(r)
	if w.Code != http.StatusSeeOther || w.Header().Get("Location") != appURL+auth.Landing {
		c.e.t.Fatalf("callback: %d %q", w.Code, w.Header().Get("Location"))
	}
}

// redeem asks for the result of an attempt.
func (c *browser) redeem(attempt string) *httptest.ResponseRecorder {
	w := c.request(http.MethodPost, "/auth/v1/oidc/results", map[string]any{"attempt_id": attempt})
	c.keep(w)
	return w
}

// atProvider does the whole way with the claims that the provider has now.
func (c *browser) atProvider(path string, body map[string]any) *httptest.ResponseRecorder {
	c.e.t.Helper()
	attempt, address := c.begin(path, body)
	c.callback(address)
	return c.redeem(attempt)
}

func (e *env) newBrowser() *browser { return &browser{e: e, origin: appURL} }

// signIn goes through the whole sign-in with the address. It returns nil when it is refused.
func (e *env) signIn(email string) *browser {
	e.t.Helper()
	e.oidc.SetClaims(e.claims(email))
	c := e.newBrowser()
	if w := c.atProvider("/sessions/oidc/start", nil); w.Code != http.StatusOK {
		return nil
	}
	return c
}

// challenge is what an answer 202 holds for the next step.
func challenge(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	var out struct{ Challenge string }
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || w.Code != http.StatusAccepted || out.Challenge == "" {
		t.Fatalf("no challenge: %d %s", w.Code, w.Body)
	}
	return out.Challenge
}

// deleteAccount is for Ada. It confirms at the provider, deletes the account and runs the cleanup.
func (c *browser) deleteAccount() {
	c.e.t.Helper()
	c.requestDeletion()
	if err := c.e.auth.Clean(c.e.t.Context()); err != nil {
		c.e.t.Fatal(err)
	}
}

func (c *browser) requestDeletion() {
	c.e.t.Helper()
	c.e.oidc.SetClaims(c.e.claims(ada))
	proof := challenge(c.e.t, c.atProvider("/accounts/current/deletion/oidc/start", nil))
	c.call(http.MethodPost, "/auth/v1/accounts/current/deletion", map[string]any{"challenge": proof}, http.StatusAccepted, nil)
}

func (c *browser) request(method, path string, body any) *httptest.ResponseRecorder {
	c.e.t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			c.e.t.Fatal(err)
		}
		reader = bytes.NewReader(raw)
	}
	r := httptest.NewRequestWithContext(c.e.t.Context(), method, appURL+path, reader)
	r.Header.Set("Accept-Language", "de-DE,en;q=0.5")
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	if c.origin != "" {
		r.Header.Set("Origin", c.origin)
	}
	if c.bearer != "" {
		r.Header.Set("Authorization", "Bearer "+c.bearer)
		return c.e.do(r)
	}
	for _, cookie := range c.cookies {
		r.AddCookie(cookie)
	}
	if !c.noCSRF {
		r.Header.Set("X-CSRF-Token", c.cookie("_csrf"))
	}
	return c.e.do(r)
}

// call expects the status and decodes the answer into out.
func (c *browser) call(method, path string, body any, status int, out any) {
	c.e.t.Helper()
	w := c.request(method, path, body)
	if w.Code != status {
		c.e.t.Fatalf("%s %s: status %d, want %d: %s", method, path, w.Code, status, w.Body)
	}
	if out != nil {
		if err := json.Unmarshal(w.Body.Bytes(), out); err != nil {
			c.e.t.Fatalf("%s %s: %v: %s", method, path, err, w.Body)
		}
	}
}

func mailboxInput(password string) map[string]any {
	return map[string]any{"name": "Private", "host": "127.0.0.1", "port": 993, "security": "tls", "username": mailUser, "password": password}
}

func (c *browser) connectMailbox() gen.Mailbox {
	c.e.t.Helper()
	var box gen.Mailbox
	c.call(http.MethodPost, "/v1/mailboxes", mailboxInput(mailPass), http.StatusCreated, &box)
	return box
}

// deliver puts a mail into the inbox.
func (e *env) deliver(id, subject, text string, headers ...string) uint32 {
	e.t.Helper()
	raw := "From: Sender Person <sender@example.net>\nTo: " + mailUser + "\nSubject: " + subject + "\nMessage-ID: <" + id + "@example.net>\n" +
		strings.Join(append(headers, ""), "\n") + "Content-Type: text/plain; charset=utf-8\n\n" + text + "\n"
	uid, err := e.mail.Append(mailstub.Inbox, []byte(raw), e.clock.Now())
	if err != nil {
		e.t.Fatal(err)
	}
	return uid
}

// drain runs the background work until nothing is due.
func (e *env) drain() {
	e.t.Helper()
	for _, step := range []func(context.Context) (bool, error){e.worker.SyncNext, e.worker.ActNext, e.worker.ScanNext, e.worker.SortNext, e.worker.CleanNext, e.worker.RunNext, e.worker.UndoNext} {
		for i := 0; ; i++ {
			busy, err := step(e.t.Context())
			if err != nil {
				e.t.Fatal(err)
			}
			if !busy {
				break
			}
			if i > 100 {
				e.t.Fatal("the work does not end")
			}
		}
	}
}

// sync makes the mailboxes due and reads them.
func (e *env) sync() {
	e.t.Helper()
	e.clock.Advance(16 * time.Minute)
	e.drain()
}

func (c *browser) today() string {
	return c.e.clock.Now().In(mustZone(c.e.t, "Europe/Berlin")).Format(time.DateOnly)
}

func mustZone(t *testing.T, name string) *time.Location {
	t.Helper()
	l, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func (c *browser) day() gen.Day {
	c.e.t.Helper()
	var day gen.Day
	c.call(http.MethodGet, "/v1/days/"+c.today(), nil, http.StatusOK, &day)
	return day
}

// messages returns all messages of today by their subject.
func (c *browser) messages() map[string]gen.Message {
	c.e.t.Helper()
	out := map[string]gen.Message{}
	path := "/v1/messages?limit=100&date=" + c.today()
	for next := ""; ; {
		var page gen.MessagePage
		c.call(http.MethodGet, path+next, nil, http.StatusOK, &page)
		for _, m := range page.Items {
			out[m.Subject] = m
		}
		if page.NextCursor == nil {
			return out
		}
		next = "&cursor=" + *page.NextCursor
	}
}

func (e *env) count(query string, args ...any) int {
	e.t.Helper()
	var n int
	if err := e.admin.QueryRow(e.t.Context(), query, args...).Scan(&n); err != nil {
		e.t.Fatal(err)
	}
	return n
}

func (c *browser) confirm(ids ...uuid.UUID) []gen.Result {
	c.e.t.Helper()
	var out gen.ResultList
	c.call(http.MethodPost, "/v1/actions/confirm", map[string]any{"ids": ids}, http.StatusOK, &out)
	return out.Items
}
