// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/ostendorf-cloud/inbox-agent/internal/triage"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/config"
)

func TestModelApproval(t *testing.T) {
	t.Parallel()
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			t.Error("unexpected authorization")
		}
		calls.Add(1)
		_, _ = w.Write([]byte(`{"choices":[{"finish_reason":"stop","message":{"content":"{\"category\":\"info\",\"summary\":\"Short\",\"action\":\"none\",\"folder\":0}"}}],"usage":{"prompt_tokens":15,"completion_tokens":8}}`))
	}))
	defer server.Close()
	limit := int64(10000)
	e := newEnv(t, options{policy: &config.AI{AllowOwn: true, BaseURL: server.URL + "/v1", Model: "demo", DailyTokens: &limit, AllowedEmails: []string{ada}}})
	c, other := e.signIn(ada), e.signIn(grace)
	const path = "/v1/me/model"
	const approval = path + "/approval"
	state := func(c *browser) gen.ModelState {
		var s gen.ModelState
		c.call("GET", path, nil, 200, &s)
		return s
	}
	initial := state(c)
	if initial.Enabled || initial.Effective == nil || state(other).Effective != nil || state(other).Operator != nil {
		t.Fatal("wrong eligibility")
	}
	shared := gen.ModelApproval{Selection: *initial.Effective}
	other.call("PUT", approval, shared, 409, nil)
	e.deliver("a", "Question", "Example")
	c.connectMailbox()
	e.drain()
	if calls.Load() != 0 {
		t.Fatal("sent before opt-in")
	}
	c.call("PUT", approval, shared, 200, nil)
	e.sync()
	if calls.Load() != 1 || e.count("SELECT count(*) FROM ai_reservations WHERE input_tokens=15") != 1 {
		t.Fatal("missing summary or settlement")
	}
	key := "invented-key"
	entry := gen.ModelEntry{Protocol: "openai", Endpoint: "https://api.example.org/v1", Name: "example", Key: &key}
	c.call("PUT", path, entry, 200, nil)
	saved := state(c)
	if saved.Enabled || saved.Own == nil || !saved.Own.HasKey || strings.Contains(c.request("GET", path, nil).Body.String(), key) {
		t.Fatal("wrong personal state")
	}
	c.call("PUT", approval, shared, 409, nil)
	entry.Retain = true
	entry.Key = nil
	entry.Name = "other"
	c.call("PUT", path, entry, 200, nil)
	entry.Endpoint = "https://another.example.org/v1"
	c.call("PUT", path, entry, 400, nil)
	if strings.Contains(e.logs.String(), key) || strings.Contains(e.logs.String(), entry.Endpoint) {
		t.Fatal("sensitive settings logged")
	}
	c.call("DELETE", path, nil, 200, nil)
	if state(c).Enabled {
		t.Fatal("automatic fallback")
	}
	c.call("PUT", approval, shared, 200, nil)
	c.call("DELETE", approval, nil, 200, nil)
	e.deliver("b", "Report", "Example")
	e.sync()
	if calls.Load() != 1 {
		t.Fatal("sent after disable")
	}
}

func TestSharedProbeBudget(t *testing.T) {
	t.Parallel()
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		if err != nil || !strings.Contains(string(raw), "integer field value") || strings.Contains(string(raw), "Secret-Subject") {
			t.Error("wrong probe")
		}
		calls.Add(1)
		_, _ = w.Write([]byte(`{"choices":[{"finish_reason":"stop","message":{"content":"{\"value\":7}"}}],"usage":{"prompt_tokens":1500,"completion_tokens":500}}`))
	}))
	defer server.Close()
	limit := int64(2000)
	policy := config.AI{BaseURL: server.URL + "/v1", Model: "demo", DailyTokens: &limit}
	e, c, _, message := replyEnv(t, options{policy: &policy})
	const path = "/v1/me/model"
	var initial gen.ModelState
	c.call("GET", path, nil, 200, &initial)
	if initial.AllowOwn || initial.Enabled || initial.Effective == nil {
		t.Fatal("wrong defaults")
	}
	key := "invented"
	c.call("PUT", path, gen.ModelEntry{Protocol: "openai", Endpoint: "https://api.example.org/v1", Name: "m", Key: &key}, 400, nil)
	c.refused("POST", proposals(message), map[string]any{}, 409, gen.ProblemCodeModelDisabled)
	probe := func(c *browser, want gen.ModelStateDiagnostic) {
		var result gen.ModelState
		c.call("POST", path+"/test", gen.ModelTest{Selection: initial.Effective}, 200, &result)
		if result.Diagnostic == nil || *result.Diagnostic != want || result.Enabled {
			t.Errorf("want %s", want)
		}
	}
	probe(c, "success")
	probe(c, "budget")
	c.call("PUT", path+"/approval", gen.ModelApproval{Selection: *initial.Effective}, 200, nil)
	c.refused("POST", proposals(message), map[string]any{}, 429, gen.ProblemCodeModelBudget)
	c.call("DELETE", path+"/approval", nil, 200, nil)
	probe(e.signIn(grace), "success")
	if calls.Load() != 2 {
		t.Fatal("wrong probe count")
	}
	if _, err := e.admin.Exec(t.Context(), "UPDATE ai_subject_totals SET day=day-1"); err != nil {
		t.Fatal(err)
	}
	probe(c, "success")
	if calls.Load() != 3 {
		t.Fatal("daily reset")
	}
	for range 7 {
		probe(c, "budget")
	}
	c.refused("POST", path+"/test", gen.ModelTest{Selection: initial.Effective}, 429, gen.ProblemCodeRateLimited)
}

