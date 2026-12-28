// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/rules"
	"github.com/ostendorf-cloud/inbox-agent/internal/worker"
)

func destination(sorting []rules.Rule, m sqlcgen.GetMessageRow) *gen.Done {
	f, s := worker.Destination(sorting, m)
	return &gen.Done{MoveSupported: &m.MoveSupported, ArchiveFolder: m.ArchiveFolder, Folder: f, Source: gen.DoneSource(s), Available: m.InInbox && m.MoveSupported && strings.TrimSpace(f) != "" && !strings.EqualFold(f, "INBOX"), Warning: value(m.Category) == "needs_you" && !m.Answered}
}

type filing struct {
	folders []mailbox.Folder
	move    bool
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
	return filing{folders, session.MoveSupported()}, nil
}

func remember(ctx context.Context, q *sqlcgen.Queries, user, box uuid.UUID, kind, key, folder string) error {
	return q.SaveDoneFolder(ctx, sqlcgen.SaveDoneFolderParams{ID: uuid.Must(uuid.NewV7()), UserID: user, MailboxID: box, KeyKind: kind, KeyValue: key, Folder: folder})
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
			if err := remember(ctx, q, user, r.MailboxId, "sender", sender.SenderAddress, item.Folder); err != nil {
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
	out := gen.CreateActions200JSONResponse{Items: []gen.Result{}}
	live := map[uuid.UUID]filing{}
	for i, id := range b.MessageIds {
		item := gen.Result{Id: id, Result: gen.ResultResultNotFound}
		m, err := a.message(ctx, id)
		if err != nil && !errors.Is(err, errNotFound) {
			return nil, err
		}
		if err == nil {
			if _, ok := live[m.MailboxID]; !ok {
				info, err := a.filing(ctx, m.MailboxID)
				if err != nil {
					info = filing{move: true}
				}
				live[m.MailboxID] = info
			}
			err = a.tx(ctx, func(q *sqlcgen.Queries) error { return a.queueDone(ctx, q, &item, (*b.Done)[i], live[m.MailboxID]) })
			if err != nil {
				return nil, err
			}
		}
		out.Items = append(out.Items, item)
	}
	a.publish(ctx, events.Messages)
	return out, nil
}

func (a *api) queueDone(ctx context.Context, q *sqlcgen.Queries, item *gen.Result, choice gen.DoneChoice, live filing) error {
	user := a.user(ctx)
	if err := q.LockUser(ctx, user); err != nil {
		return err
	}
	if _, err := q.LockDone(ctx, sqlcgen.LockDoneParams{UserID: user, ID: item.Id}); db.IsNoRows(err) {
		return nil
	} else if err != nil {
		return err
	}
	m, err := q.GetMessage(ctx, sqlcgen.GetMessageParams{UserID: user, ID: item.Id})
	if err != nil {
		return err
	}
	sorting, err := worker.LoadRules(ctx, q, user)
	if err != nil {
		return err
	}
	item.Done = destination(sorting, m)
	override := choice.Override != nil && *choice.Override
	save := choice.Remember != nil && *choice.Remember
	kind, key, limit := "sender", m.SenderAddress, 320
	if m.ListID != "" {
		kind, key, limit = "list", m.ListID, 255
	}
	switch {
	case !m.InInbox:
		item.Result = gen.ResultResultNotOpen
	case m.ActionState == "confirmed":
		item.Result = gen.ResultResultActionOpen
	case !live.move || !m.MoveSupported:
		item.Result = gen.ResultResultMoveNotSupported
	case !override && choice.Folder != item.Done.Folder:
		item.Result = gen.ResultResultDestinationChanged
	case !mailbox.CanFile(live.folders, choice.Folder), save && (!override || strings.TrimSpace(key) == "" || utf8.RuneCountInString(key) > limit):
		item.Result = gen.ResultResultFolderUnavailable
	default:
		u, err := q.GetUser(ctx, user)
		if err != nil {
			return err
		}
		now := a.s.Now()
		if err := q.DismissOpenProposal(ctx, sqlcgen.DismissOpenProposalParams{UserID: user, MessageID: m.ID, Now: &now}); err != nil {
			return err
		}
		id := uuid.Must(uuid.NewV7())
		n, err := q.InsertAction(ctx, sqlcgen.InsertActionParams{ID: id, UserID: user, MessageID: m.ID, Kind: rules.Move, TargetFolder: &choice.Folder, ProposedBy: "person", State: "confirmed", CreatedAt: now, DecidedAt: &now, AlsoMarkRead: u.MarkReadOnDone, IsDoneAction: true, DoneOverride: override})
		if err != nil {
			return err
		}
		if n == 0 {
			item.Result = gen.ResultResultActionOpen
			return nil
		}
		if save {
			if err := remember(ctx, q, user, m.MailboxID, kind, key, choice.Folder); err != nil {
				return err
			}
		}
		item.Result = gen.ResultResultConfirmed
		item.ActionId = &id
		return q.EndEmptyHolds(ctx, user)
	}
	return nil
}
