// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/rules"
	"github.com/ostendorf-cloud/inbox-agent/internal/services"
	"github.com/ostendorf-cloud/inbox-agent/internal/worker"
)

func destination(sorting []rules.Rule, m sqlcgen.GetMessageRow, live filing) *gen.Done {
	f, s := worker.Destination(sorting, m)
	var create bool
	if m.SortByService {
		d, source, err := worker.ArchiveDestination(live.layout, sorting, m)
		f, s, create = d.Folder, source, d.Create
		if err != nil || !live.move {
			f = ""
		}
	}
	out := &gen.Done{
		SortByService: &m.SortByService, Create: &create,
		MoveSupported: &m.MoveSupported, ArchiveFolder: m.ArchiveFolder,
		Folder: f, Source: gen.DoneSource(s),
		Available: m.InInbox && m.MoveSupported && strings.TrimSpace(f) != "" && !strings.EqualFold(f, "INBOX"),
		Warning:   value(m.Category) == "needs_you" && !m.Answered,
	}
	if m.PreferenceID != nil {
		out.Preference = &gen.DonePreference{Id: *m.PreferenceID, Folder: value(m.PreferenceFolder), Enabled: m.PreferenceEnabled != nil && *m.PreferenceEnabled}
	}
	arrival := uuid.Nil
	if key, ok := rules.MailKey(m.ListID, m.SenderAddress); ok {
		if same := rules.WithKey(sorting, m.MailboxID, key); len(same) == 1 {
			arrival = same[0].ID
			out.ArrivalRule = &gen.DoneArrivalRule{Id: same[0].ID, Folder: same[0].Folder, Automatic: same[0].Automatic}
		}
	}
	if other, ok := rules.Mover(sorting, worker.ConditionsOf(m), arrival); ok {
		out.OtherRule = &gen.DoneOtherRule{Id: other.ID, Folder: other.Folder}
	}
	return out
}

type filing struct {
	layout  services.Layout
	folders []mailbox.Folder
	move    bool
	refusal gen.ResultResult
}