func TestQueuedSelection(t *testing.T) {
	t.Parallel()
	policy := config.AI{AllowOwn: true, BaseURL: "http://127.0.0.1:1/v1", Model: "demo"}
	e := newEnv(t, options{policy: &policy})
	c := e.signIn(ada)
	const path = "/v1/me/model"
	var me gen.Me
	var initial gen.ModelState
	c.call("GET", "/v1/me", nil, 200, &me)
	c.call("GET", path, nil, 200, &initial)
	c.call("PUT", path+"/approval", gen.ModelApproval{Selection: *initial.Effective}, 200, nil)
	ticket, ok := e.worker.Triage.Prepare(t.Context(), me.Id)
	if !ok {
		t.Fatal("missing permission")
	}
	key := "invented"
	entry := gen.ModelEntry{Protocol: "openai", Endpoint: "https://127.0.0.1:1/v1", Name: "demo", Key: &key}
	var changed gen.ModelState
	c.call("PUT", path, entry, 200, &changed)
	c.call("PUT", path+"/approval", gen.ModelApproval{Selection: *changed.Effective}, 200, nil)
	if _, err := e.worker.Triage.Ask(t.Context(), triage.Mail{Ticket: ticket}); !triage.Denied(err) {
		t.Fatal("queued request changed destination")
	}
	var probe gen.ModelState
	c.call("POST", path+"/test", gen.ModelTest{Selection: changed.Effective}, 200, &probe)
	if probe.Diagnostic == nil || *probe.Diagnostic == "success" {
		t.Fatal("private provider accepted")
	}
	c.call("DELETE", "/v1/me", nil, 204, nil)
	if e.count("SELECT count(*) FROM ai_models") != 0 || e.count("SELECT count(*) FROM model_approvals") != 0 {
		t.Fatal("model survived deletion")
	}
}

func TestAccountDuringProbe(t *testing.T) {
	t.Parallel()
	started, release := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		close(started)
		select {
		case <-release:
		case <-time.After(5 * time.Second):
			t.Error("account requests waited for the provider")
		}
		_, _ = w.Write([]byte(`{"choices":[{"finish_reason":"stop","message":{"content":"{\"value\":7}"}}],"usage":{"prompt_tokens":15,"completion_tokens":8}}`))
	}))
	defer server.Close()
	limit := int64(10000)
	e := newEnv(t, options{policy: &config.AI{BaseURL: server.URL + "/v1", Model: "demo", DailyTokens: &limit}})
	c := e.signIn(ada)
	const path = "/v1/me/model"
	var initial gen.ModelState
	c.call("GET", path, nil, 200, &initial)
	done := make(chan int, 1)
	go func() { done <- c.request("POST", path+"/test", gen.ModelTest{Selection: initial.Effective}).Code }()
	select {
	case <-started:
	case code := <-done:
		t.Fatalf("probe ended early with %d", code)
	case <-time.After(5 * time.Second):
		t.Fatal("probe did not start")
	}
	c.call("GET", "/v1/me", nil, 200, nil)
	c.call("GET", path, nil, 200, nil)
	c.call("DELETE", "/v1/me", nil, 204, nil)
	close(release)
	if code := <-done; code != 200 {
		t.Errorf("probe returned %d", code)
	}
	if e.count("SELECT count(*) FROM ai_reservations") != 0 || e.count("SELECT count(*) FROM ai_subject_totals") != 0 {
		t.Fatal("model data survived deletion")
	}
}

