// SPDX-License-Identifier: Elastic-2.0

package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailstub"
	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
)

func TestDeliverAddsANewMailEachTime(t *testing.T) {
	t.Parallel()
	server, err := mailstub.Start(mailstub.Options{Username: "user@example.com", Password: "mail-stub-password"}) //nolint:gosec // Made up.
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /deliver", deliver(server))
	running := httptest.NewServer(mux)
	defer running.Close()
	for i := 1; i <= 2; i++ {
		if err := ask(running.Listener.Addr().String(), http.MethodPost, "/deliver"); err != nil {
			t.Fatal(err)
		}
		if n := server.Count(mailstub.Inbox); n != i {
			t.Fatalf("%d mails after %d calls", n, i)
		}
	}
	if err := ask(running.Listener.Addr().String(), http.MethodPost, "/elsewhere"); err == nil {
		t.Error("a refused call is no error")
	}
}

func TestCutoffs(t *testing.T) {
	t.Parallel()
	server := httptest.NewServer(http.HandlerFunc(complete))
	defer server.Close()
	model, err := triage.ForCheck(config.AI{BaseURL: server.URL, Model: "stub", ReasoningEffort: "none"})
	if err != nil {
		t.Fatal(err)
	}
	for subject, want := range map[string]int{"Normal": 0, "[retry]": 1, "[cut off]": 2} {
		calls := 0
		_, err := model.AskWithCutoffs(t.Context(), triage.Mail{Subject: subject}, func() { calls++ })
		if calls != want || (want == 2 && !errors.Is(err, ai.ErrTruncated)) || (want < 2 && err != nil) {
			t.Errorf("%s: %d cutoffs, %v", subject, calls, err)
		}
	}
}
