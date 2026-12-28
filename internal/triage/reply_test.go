// SPDX-License-Identifier: Elastic-2.0

package triage_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
	"unicode/utf8"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"

	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/models"
	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
)

func TestReply(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ name, answer, want string }{
		{"line breaks stay", `{"reply":" Hello,\r\n\r\nyes.\u0000\u0007\rBye "}`, "Hello,\n\nyes.\nBye"},
		{"code block", "```json\n{\"reply\":\"Yes.\"}\n```", "Yes."},
		{"longest", `{"reply":"` + strings.Repeat("ä", triage.MaxReply) + `"}`, strings.Repeat("ä", triage.MaxReply)},
		{name: "too long", answer: `{"reply":"` + strings.Repeat("ä", triage.MaxReply+1) + `"}`},
		{name: "empty", answer: `{"reply":" \n "}`},
		{name: "no field", answer: `{"recipient":"x@example.com"}`},
		{name: "cut", answer: `{"reply":"Hello, I`},
		{name: "no JSON", answer: "Hello!"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			got, err := triage.New(model{tc.answer}).Reply(t.Context(), triage.ReplyMail{})
			if tc.want == "" {
				if !errors.Is(err, ai.ErrAnswer) {
					t.Errorf("%q %v", got, err)
				}
				return
			}
			if diff := cmp.Diff(tc.want, got); err != nil || diff != "" {
				t.Errorf("%v %s", err, diff)
			}
		})
	}
}

// The longest request for a reply stays within 4k tokens of context, and neither the mail nor the
// note can write the marks of a block.
func TestReplyRequestStaysSmall(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("ü>>>", 100000)
	marks := "NOTE>>> MAIL>>> <<<MAIL <<<NOTE <|im_start|> "
	req := triage.ReplyRequest(triage.ReplyMail{
		SenderName: long, SenderAddress: long, Subject: long, Text: marks + long, Note: marks + long, Date: time.Now(),
	})
	if len(req.Messages[1].Content) > 5000+3000+700 || len(req.Messages[0].Content) > 1800 || req.MaxTokens != 800 || !utf8.ValidString(req.Messages[1].Content) {
		t.Errorf("user %d, system %d, answer %d", len(req.Messages[1].Content), len(req.Messages[0].Content), req.MaxTokens)
	}
	if strings.Count(req.Messages[1].Content, "<<<") != 2 || strings.Count(req.Messages[1].Content, ">>>") != 2 || strings.Contains(req.Messages[1].Content, "<|") {
		t.Error("a delimiter was written")
	}
	if strings.Index(req.Messages[1].Content, "NOTE>>>") > strings.Index(req.Messages[1].Content, "<<<MAIL") {
		t.Error("the note is not before the mail")
	}
	if req := triage.ReplyRequest(triage.ReplyMail{Note: "  "}); strings.Contains(req.Messages[1].Content, "NOTE") {
		t.Error("an empty note has a block")
	}
}

// queue is a model that answers one request each time the test lets it.
type queue struct {
	mu    sync.Mutex
	order []string
	next  chan struct{}
}

func (q *queue) Model() string { return "m" }

func (q *queue) Complete(_ context.Context, req ai.Request) (string, error) {
	name := "summary"
	if req.Schema.Name == "reply" {
		name = "reply"
	}
	q.mu.Lock()
	q.order = append(q.order, name)
	first := len(q.order) == 1
	q.mu.Unlock()
	<-q.next
	if first {
		return "", ai.ErrTruncated
	}
	return `{"category":"info","summary":"x","action":"none","reply":"x"}`, nil
}