func TestUnusableModelFinish(t *testing.T) {
	t.Parallel()
	for _, reason := range []string{"length", "content_filter"} {
		t.Run(reason, func(t *testing.T) {
			t.Parallel()
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				body, err := io.ReadAll(r.Body)
				if err != nil {
					t.Error(err)
				}
				summary := strings.Contains(string(body), `"name":"summary"`)
				if summary != strings.Contains(string(body), `"reasoning_effort":"low"`) {
					t.Error("wrong reasoning effort for request")
				}
				if strings.Contains(string(body), "Secret-Subject") {
					_, _ = io.WriteString(w, `{"choices":[{"finish_reason":"`+reason+`","message":{"content":"partial"}}]}`)
					return
				}
				_, _ = io.WriteString(w, `{"choices":[{"finish_reason":"stop","message":{"content":"{\"category\":\"info\",\"summary\":\"Short\",\"action\":\"none\",\"folder\":0}"}}]}`)
			}))
			defer server.Close()
			e, c, _, message := replyEnv(t, options{policy: &config.AI{BaseURL: server.URL + "/v1", Model: "demo", ReasoningEffort: "low"}})
			var state gen.ModelState
			c.call("GET", "/v1/me/model", nil, 200, &state)
			c.call("PUT", "/v1/me/model/approval", gen.ModelApproval{Selection: *state.Effective}, 200, nil)
			e.deliver("other", "Report", "Example", "Auto-Submitted: auto-generated")
			e.sync()
			e.sync()
			if e.count("SELECT count(*) FROM messages WHERE state='failed' AND attempts=2 AND provider_errors=0") != 1 || e.count("SELECT count(*) FROM messages WHERE state='summarized'") != 1 {
				t.Error("expected one failed mail after two attempts and one summary")
			}
			c.refused("POST", proposals(message), map[string]any{}, 502, gen.ProblemCodeModelUnusable)
		})
	}
}

func TestDisableBeforeCutoffRetry(t *testing.T) {
	t.Parallel()
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		_, _ = io.WriteString(w, `{"choices":[{"finish_reason":"length","message":{"content":"partial"}}],"usage":{"prompt_tokens":15,"completion_tokens":8}}`)
	}))
	defer server.Close()
	limit := int64(100000)
	e := newEnv(t, options{policy: &config.AI{BaseURL: server.URL + "/v1", Model: "demo", DailyTokens: &limit}})
	c := e.signIn(ada)
	var me gen.Me
	var state gen.ModelState
	c.call("GET", "/v1/me", nil, 200, &me)
	c.call("GET", "/v1/me/model", nil, 200, &state)
	c.call("PUT", "/v1/me/model/approval", gen.ModelApproval{Selection: *state.Effective}, 200, nil)
	ticket, ok := e.worker.Triage.Prepare(t.Context(), me.Id)
	if !ok {
		t.Fatal("missing permission")
	}
	_, err := e.worker.Triage.AskWithCutoffs(t.Context(), triage.Mail{Ticket: ticket}, func() {
		c.call("DELETE", "/v1/me/model/approval", nil, 200, nil)
	})
	if !triage.Denied(err) || calls.Load() != 1 || e.count("SELECT count(*) FROM ai_reservations WHERE input_tokens=15") != 1 {
		t.Fatal("expected one settled call and no retry after disable")
	}
}

func TestModelEntryLengths(t *testing.T) {
	t.Parallel()
	const path = "/v1/me/model"
	const prefix = "https://example.org/"
	key := strings.Repeat("k", 8192)
	entry := gen.ModelEntry{Protocol: "openai", Endpoint: prefix + strings.Repeat("p", 2048-len(prefix)), Name: strings.Repeat("ü", 200), Key: &key}
	e := newEnv(t, options{policy: &config.AI{AllowOwn: true}})
	c := e.signIn(ada)
	var saved gen.ModelState
	c.call("PUT", path, entry, 200, &saved)
	// Retaining and replacing together fails before any network call.
	entry.Retain = true
	var probe gen.ModelState
	c.call("POST", path+"/test", gen.ModelTest{Entry: &entry}, 200, &probe)
	if probe.Diagnostic == nil || *probe.Diagnostic != "invalidAddress" {
		t.Fatal("missing credential diagnostic")
	}
	entry.Retain = false
	longKey := key + "k"
	for _, field := range []string{"name", "endpoint", "key"} {
		bad := entry
		switch field {
		case "name":
			bad.Name += "ü"
		case "endpoint":
			bad.Endpoint += "p"
		case "key":
			bad.Key = &longKey
		}
		c.refused("PUT", path, bad, 400, gen.ProblemCodeInvalidRequest)
		bad.Retain = true
		c.refused("POST", path+"/test", gen.ModelTest{Entry: &bad}, 400, gen.ProblemCodeInvalidRequest)
	}
	var current gen.ModelState
	c.call("GET", path, nil, 200, &current)
	if current.Own == nil || current.Own.Id != saved.Own.Id {
		t.Fatal("saved model changed")
	}
}
