// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"errors"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/auth"
)

// publicRoutes need no session. Every route that is not listed here needs a session.
var publicRoutes = []string{
	"GET /healthz",
	"GET /readyz",
}

// browserRoutes refuse an API key: they hold a credential or need a click of the person. The other
// routes need the scope read, or write when they change something. api/openapi.yaml says the same.
var browserRoutes = []string{
	"PATCH /v1/me",
	"GET /v1/me/export",
	"PUT /v1/me/model",
	"DELETE /v1/me/model",
	"POST /v1/me/model/test",
	"PUT /v1/me/model/approval",
	"DELETE /v1/me/model/approval",
	"POST /v1/mailboxes",
	"PATCH /v1/mailboxes/{mailbox_id}",
	"DELETE /v1/mailboxes/{mailbox_id}",
	"GET /v1/push-subscriptions",
	"POST /v1/push-subscriptions",
	"DELETE /v1/push-subscriptions/{subscription_id}",
	"POST /v1/messages/{message_id}/drafts",
	"POST /v1/cleanups/{cleanup_id}/confirm",
	"POST /v1/cleanups/{cleanup_id}/undo",
	"POST /v1/mailboxes/{mailbox_id}/archive-sorts/{sort_id}/confirm",
	"POST /v1/mailboxes/{mailbox_id}/archive-sorts/{sort_id}/undo",
	"PATCH /v1/mailboxes/{mailbox_id}/services/{service_id}",
	"POST /v1/mailboxes/{mailbox_id}/services/{service_id}/regroup",
	"POST /v1/mailboxes/{mailbox_id}/folders",
	"POST /v1/messages/{message_id}/actions",
	"POST /v1/actions",
	"POST /v1/actions/confirm",
	"POST /v1/actions/undo",
	"PUT /v1/rules/{rule_id}",
	"POST /v1/rules/{rule_id}/convert",
	"PATCH /v1/done-folders/{done_folder_id}",
	"POST /v1/done-folders/{done_folder_id}/convert",
	"POST /v1/rules/{rule_id}/continue",
	"POST /v1/rule-runs/{run_id}/undo",
	"POST /v1/rules",
	"POST /v1/rules/{rule_id}/switch-on",
	"POST /v1/rule-runs/{run_id}/confirm",
}

// guardedMux registers every route behind the check of who calls.
type guardedMux struct {
	mux    *http.ServeMux
	server *server
}

func (g *guardedMux) HandleFunc(pattern string, h func(http.ResponseWriter, *http.Request)) {
	if pattern == slowRoute || pattern == "POST /v1/me/model/test" {
		h = patient(h)
	}
	g.mux.HandleFunc(pattern, g.server.guard(pattern, h))
}

func (g *guardedMux) ServeHTTP(w http.ResponseWriter, r *http.Request) { g.mux.ServeHTTP(w, r) }

// slowRoute waits for the model, longer than the timeouts of the server.
const slowRoute = "POST /v1/messages/{message_id}/reply-proposals"

// patient moves both deadlines of the connection for one request. The read deadline counts too: when
// it passes, the server takes the client for gone.
func patient(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rc := http.NewResponseController(w)
		deadline := time.Now().Add(slowDeadline)
		// Only a writer without a connection, as in a test, has no deadline.
		_ = rc.SetReadDeadline(deadline)
		_ = rc.SetWriteDeadline(deadline)
		next(w, r)
	}
}

type userKey struct{}

func userFrom(ctx context.Context) auth.Person {
	u, _ := ctx.Value(userKey{}).(auth.Person)
	return u
}

func writing(method string) bool {
	return method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions
}

func (s *server) clientKey(r *http.Request) string { return auth.ClientKey(r, s.TrustedProxyHeader) }

// identify finds who a request acts for. An Authorization header decides alone, so that a wrong key
// never falls back to the session of a browser.
func (s *server) identify(r *http.Request, need auth.Scope) (auth.Person, error) {
	header := r.Header.Values("Authorization")
	if len(header) == 0 {
		return s.Auth.Session(r, writing(r.Method))
	}
	scheme, key, _ := strings.Cut(header[0], " ")
	if len(header) != 1 || !strings.EqualFold(scheme, "Bearer") {
		return auth.Person{}, auth.ErrUnauthenticated
	}
	return s.Auth.Key(r.Context(), key, need)
}

// guard lets a request reach its route when the caller may call it. Whether an object belongs to
// the person is checked by every route: each reads and writes in a transaction of that person.
func (s *server) guard(pattern string, next http.HandlerFunc) http.HandlerFunc {
	if slices.Contains(publicRoutes, pattern) {
		return next
	}
	browser := slices.Contains(browserRoutes, pattern)
	return func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && origin != s.AppURL {
			writeForbidden(w, "This origin is not allowed.")
			return
		}
		need := auth.Read
		if writing(r.Method) {
			need = auth.Write
		}
		user, err := s.identify(r, need)
		keyed := r.Header.Get("Authorization") != ""
		switch {
		case errors.Is(err, auth.ErrUnauthenticated):
			writeUnauthenticated(w)
			return
		case errors.Is(err, auth.ErrScope):
			writeForbidden(w, "The API key has the scope read only.")
			return
		case keyed && browser && err == nil:
			writeForbidden(w, "This needs a session of the web app.")
			return
		// A browser names the origin of every writing request, so one without it is not the app.
		case !keyed && writing(r.Method) && origin == "":
			writeForbidden(w, "The Origin header is missing.")
			return
		case errors.Is(err, auth.ErrCSRF):
			writeForbidden(w, "The X-CSRF-Token header is missing or wrong.")
			return
		case err != nil:
			writeInternal(w, r, "checking who calls failed", err)
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), userKey{}, user)))
	}
}

func writeRateLimited(w http.ResponseWriter, retry time.Duration) {
	w.Header().Set("Retry-After", strconv.Itoa(int(retry/time.Second)+1))
	WriteProblem(w, http.StatusTooManyRequests, gen.ProblemCodeRateLimited, "Too many requests", "")
}

// limits are the rate limits of the process.
type limits struct {
	connect, reply, probe, retrySummary *auth.Limiter
}

func newLimits(now func() time.Time) limits {
	return limits{
		connect:      auth.NewLimiter(5, 10*time.Minute, now),
		reply:        auth.NewLimiter(10, 10*time.Minute, now),
		probe:        auth.NewLimiter(10, 10*time.Minute, now),
		retrySummary: auth.NewLimiter(10, 10*time.Minute, now),
	}
}

func securityHeadersMiddleware() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
			h.Set("Strict-Transport-Security", "max-age=31536000")
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("Referrer-Policy", "same-origin")
			h.Set("Cache-Control", "no-store")
			next.ServeHTTP(w, r)
		})
	}
}

// hostMiddleware answers only the configured hosts, which stops DNS rebinding. The probes are
// called by address. No list means no check.
func hostMiddleware(allowed []string) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			probe := r.URL.Path == "/healthz" || r.URL.Path == "/readyz"
			if len(allowed) > 0 && !probe && !hostAllowed(allowed, r.Host) {
				WriteProblem(w, http.StatusMisdirectedRequest, gen.ProblemCodeInvalidRequest, "This host is not served", "")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// hostAllowed compares a Host header with the list. An entry without a port allows every port.
func hostAllowed(allowed []string, host string) bool {
	name, _, err := net.SplitHostPort(host)
	if err != nil {
		name = strings.Trim(host, "[]")
	}
	return slices.ContainsFunc(allowed, func(a string) bool {
		return strings.EqualFold(a, host) || strings.EqualFold(a, name)
	})
}
