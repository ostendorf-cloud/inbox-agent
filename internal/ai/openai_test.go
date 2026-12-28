// SPDX-License-Identifier: Elastic-2.0

package ai_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/ostendorf-cloud/inbox-agent/internal/ai"
)

func TestCompletion(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ effort, finish, content string }{
		{"", "stop", "ok"}, {"low", "length", ""}, {"none", "length", "{"}, {"", "length", "{}"},
	} {
		t.Run(tc.effort+tc.finish, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body map[string]any
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
				}
				effort, ok := body["reasoning_effort"]
				if ok != (tc.effort != "") || ok && effort != tc.effort || body["max_tokens"] != float64(800) {
					t.Error("wrong wire settings")
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": tc.finish, "message": map[string]string{"content": tc.content}}}})
			}))
			defer server.Close()
			got, err := ai.NewOpenAICompatible(server.Client(), server.URL, "test", "").Complete(t.Context(), ai.Request{MaxTokens: 800, ReasoningEffort: tc.effort})
			if tc.finish == "length" {
				if got != "" || !errors.Is(err, ai.ErrTruncated) || !errors.Is(err, ai.ErrAnswer) {
					t.Errorf("length: %q %v", got, err)
				}
			} else if err != nil || got != tc.content {
				t.Errorf("stop: %q %v", got, err)
			}
		})
	}
}
