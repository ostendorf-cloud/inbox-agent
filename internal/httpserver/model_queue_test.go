// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
)

type slowPersonal struct {
	triage.Manager
	user             uuid.UUID
	started, release chan struct{}
}

func (m *slowPersonal) Complete(ctx context.Context, user uuid.UUID, _ string, r ai.Request) (string, string, error) {
	if user == m.user {
		select {
		case m.started <- struct{}{}:
		default:
			return "", "", ai.ErrProvider
		}
		select {
		case <-m.release:
		case <-ctx.Done():
			return "", "", ctx.Err()
		}
	}
	if r.Schema.Name == "reply" {
		return `{"reply":"Yes"}`, "test", nil
	}
	return `{"summary":"Short","category":"info","action":"none"}`, "test", nil
}

func TestPersonalModelIsolation(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{policy: &config.AI{AllowOwn: true, BaseURL: "http://127.0.0.1:1/v1", Model: "demo"}})
	first, second := e.signIn(ada), e.signIn(grace)
	var me gen.Me
	first.call("GET", "/v1/me", nil, 200, &me)
	tr := e.worker.Triage
	slow := &slowPersonal{Manager: tr.Manager, user: me.Id, started: make(chan struct{}, 1), release: make(chan struct{})}
	tr.Manager = slow

	const path = "/v1/me/model"
	key := "invented"
	var own, shared gen.ModelState
	first.call("PUT", path, gen.ModelEntry{Protocol: "openai", Endpoint: "https://example.org/v1", Name: "personal", Key: &key}, 200, &own)
	first.call("PUT", path+"/approval", gen.ModelApproval{Selection: *own.Effective}, 200, nil)
	second.call("GET", path, nil, 200, &shared)
	second.call("PUT", path+"/approval", gen.ModelApproval{Selection: *shared.Effective}, 200, nil)
	e.deliver("a", "Question", "Example")
	first.connectMailbox()
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { _, err := e.worker.SyncNext(ctx); done <- err }()
	select {
	case <-slow.started:
	case err := <-done:
		t.Fatalf("first sync ended early: %v", err)
	case <-ctx.Done():
		t.Fatal("no personal summary")
	}
	input := mailboxInput(mailPass)
	input["username"] = strings.ToUpper(mailUser)
	first.call("POST", "/v1/mailboxes", input, 201, nil)
	second.connectMailbox()
	for range 2 {
		if busy, err := e.worker.SyncNext(ctx); err != nil || !busy {
			t.Fatalf("mailbox read: %v, %v", busy, err)
		}
	}
	msg := second.messages()["Question"]
	if msg.Summary == nil || *msg.Summary != "Short" {
		t.Fatal("second person did not get a summary")
	}
	var reply gen.ReplyProposal
	second.call("POST", proposals(msg), map[string]any{}, 200, &reply)
	if reply.Text != "Yes" {
		t.Fatal("second person did not get a reply")
	}
	if ctx.Err() != nil || len(slow.started) != 0 {
		t.Fatal("personal calls overlapped or timed out")
	}
	close(slow.release)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
