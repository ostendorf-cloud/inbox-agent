// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"errors"
	"net/http"

	ai "github.com/ostendorf-cloud/ai-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/models"
)

func (a *api) model(ctx context.Context, u models.Update) (gen.ModelState, error) {
	if a.s.Triage == nil || a.s.Triage.Manager == nil {
		return gen.ModelState{}, errNoModel
	}
	state, err := a.s.Triage.Manager.Settings(ctx, a.user(ctx), u)
	switch {
	case err == nil:
		return state, nil
	case errors.Is(err, models.ErrDisabled):
		return state, refuse(http.StatusConflict, gen.ProblemCodeInvalidRequest, "Review the current model first")
	case errors.Is(err, ai.ErrInvalid), errors.Is(err, ai.ErrForbidden):
		return state, errInvalid
	default:
		return gen.ModelState{}, errNoModel
	}
}

// GetModel implements gen.StrictServerInterface.
func (a *api) GetModel(ctx context.Context, _ gen.GetModelRequestObject) (gen.GetModelResponseObject, error) {
	s, err := a.model(ctx, models.Update{})
	if err != nil {
		return nil, err
	}
	return gen.GetModel200JSONResponse(s), nil
}

// SaveModel implements gen.StrictServerInterface.
func (a *api) SaveModel(ctx context.Context, r gen.SaveModelRequestObject) (gen.SaveModelResponseObject, error) {
	s, err := a.model(ctx, models.Update{Save: r.Body})
	if err != nil {
		return nil, err
	}
	return gen.SaveModel200JSONResponse(s), nil
}

// RemoveModel implements gen.StrictServerInterface.
func (a *api) RemoveModel(ctx context.Context, _ gen.RemoveModelRequestObject) (gen.RemoveModelResponseObject, error) {
	s, err := a.model(ctx, models.Update{Remove: true})
	if err != nil {
		return nil, err
	}
	return gen.RemoveModel200JSONResponse(s), nil
}

// DisableModel implements gen.StrictServerInterface.
func (a *api) DisableModel(ctx context.Context, _ gen.DisableModelRequestObject) (gen.DisableModelResponseObject, error) {
	s, err := a.model(ctx, models.Update{Disable: true})
	if err != nil {
		return nil, err
	}
	return gen.DisableModel200JSONResponse(s), nil
}

// ApproveModel implements gen.StrictServerInterface.
func (a *api) ApproveModel(ctx context.Context, r gen.ApproveModelRequestObject) (gen.ApproveModelResponseObject, error) {
	s, err := a.model(ctx, models.Update{Approve: &r.Body.Selection})
	if err != nil {
		return nil, err
	}
	return gen.ApproveModel200JSONResponse(s), nil
}

// TestModel implements gen.StrictServerInterface.
func (a *api) TestModel(ctx context.Context, r gen.TestModelRequestObject) (gen.TestModelResponseObject, error) {
	if ok, _ := a.s.limits.probe.Allow(a.user(ctx).String()); !ok {
		return nil, refuse(http.StatusTooManyRequests, gen.ProblemCodeRateLimited, "Too many tests, wait some minutes")
	}
	s, err := a.model(ctx, models.Update{Test: r.Body})
	if err != nil {
		return nil, err
	}
	return gen.TestModel200JSONResponse(s), nil
}
