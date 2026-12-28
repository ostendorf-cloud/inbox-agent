// SPDX-License-Identifier: Elastic-2.0

package triage

import (
	"context"
	"errors"

	"github.com/google/uuid"
	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/models"
)

// Ticket binds a queued request to the selection before reading the mail.
type Ticket struct {
	user      uuid.UUID
	selection string
}

// NewManaged uses personal approval for every mail request.
func NewManaged(m *models.Manager) *Triage {
	t := New(nil)
	t.Manager = m
	return t
}

// Prepare checks permission before fetching text.
func (t *Triage) Prepare(ctx context.Context, user uuid.UUID) (Ticket, bool) {
	ticket, err := t.PrepareReply(ctx, user)
	return ticket, err == nil
}

// PrepareReply distinguishes a depleted allowance from missing approval.
func (t *Triage) PrepareReply(ctx context.Context, user uuid.UUID) (Ticket, error) {
	if t == nil {
		return Ticket{}, ai.ErrNoModel
	}
	if t.Manager == nil {
		return Ticket{}, nil
	}
	state, err := t.Manager.Settings(ctx, user, models.Update{})
	if err != nil {
		return Ticket{}, err
	}
	if !state.Enabled {
		return Ticket{}, models.ErrDisabled
	}
	if state.Exhausted {
		return Ticket{}, ai.ErrOperatorLimit
	}
	return Ticket{user, *state.Effective}, nil
}

// Denied reports calls that should remain pending.
func Denied(err error) bool {
	return errors.Is(err, models.ErrDisabled) || errors.Is(err, ai.ErrOperatorDenied) || errors.Is(err, ai.ErrOperatorLimit) || errors.Is(err, ai.ErrAccounting)
}

func request(system, user string, maxTokens int, name string, fields map[string]string) ai.Request {
	return ai.Request{Messages: []ai.Message{{Role: "system", Content: system}, {Role: "user", Content: user}}, MaxTokens: maxTokens, Schema: &ai.Schema{Name: name, Fields: fields}}
}

func (t *Triage) complete(ctx context.Context, ticket Ticket, r ai.Request) (string, string, error) {
	var text, name string
	var err error
	if t.Manager != nil {
		text, name, err = t.Manager.Complete(ctx, ticket.user, ticket.selection, r)
	} else {
		text, err = t.model.Complete(ctx, r)
		name = t.model.Model()
	}
	// A provider that stopped or refused an answer still responded.
	if errors.Is(err, ai.ErrTruncated) || errors.Is(err, ai.ErrRefused) {
		err = errors.Join(ai.ErrAnswer, err)
	}
	return text, name, err
}

type checkModel struct {
	service, summary *ai.Service
	name             string
}

func (c checkModel) Model() string { return c.name }
func (c checkModel) Complete(ctx context.Context, r ai.Request) (string, error) {
	svc := c.service
	if r.Schema.Name == "summary" {
		svc = c.summary
	}
	out, err := svc.Complete(ctx, "model-check", r)
	return out.Answer, err
}

// ForCheck sends only the invented examples of the model-check command.
func ForCheck(c config.AI) (*Triage, error) {
	svc, err := ai.New(models.Operator(c), nil, ai.Secret{})
	if err != nil {
		return nil, err
	}
	cfg := models.Operator(c)
	cfg.OperatorReasoningEffort = c.ReasoningEffort
	summary, err := ai.New(cfg, nil, ai.Secret{})
	if err != nil {
		return nil, err
	}
	return New(checkModel{svc, summary, c.Model}), nil
}
