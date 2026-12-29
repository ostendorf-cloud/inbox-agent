// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/rules"
	"github.com/ostendorf-cloud/inbox-agent/internal/worker"
)

// ownAction checks the kind and folder of an action a person chose.
func ownAction(kind gen.ActionKind, folder *string) (*string, error) {
	switch kind {
	case gen.ActionKindArchive, gen.ActionKindMarkRead:
		if folder != nil && *folder != "" {
			return nil, invalid("Only move takes a folder.")
		}
		return nil, nil
	case gen.ActionKindMove:
		if folder == nil || *folder == "" || len([]rune(*folder)) > 500 || strings.EqualFold(*folder, "INBOX") {
			return nil, invalid("Move needs a folder.")
		}
		return folder, nil
	}
	return nil, invalid("The action is not one of the list.")
}

// abilities are what a mailbox can carry out.
func abilities(box sqlcgen.Mailbox) rules.Mailbox {
	return rules.Mailbox{Move: box.MoveSupported, Archive: box.ArchiveFolder != nil}
}

// possible says why the mailbox cannot carry out an action, or nothing.
func possible(kind string, box sqlcgen.Mailbox) gen.ResultResult {
	return gen.ResultResult(rules.Missing(kind, abilities(box)))
}

type archiveCheck struct {
	live    map[uuid.UUID]filing
	sorting []rules.Rule
}

func (a *api) checkArchives(ctx context.Context, ids []uuid.UUID, proposals, requested bool) (archiveCheck, error) {
	var check archiveCheck
	if !requested {
		return check, nil
	}
	var boxes []uuid.UUID
	err := a.tx(ctx, func(q *sqlcgen.Queries) error {
		var err error
		boxes, err = q.ArchiveMailboxes(ctx, sqlcgen.ArchiveMailboxesParams{UserID: a.user(ctx), Ids: ids, Proposals: proposals})
		if err == nil && len(boxes) > 0 {
			check.sorting, err = worker.LoadRules(ctx, q, a.user(ctx))
		}
		return err
	})
	if err != nil {
		return check, err
	}
	check.live = make(map[uuid.UUID]filing)
	for _, id := range boxes {
		f, err := a.filing(ctx, id)
		if err != nil {
			return check, err
		}
		check.live[id] = f
	}
	return check, nil
}

func (check archiveCheck) snapshot(kind string, m sqlcgen.GetMessageRow, expected *gen.ExpectedArchive) (*string, bool) {
	if expected == nil {
		return nil, true
	}
	if kind != rules.Archive || m.ArchiveFolder == nil {
		return nil, false
	}
	if m.SortByService {
		done := destination(check.sorting, m, check.live[m.MailboxID])
		if !done.Available || expected.Folder != done.Folder || expected.Create != *done.Create {
			return nil, false
		}
		return &done.Folder, true
	}
	if expected.Create || expected.Folder != *m.ArchiveFolder {
		return nil, false
	}
	return m.ArchiveFolder, true
}

func previewAt(previews *[]gen.ExpectedArchive, index int) *gen.ExpectedArchive {
	if previews == nil {
		return nil
	}
	return &(*previews)[index]
}

// choose confirms an action of the person for one message. It returns the action or the reason why
// there is none.
func (a *api) choose(ctx context.Context, q *sqlcgen.Queries, messageID uuid.UUID, kind string, folder *string, expected *gen.ExpectedArchive, check archiveCheck) (uuid.UUID, gen.ResultResult, error) {
	user := a.user(ctx)
	m, err := q.GetMessage(ctx, sqlcgen.GetMessageParams{UserID: user, ID: messageID})
	if db.IsNoRows(err) {
		return uuid.Nil, gen.ResultResultNotFound, nil
	}
	if err != nil {
		return uuid.Nil, "", err
	}
	if !m.InInbox {
		return uuid.Nil, gen.ResultResultNotOpen, nil
	}
	box, err := q.GetMailbox(ctx, sqlcgen.GetMailboxParams{UserID: user, ID: m.MailboxID})
	if err != nil {
		return uuid.Nil, "", err
	}
	if reason := possible(kind, box); reason != "" {
		return uuid.Nil, reason, nil
	}
	snapshot, ok := check.snapshot(kind, m, expected)
	if !ok {
		return uuid.Nil, gen.ResultResultDestinationChanged, nil
	}
	now := a.s.Now()
	if err := q.DismissOpenProposal(ctx, sqlcgen.DismissOpenProposalParams{UserID: user, MessageID: m.ID, Now: &now}); err != nil {
		return uuid.Nil, "", err
	}
	id := uuid.Must(uuid.NewV7())
	n, err := q.InsertAction(ctx, sqlcgen.InsertActionParams{
		ID: id, UserID: user, MessageID: m.ID, Kind: kind, TargetFolder: folder, ProposedBy: "person",
		State: "confirmed", MovedTo: snapshot, ServiceRoute: snapshot != nil && m.SortByService, CreateFolder: expected != nil && expected.Create, DecidedAt: &now, CreatedAt: now,
	})
	if err != nil {
		return uuid.Nil, "", err
	}
	if n == 0 {
		return uuid.Nil, gen.ResultResultActionOpen, nil
	}
	if err := q.EndEmptyHolds(ctx, user); err != nil {
		return uuid.Nil, "", err
	}
	return id, gen.ResultResultConfirmed, nil
}