func (a *api) filing(ctx context.Context, id uuid.UUID) (filing, error) {
	box, err := a.mailbox(ctx, id)
	if err != nil {
		return filing{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, liveTimeout)
	defer cancel()
	session, err := a.live(ctx, box)
	if err != nil {
		return filing{}, err
	}
	defer session.Close()
	folders, err := session.Folders()
	if err != nil {
		return filing{}, mailError(err)
	}
	var layout services.Layout
	if box.SortByService {
		layout, err = services.Inspect(session, folders, value(box.ArchiveFolder))
		if err != nil {
			return filing{}, mailError(err)
		}
	}
	return filing{folders: folders, move: session.MoveSupported(), layout: layout}, nil
}

// SaveSenderFolders records only choices from this person's completed scan.
func (a *api) SaveSenderFolders(ctx context.Context, r gen.SaveSenderFoldersRequestObject) (gen.SaveSenderFoldersResponseObject, error) {
	if err := idsOK(len(*r.Body)); err != nil {
		return nil, err
	}
	live, err := a.filing(ctx, r.MailboxId)
	if err != nil {
		return nil, err
	}
	user := a.user(ctx)
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		if err := q.LockUser(ctx, user); err != nil {
			return err
		}
		for _, item := range *r.Body {
			if !mailbox.CanFile(live.folders, item.Folder) {
				return refuse(http.StatusConflict, gen.ProblemCodeFolderNotAllowed, "Choose a selectable folder")
			}
			sender, err := q.GetScanSender(ctx, sqlcgen.GetScanSenderParams{UserID: user, ID: item.Id})
			if err != nil {
				return found(err)
			}
			if sender.MailboxID != r.MailboxId {
				return errNotFound
			}
			if _, err := a.remember(ctx, q, r.MailboxId, rules.Key{Kind: rules.KeySender, Value: sender.SenderAddress}, item.Folder); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return gen.SaveSenderFolders204Response{}, nil
}

func (a *api) finishMail(ctx context.Context, b *gen.ActionsCreate) (gen.CreateActionsResponseObject, error) {
	if b.Kind != gen.ActionKindMove || b.TargetFolder != nil || len(*b.Done) != len(b.MessageIds) {
		return nil, invalid("Send one Done choice per message.")
	}
	if err := idsOK(len(b.MessageIds)); err != nil {
		return nil, err
	}
	if err := validTiming(*b.Done); err != nil {
		return nil, err
	}
	user := a.user(ctx)
	// Collect live capabilities once per owned mailbox, before taking any locks.
	boxes, err := db.InUser(ctx, a.s.Pool, user, func(q *sqlcgen.Queries) ([]uuid.UUID, error) {
		return q.DoneMailboxes(ctx, sqlcgen.DoneMailboxesParams{UserID: user, Ids: b.MessageIds})
	})
	if err != nil {
		return nil, err
	}
	live := map[uuid.UUID]filing{}
	for _, id := range boxes {
		info, err := a.filing(ctx, id)
		if err != nil {
			problem, ok := errors.AsType[*problemError](err)
			if !ok || problem.code == gen.ProblemCodeInternal {
				return nil, err
			}
			info.refusal = gen.ResultResultMailboxUnavailable
			if problem.code == gen.ProblemCodeSignInFailed || problem.status == http.StatusConflict && problem.code == gen.ProblemCodeMailboxUnavailable {
				info.refusal = gen.ResultResultSignInFailed
			}
		}
		live[id] = info
	}
	out := gen.CreateActions200JSONResponse{Items: []gen.Result{}}
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		if err := q.LockUser(ctx, user); err != nil {
			return err
		}
		if err := q.LockDone(ctx, sqlcgen.LockDoneParams{UserID: user, Ids: b.MessageIds}); err != nil {
			return err
		}
		sorting, err := worker.LoadRules(ctx, q, user)
		if err != nil {
			return err
		}
		u, err := q.GetUser(ctx, user)
		if err != nil {
			return err
		}
		for i, id := range b.MessageIds {
			item := gen.Result{Id: id, Result: gen.ResultResultNotFound}
			m, err := q.GetMessage(ctx, sqlcgen.GetMessageParams{UserID: user, ID: id})
			if err == nil {
				item.Done = destination(sorting, m, live[m.MailboxID])
				if err := a.queueDone(ctx, q, &item, (*b.Done)[i], live, m, u.MarkReadOnDone); err != nil {
					return err
				}
			} else if !db.IsNoRows(err) {
				return err
			}
			out.Items = append(out.Items, item)
		}
		return q.EndEmptyHolds(ctx, user)
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return out, nil
}

func (a *api) queueDone(ctx context.Context, q *sqlcgen.Queries, item *gen.Result, choice gen.DoneChoice,
	boxes map[uuid.UUID]filing, m sqlcgen.GetMessageRow, markRead bool,
) error {
	user := a.user(ctx)
	live, connected := boxes[m.MailboxID]
	create := item.Done.Create != nil && *item.Done.Create
	override := choice.Override != nil && *choice.Override
	save := choice.Remember != nil && *choice.Remember
	_, known := rules.MailKey(m.ListID, m.SenderAddress)
	switch {
	case !m.InInbox:
		item.Result = gen.ResultResultNotOpen
	case m.ActionState == "confirmed":
		item.Result = gen.ResultResultActionOpen
	case live.refusal != "":
		item.Result = live.refusal
	case !m.MoveSupported || connected && !live.move:
		item.Result = gen.ResultResultMoveNotSupported
	case !override && (choice.Folder != item.Done.Folder || create != (choice.Create != nil && *choice.Create)):
		item.Result = gen.ResultResultDestinationChanged
	case !connected || (!create || override) && !mailbox.CanFile(live.folders, choice.Folder), save && (!override || !known):
		item.Result = gen.ResultResultFolderUnavailable
		if !override {
			item.Done.Available = false
		}
	default:
		now := a.s.Now()
		if err := q.DismissOpenProposal(ctx, sqlcgen.DismissOpenProposalParams{UserID: user, MessageID: m.ID, Now: &now}); err != nil {
			return err
		}
		id := uuid.Must(uuid.NewV7())
		n, err := q.InsertAction(ctx, sqlcgen.InsertActionParams{
			ID: id, UserID: user, MessageID: m.ID, Kind: rules.Move, TargetFolder: &choice.Folder,
			ProposedBy: "person", State: "confirmed", CreatedAt: now, DecidedAt: &now,
			AlsoMarkRead: markRead, IsDoneAction: true, DoneOverride: override, ServiceRoute: m.SortByService && !override, CreateFolder: create && !override,
		})
		if err != nil {
			return err
		}
		if n == 0 {
			item.Result = gen.ResultResultActionOpen
			return nil
		}
		if save {
			saved, err := a.rememberChoice(ctx, q, m, choice)
			if err != nil {
				return err
			}
			item.Saved = &saved
		}
		item.Result = gen.ResultResultConfirmed
		item.ActionId = &id
		return nil
	}
	return nil
}

func (a *api) previewFiling(ctx context.Context, cache map[uuid.UUID]filing, m sqlcgen.GetMessageRow) filing {
	if !m.SortByService || !m.InInbox {
		return filing{}
	}
	if f, ok := cache[m.MailboxID]; ok {
		return f
	}
	f, err := a.filing(ctx, m.MailboxID)
	if err != nil {
		f = filing{refusal: gen.ResultResultMailboxUnavailable}
	}
	cache[m.MailboxID] = f
	return f
}
