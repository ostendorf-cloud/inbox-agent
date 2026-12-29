// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/services"
	"github.com/ostendorf-cloud/inbox-agent/internal/worker"
)

// PreviewServices resolves a bounded page with one read-only IMAP connection.
func (a *api) PreviewServices(ctx context.Context, r gen.PreviewServicesRequestObject) (gen.PreviewServicesResponseObject, error) {
	box, err := a.mailbox(ctx, r.MailboxId)
	if err != nil {
		return nil, err
	}
	b := r.Body
	params := sqlcgen.ListServicesParams{UserID: box.UserID, MailboxID: box.ID, Search: strings.TrimSpace(value(b.Search))}
	limit := 20
	if b.Limit != nil {
		limit = *b.Limit
	}
	if b.Cursor != nil {
		params.AfterID = *b.Cursor
	}
	if b.Minimum != nil {
		box.ServiceMinimum = *b.Minimum
	}
	if b.PeopleFolder != nil {
		box.PeopleFolder = optional(*b.PeopleFolder)
	}
	if limit < 1 || limit > 100 || box.ServiceMinimum < 1 || utf8.RuneCountInString(params.Search) > 320 || utf8.RuneCountInString(value(box.PeopleFolder)) > 500 {
		return nil, invalid("Check the service preview settings.")
	}
	params.PageSize = int32(limit + 1)
	var rows []sqlcgen.ListServicesRow
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		if b.Cursor == nil {
			if err := worker.ObserveKnown(ctx, q, box, a.s.Now()); err != nil {
				return err
			}
		}
		var e error
		rows, e = q.ListServices(ctx, params)
		return e
	})
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, liveTimeout)
	defer cancel()
	session, err := a.live(ctx, box)
	if err != nil {
		return nil, err
	}
	defer session.Close()
	folders, err := session.Folders()
	if err != nil {
		return nil, mailError(err)
	}
	archive := value(box.ArchiveFolder)
	layout, err := services.Inspect(session, folders, archive)
	if err != nil {
		return nil, mailError(err)
	}
	out := gen.PreviewServices200JSONResponse{Items: []gen.Service{}, Supported: session.MoveSupported() && layout.CanSort(archive)}
	if len(rows) > limit {
		rows = rows[:limit]
		out.NextCursor = &rows[limit-1].ID
	}
	for _, row := range rows {
		item := gen.Service{Id: row.ID, Count: row.Observed, Senders: row.Senders, Settings: gen.ServiceChange{Name: row.DisplayName, Kind: gen.ServiceChangeKind(row.Kind), FolderOverride: row.FolderOverride}}
		d, _, e := layout.Route(archive, archive, "archive", row.Kind, row.ServiceName, value(row.FolderOverride), value(box.PeopleFolder), row.Observed, int64(box.ServiceMinimum))
		if e == nil && out.Supported {
			item.Folder, item.Create = d.Folder, d.Create
		}
		out.Items = append(out.Items, item)
	}
	return out, nil
}

// UpdateService changes only the mapping. Existing folders are never renamed.
func (a *api) UpdateService(ctx context.Context, r gen.UpdateServiceRequestObject) (gen.UpdateServiceResponseObject, error) {
	b := r.Body
	name := strings.TrimSpace(b.Name)
	if name == "" || utf8.RuneCountInString(name) > 320 || !b.Kind.Valid() {
		return nil, invalid("Check the service name and kind.")
	}
	folder := optional(value(b.FolderOverride))
	if folder != nil {
		live, err := a.filing(ctx, r.MailboxId)
		if err != nil {
			return nil, err
		}
		if b.Kind != gen.ServiceChangeKindService || !mailbox.CanFile(live.folders, *folder) {
			return nil, refuse(http.StatusConflict, gen.ProblemCodeFolderNotAllowed, "Choose a selectable folder")
		}
	}
	err := a.tx(ctx, func(q *sqlcgen.Queries) error {
		n, e := q.UpdateService(ctx, sqlcgen.UpdateServiceParams{UserID: a.user(ctx), MailboxID: r.MailboxId, ID: r.ServiceId, DisplayName: name, Kind: string(b.Kind), FolderOverride: folder})
		if e != nil {
			return e
		}
		if n == 0 {
			return errNotFound
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return gen.UpdateService204Response{}, nil
}

// RegroupSenders moves the mappings and their observations in one transaction.
func (a *api) RegroupSenders(ctx context.Context, r gen.RegroupSendersRequestObject) (gen.RegroupSendersResponseObject, error) {
	b := r.Body
	if len(b.Senders) == 0 || len(b.Senders) > 100 || (b.Name == nil) == (b.Destination == nil) {
		return nil, invalid("Select senders and one destination")
	}
	if _, err := a.mailbox(ctx, r.MailboxId); err != nil {
		return nil, err
	}
	user := a.user(ctx)
	err := a.tx(ctx, func(q *sqlcgen.Queries) error {
		if err := q.LockUser(ctx, user); err != nil {
			return err
		}
		var dest uuid.UUID
		if b.Destination != nil {
			dest = *b.Destination
			if dest == r.ServiceId {
				return invalid("Choose a different service")
			}
		} else {
			name, ok := services.Segment(*b.Name, "")
			if !ok || name != *b.Name {
				return invalid("Choose a single folder name")
			}
			dest = uuid.Must(uuid.NewV7())
			if err := q.SplitService(ctx, sqlcgen.SplitServiceParams{ID: dest, UserID: user, MailboxID: r.MailboxId, GroupKey: "manual:" + dest.String(), DisplayName: name}); err != nil {
				return err
			}
		}
		n, err := q.MoveServiceSenders(ctx, sqlcgen.MoveServiceSendersParams{UserID: user, MailboxID: r.MailboxId, Source: r.ServiceId, Destination: dest, Senders: b.Senders})
		if err != nil {
			return err
		}
		if n != int64(len(b.Senders)) {
			return errNotFound
		}
		return q.PinService(ctx, sqlcgen.PinServiceParams{UserID: user, MailboxID: r.MailboxId, Ids: []uuid.UUID{dest, r.ServiceId}})
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return gen.RegroupSenders204Response{}, nil
}