// CreateAction implements gen.StrictServerInterface.
func (a *api) CreateAction(ctx context.Context, r gen.CreateActionRequestObject) (gen.CreateActionResponseObject, error) {
	folder, err := ownAction(r.Body.Kind, r.Body.TargetFolder)
	if err != nil {
		return nil, err
	}
	check, err := a.checkArchives(ctx, []uuid.UUID{r.MessageId}, false, r.Body.ExpectedArchive != nil)
	if err != nil {
		return nil, err
	}
	var id uuid.UUID
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		var result gen.ResultResult
		var err error
		id, result, err = a.choose(ctx, q, r.MessageId, string(r.Body.Kind), folder, r.Body.ExpectedArchive, check)
		if err != nil {
			return err
		}
		switch result {
		case gen.ResultResultConfirmed:
			return nil
		case gen.ResultResultNotFound:
			return errNotFound
		case gen.ResultResultNotOpen:
			return refuse(http.StatusConflict, gen.ProblemCodeMessageGone, "The mail is no longer in the inbox")
		case gen.ResultResultMoveNotSupported:
			return refuse(http.StatusConflict, gen.ProblemCodeMoveNotSupported, "The server cannot move mail")
		case gen.ResultResultArchiveUnknown:
			return refuse(http.StatusConflict, gen.ProblemCodeArchiveUnknown, "Choose an archive folder first")
		case gen.ResultResultMailboxUnavailable:
			return refuse(http.StatusBadGateway, gen.ProblemCodeMailboxUnavailable, "The mail server did not answer")
		case gen.ResultResultSignInFailed:
			return refuse(http.StatusUnprocessableEntity, gen.ProblemCodeSignInFailed, "The mail server refused the sign-in")
		case gen.ResultResultDestinationChanged:
			return refuse(http.StatusConflict, gen.ProblemCodeDestinationChanged, "The archive destination changed")
		case gen.ResultResultFolderUnavailable, gen.ResultResultActionOpen, gen.ResultResultDismissed, gen.ResultResultUndoRequested:
		}
		return refuse(http.StatusConflict, gen.ProblemCodeActionOpen, "An action of this mail is not done yet")
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return gen.CreateAction201JSONResponse{
		Id: id, Kind: r.Body.Kind, TargetFolder: folder, ProposedBy: gen.ActionProposedByPerson, State: gen.ActionStateConfirmed,
	}, nil
}

func idsOK(n int) error {
	if n < 1 || n > 100 {
		return invalid("Send 1 to 100 ids.")
	}
	return nil
}

