// SPDX-License-Identifier: Elastic-2.0

package triage_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
)

func TestCompletion(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ effort, finish, content string }{
		{"", "stop", `{"category":"info","summary":"ok","action":"none","folder":0}`}, {"low", "length", ""}, {"none", "length", "{"}, {"", "length", "{}"},
	} {
		t.Run(tc.effort+tc.finish, func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body map[string]any
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
				}
				effort, ok := body["reasoning_effort"]
				if ok != (tc.effort != "") || ok && effort != tc.effort || body["max_completion_tokens"] != float64(800*calls.Add(1)) {
					t.Error("wrong wire settings")
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": tc.finish, "message": map[string]string{"content": tc.content}}}})
			}))
			defer server.Close()
			model, err := triage.ForCheck(config.AI{BaseURL: server.URL, Model: "test", ReasoningEffort: tc.effort})
			if err != nil {
				t.Fatal(err)
			}
			got, err := model.Ask(t.Context(), triage.Mail{})
			if tc.finish == "length" {
				if calls.Load() != 2 || got.Summary != "" || !errors.Is(err, ai.ErrTruncated) || !errors.Is(err, ai.ErrAnswer) {
					t.Errorf("length: %q %v", got.Summary, err)
				}
			} else if err != nil || calls.Load() != 1 || got.Summary != "ok" {
				t.Errorf("stop: %q %v", got.Summary, err)
			}
		})
	}
}
