// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
)

// stream opens the event stream of a person and returns its lines.
func (c *browser) stream(ctx context.Context, url string) <-chan string {
	c.e.t.Helper()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, url+"/v1/events", nil)
	if err != nil {
		c.e.t.Fatal(err)
	}
	r.Host = "app.example.com"
	for _, cookie := range c.cookies {
		r.AddCookie(cookie)
	}
	answer, err := http.DefaultClient.Do(r)
	if err != nil || answer.StatusCode != http.StatusOK {
		c.e.t.Fatal(answer, err)
	}
	c.e.t.Cleanup(func() { _ = answer.Body.Close() })
	lines := make(chan string, 1000)
	go func() {
		defer close(lines)
		for s := bufio.NewScanner(answer.Body); s.Scan(); {
			if text := s.Text(); strings.HasPrefix(text, "event: ") {
				lines <- strings.TrimPrefix(text, "event: ")
			}
		}
	}()
	return lines
}

func TestEventStream(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	first, second := e.signIn(ada), e.signIn(grace)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()

	// A subscriber from before the bus runs hears when it listens.
	listening := e.bus.Subscribe(ctx, uuid.New())
	stopped := make(chan struct{})
	busContext, stop := context.WithCancel(ctx)
	go func() {
		defer close(stopped)
		e.bus.Run(busContext)
	}()
	t.Cleanup(func() {
		stop()
		<-stopped
	})
	<-listening
	<-listening

	server := httptest.NewServer(e.handler)
	t.Cleanup(server.Close)
	mine, theirs := first.stream(ctx, server.URL), second.stream(ctx, server.URL)

	person := func(email string) uuid.UUID {
		var id uuid.UUID
		if err := e.admin.QueryRow(ctx, "SELECT id FROM users WHERE email = $1", email).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	publish := func(id uuid.UUID, topic events.Topic) {
		if err := events.Publish(ctx, sqlcgen.New(e.app), id, topic); err != nil {
			t.Fatal(err)
		}
	}
	next := func(lines <-chan string) string {
		select {
		case line := <-lines:
			return line
		case <-ctx.Done():
			t.Fatal("no event")
			return ""
		}
	}
	a, g := person(ada), person(grace)
	publish(a, events.Messages)
	publish(g, events.Mailboxes)
	publish(a, events.Messages)
	// Announcements keep their order, so an event of the other person would show here.
	if got := []string{next(mine), next(mine)}; got[0] != "messages" || got[1] != "messages" {
		t.Errorf("first person: %v", got)
	}
	if got := next(theirs); got != "mailboxes" {
		t.Errorf("second person: %v", got)
	}

	// The first person leaves the allow list: the stream ends, the other one stays.
	if _, err := e.admin.Exec(ctx, "UPDATE accounts_go.accounts SET email = 'gone@example.com', email_key = 'gone@example.com' WHERE id = $1", a); err != nil {
		t.Fatal(err)
	}
	select {
	case line, open := <-mine:
		if open {
			t.Errorf("after leaving the list: %s", line)
		}
	case <-ctx.Done():
		t.Fatal("the stream goes on")
	}
	publish(g, events.Messages)
	if got := next(theirs); got != "messages" {
		t.Errorf("second person: %v", got)
	}

	// The end of the bus ends the streams.
	stop()
	if got := next(theirs); got != "" {
		t.Errorf("after the end of the bus: %v", got)
	}
}

func TestSummaryEvents(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	c := e.signIn(ada)
	e.model.set(false, "invalid")
	e.deliver("1", "One", "Text")
	c.connectMailbox()
	e.drain()
	path := "/v1/messages/" + c.messages()["One"].Id.String() + "/retry-summary"
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	conn, err := e.admin.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	if _, err := conn.Exec(ctx, "LISTEN inbox_agent_events"); err != nil {
		t.Fatal(err)
	}
	expectMessages := func() {
		t.Helper()
		for {
			n, err := conn.Conn().WaitForNotification(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if strings.HasSuffix(n.Payload, " messages") {
				return
			}
		}
	}
	c.call(http.MethodPost, path, nil, http.StatusAccepted, nil)
	expectMessages()
	e.drain()
	expectMessages()
	if c.messages()["One"].State != gen.MessageStateFailed {
		t.Error("missing failure")
	}
}