// CreateActions implements gen.StrictServerInterface.
func (a *api) CreateActions(ctx context.Context, r gen.CreateActionsRequestObject) (gen.CreateActionsResponseObject, error) {
	if previews := r.Body.ExpectedArchives; previews != nil && (len(*previews) != len(r.Body.MessageIds) || r.Body.Done != nil || r.Body.Kind != gen.ActionKindArchive) {
		return nil, invalid("Send one preview per archived message.")
	}
	if r.Body.Done != nil {
		return a.finishMail(ctx, r.Body)
	}
	folder, err := ownAction(r.Body.Kind, r.Body.TargetFolder)
	if err != nil {
		return nil, err
	}
	if err := idsOK(len(r.Body.MessageIds)); err != nil {
		return nil, err
	}
	check, err := a.checkArchives(ctx, r.Body.MessageIds, false, r.Body.ExpectedArchives != nil)
	if err != nil {
		return nil, err
	}
	out := gen.CreateActions200JSONResponse{Items: []gen.Result{}}
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		for i, id := range r.Body.MessageIds {
			_, result, err := a.choose(ctx, q, id, string(r.Body.Kind), folder, previewAt(r.Body.ExpectedArchives, i), check)
			if err != nil {
				return err
			}
			out.Items = append(out.Items, gen.Result{Id: id, Result: result})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return out, nil
}

// decide confirms or dismisses one proposal.
func (a *api) decide(ctx context.Context, q *sqlcgen.Queries, id uuid.UUID, confirm bool, expected *gen.ExpectedArchive, check archiveCheck) (gen.ResultResult, error) {
	user := a.user(ctx)
	action, err := q.GetAction(ctx, sqlcgen.GetActionParams{UserID: user, ID: id})
	if db.IsNoRows(err) {
		return gen.ResultResultNotFound, nil
	}
	if err != nil {
		return "", err
	}
	if action.State != "proposed" {
		return gen.ResultResultNotOpen, nil
	}
	now := a.s.Now()
	var n int64
	result := gen.ResultResultDismissed
	if confirm {
		m, err := q.GetMessage(ctx, sqlcgen.GetMessageParams{UserID: user, ID: action.MessageID})
		if err != nil {
			return "", err
		}
		box, err := q.GetMailbox(ctx, sqlcgen.GetMailboxParams{UserID: user, ID: m.MailboxID})
		if err != nil {
			return "", err
		}
		if reason := possible(action.Kind, box); reason != "" {
			return reason, nil
		}
		snapshot, ok := check.snapshot(action.Kind, m, expected)
		if !ok {
			return gen.ResultResultDestinationChanged, nil
		}
		result = gen.ResultResultConfirmed
		n, err = q.ConfirmAction(ctx, sqlcgen.ConfirmActionParams{MovedTo: snapshot, ServiceRoute: snapshot != nil && m.SortByService, CreateFolder: expected != nil && expected.Create, UserID: user, ID: id, Now: &now})
		if err != nil {
			return "", err
		}
	} else {
		n, err = q.DismissAction(ctx, sqlcgen.DismissActionParams{UserID: user, ID: id, Now: &now})
		if err != nil {
			return "", err
		}
	}
	if n == 0 {
		return gen.ResultResultNotOpen, nil
	}
	return result, nil
}

func (a *api) decideAll(ctx context.Context, ids []uuid.UUID, confirm bool, previews *[]gen.ExpectedArchive) ([]gen.Result, error) {
	if err := idsOK(len(ids)); err != nil {
		return nil, err
	}
	if previews != nil && (!confirm || len(*previews) != len(ids)) {
		return nil, invalid("Send one preview per archive proposal.")
	}
	check, err := a.checkArchives(ctx, ids, true, previews != nil)
	if err != nil {
		return nil, err
	}
	results := []gen.Result{}
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		for i, id := range ids {
			result, err := a.decide(ctx, q, id, confirm, previewAt(previews, i), check)
			if err != nil {
				return err
			}
			results = append(results, gen.Result{Id: id, Result: result})
		}
		return q.EndEmptyHolds(ctx, a.user(ctx))
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return results, nil
}

// ConfirmActions implements gen.StrictServerInterface.
func (a *api) ConfirmActions(ctx context.Context, r gen.ConfirmActionsRequestObject) (gen.ConfirmActionsResponseObject, error) {
	results, err := a.decideAll(ctx, r.Body.Ids, true, r.Body.ExpectedArchives)
	if err != nil {
		return nil, err
	}
	return gen.ConfirmActions200JSONResponse{Items: results}, nil
}

// DismissActions implements gen.StrictServerInterface.
func (a *api) DismissActions(ctx context.Context, r gen.DismissActionsRequestObject) (gen.DismissActionsResponseObject, error) {
	results, err := a.decideAll(ctx, r.Body.Ids, false, r.Body.ExpectedArchives)
	if err != nil {
		return nil, err
	}
	return gen.DismissActions200JSONResponse{Items: results}, nil
}

// UndoActions implements gen.StrictServerInterface.
func (a *api) UndoActions(ctx context.Context, r gen.UndoActionsRequestObject) (gen.UndoActionsResponseObject, error) {
	if err := idsOK(len(r.Body.Ids)); err != nil {
		return nil, err
	}
	user := a.user(ctx)
	out := gen.UndoActions200JSONResponse{Items: []gen.Result{}}
	if err := a.tx(ctx, func(q *sqlcgen.Queries) error {
		for _, id := range r.Body.Ids {
			result := gen.ResultResultUndoRequested
			n, err := q.RequestUndo(ctx, sqlcgen.RequestUndoParams{UserID: user, ID: id, Now: a.s.Now()})
			if err != nil {
				return err
			}
			if n == 0 {
				result = gen.ResultResultNotOpen
				if _, err := q.GetAction(ctx, sqlcgen.GetActionParams{UserID: user, ID: id}); db.IsNoRows(err) {
					result = gen.ResultResultNotFound
				} else if err != nil {
					return err
				}
			}
			out.Items = append(out.Items, gen.Result{Id: id, Result: result})
		}
		return nil
	}); err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return out, nil
}
