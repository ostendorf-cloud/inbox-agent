// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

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
	if initial.Enabled || initial.Effective == nil || state(other).Effective != nil {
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
