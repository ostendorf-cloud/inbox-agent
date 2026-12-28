// SPDX-License-Identifier: Elastic-2.0

package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
)

func TestHas(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		text, word string
		want       bool
	}{
		{text: "Ich schaue sie mir heute an.", word: "Sie"},
		{text: "Ich schreibe ihnen morgen.", word: "Ihnen"},
		{text: "Kommen Sie gern.", word: "Sie", want: true},
		{text: "Du fehlst.", word: "du"},
		{text: "Du fehlst.", word: "Du", want: true},
		{text: "Leider nicht.", word: "leider", want: true},
		{text: "Am Dienstagabend.", word: "Dienstag"},
		{text: "Die Nummer ist [...].", word: "[...]", want: true},
	} {
		if got := has(tc.text, tc.word); got != tc.want {
			t.Errorf("has(%q, %q) = %t", tc.text, tc.word, got)
		}
	}
}

func TestSummaries(t *testing.T) {
	t.Chdir("../..")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Effort string `json:"reasoning_effort"`
			Tokens int    `json:"max_completion_tokens"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Effort != "low" {
			t.Error("wrong effort")
		}
		reason := "length"
		if req.Tokens == 1600 {
			reason = "stop"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": reason, "message": map[string]string{"content": `{"category":"needs_you","summary":"Confirm your seat.","action":"none","folder":0}`}}}})
	}))
	defer server.Close()
	var out bytes.Buffer
	model, err := triage.ForCheck(config.AI{BaseURL: server.URL, Model: "test", ReasoningEffort: "low"})
	if err != nil {
		t.Fatal(err)
	}
	if err := summaries(t.Context(), model, &out); err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"summary cut off", "category:", "time:"} {
		if strings.Count(out.String(), field) != 21 {
			t.Errorf("want 21 occurrences of %q", field)
		}
	}
	if !strings.Contains(out.String(), "21-confirm.eml") || !strings.Contains(out.String(), "needs_you (expected needs_you)") {
		t.Error("missing workshop request")
	}
}