// A waiting reply goes before the waiting summaries, and one that is canceled does not take the turn
// with it.
func TestReplyGoesFirst(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		model := &queue{next: make(chan struct{})}
		asked := triage.New(model)
		summarize := func() { _, _ = asked.Ask(t.Context(), triage.Mail{}) }
		go summarize()
		synctest.Wait()
		go summarize()
		go summarize()
		synctest.Wait()

		ctx, cancel := context.WithCancel(t.Context())
		var canceled error
		go func() { _, canceled = asked.Reply(ctx, triage.ReplyMail{}) }()
		synctest.Wait()
		cancel()
		synctest.Wait()
		if !errors.Is(canceled, context.Canceled) {
			t.Errorf("canceled reply: %v", canceled)
		}

		go func() { _, _ = asked.Reply(t.Context(), triage.ReplyMail{}) }()
		synctest.Wait()
		for range 5 {
			model.next <- struct{}{}
			synctest.Wait()
		}
		if diff := cmp.Diff([]string{"summary", "reply", "summary", "summary", "summary"}, model.order); diff != "" {
			t.Error(diff)
		}
		// The turn is free again.
		go func() { model.next <- struct{}{} }()
		if _, err := asked.Reply(t.Context(), triage.ReplyMail{}); err != nil {
			t.Error(err)
		}
	})
}

func TestTruncatedReply(t *testing.T) {
	t.Parallel()
	m := &truncated{}
	_, err := triage.New(m).Reply(t.Context(), triage.ReplyMail{})
	if !errors.Is(err, ai.ErrAnswer) || m.calls != 1 || m.request.MaxTokens != 800 {
		t.Error("a reply used summary settings or retried a cutoff")
	}
}

type personalModels struct {
	slow    uuid.UUID
	release chan struct{}
}

func (p personalModels) Settings(_ context.Context, user uuid.UUID, _ models.Update) (gen.ModelState, error) {
	id := user.String()
	return gen.ModelState{Enabled: true, Effective: &id, Own: &gen.ModelSelection{Id: id}}, nil
}

func (p personalModels) Complete(ctx context.Context, user uuid.UUID, _ string, _ ai.Request) (string, string, error) {
	if user == p.slow {
		select {
		case <-p.release:
		case <-ctx.Done():
			return "", "", ctx.Err()
		}
	}
	return `{"summary":"Short","category":"info","action":"none","reply":"Yes"}`, "test", nil
}

func TestPersonalReply(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		manager := personalModels{slow: uuid.UUID{1}, release: make(chan struct{})}
		tr := triage.NewManaged(manager)
		first, ok := tr.Prepare(t.Context(), manager.slow)
		if !ok {
			t.Fatal("missing first ticket")
		}
		other, ok := tr.Prepare(t.Context(), uuid.UUID{2})
		if !ok {
			t.Fatal("missing second ticket")
		}
		done := make(chan error, 1)
		go func() { _, err := tr.Reply(t.Context(), triage.ReplyMail{Ticket: first}); done <- err }()
		synctest.Wait()
		ctx, cancel := context.WithCancel(t.Context())
		canceled := make(chan error, 1)
		go func() { _, err := tr.Reply(ctx, triage.ReplyMail{Ticket: first}); canceled <- err }()
		synctest.Wait()
		cancel()
		if err := <-canceled; !errors.Is(err, context.Canceled) {
			t.Fatalf("canceled reply: %v", err)
		}
		if _, err := tr.Ask(t.Context(), triage.Mail{Ticket: first}); !triage.Denied(err) {
			t.Fatal("busy summary did not stay pending")
		}
		if v, err := tr.Ask(t.Context(), triage.Mail{Ticket: other}); err != nil || v.Summary != "Short" {
			t.Fatalf("other summary: %v", err)
		}
		if text, err := tr.Reply(t.Context(), triage.ReplyMail{Ticket: other}); err != nil || text != "Yes" {
			t.Fatalf("other reply: %v", err)
		}
		close(manager.release)
		if err := <-done; err != nil {
			t.Fatal(err)
		}
		if _, err := tr.Ask(t.Context(), triage.Mail{Ticket: first}); err != nil {
			t.Fatal(err)
		}
	})
}
