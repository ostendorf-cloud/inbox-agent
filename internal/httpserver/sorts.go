// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
)

// LatestArchiveSort reads progress and the frozen destination counts.
func (a *api) LatestArchiveSort(ctx context.Context, r gen.LatestArchiveSortRequestObject) (gen.LatestArchiveSortResponseObject, error) {
	box, err := a.mailbox(ctx, r.MailboxId)
	if err != nil {
		return nil, err
	}
	out := gen.LatestArchiveSort200JSONResponse{}
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		s, err := q.LatestSort(ctx, sqlcgen.LatestSortParams{UserID: box.UserID, MailboxID: box.ID})
		if db.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		counts, err := q.SortCounts(ctx, sqlcgen.SortCountsParams{UserID: box.UserID, SortID: &s.ID})
		if err != nil {
			return err
		}
		item := gen.ArchiveSort{Id: s.ID, State: gen.ArchiveSortState(s.State), Total: s.Total, Moved: s.Moved, Skipped: s.Skipped, Returned: s.Returned, ErrorCode: s.ErrorCode, Destinations: []gen.ArchiveDestination{}}
		for _, d := range counts {
			item.Destinations = append(item.Destinations, gen.ArchiveDestination{Folder: value(d.Target), Create: d.CreateFolder, Count: d.Total})
		}
		out = append(out, item)
		return nil
	})
	return out, err
}

func sortConflict() error {
	return refuse(http.StatusConflict, gen.ProblemCodeDestinationChanged, "Refresh the archive preview")
}

// ScanArchiveSort schedules a read-only scan of the selected archive.
func (a *api) ScanArchiveSort(ctx context.Context, r gen.ScanArchiveSortRequestObject) (gen.ScanArchiveSortResponseObject, error) {
	box, err := a.mailbox(ctx, r.MailboxId)
	if err != nil {
		return nil, err
	}
	if !box.SortByService || box.ArchiveFolder == nil {
		return nil, sortConflict()
	}
	if err := a.checkServiceFolders(ctx, box, true); err != nil {
		return nil, err
	}
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		n, err := q.StartSort(ctx, sqlcgen.StartSortParams{UserID: box.UserID, MailboxID: box.ID, Source: box.ArchiveFolder, Started: a.s.Now()})
		if err != nil {
			return err
		}
		if n == 0 {
			return sortConflict()
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Cleanup)
	return gen.ScanArchiveSort202Response{}, nil
}

func (a *api) transitionSort(ctx context.Context, box, id uuid.UUID, state string) error {
	user := a.user(ctx)
	err := a.tx(ctx, func(q *sqlcgen.Queries) error {
		if err := q.LockUser(ctx, user); err != nil {
			return err
		}
		s, err := q.LatestSort(ctx, sqlcgen.LatestSortParams{UserID: user, MailboxID: box})
		if err != nil {
			return found(err)
		}
		if s.ID != id {
			return errNotFound
		}
		if state == "running" {
			counts, e := q.SortCounts(ctx, sqlcgen.SortCountsParams{UserID: user, SortID: &id})
			if e != nil {
				return e
			}
			var total int64
			for _, c := range counts {
				total += c.Total
			}
			if total == 0 || total+s.Skipped != s.Total {
				return sortConflict()
			}
		}
		n, err := q.ChangeSort(ctx, sqlcgen.ChangeSortParams{UserID: user, MailboxID: box, ID: id, AtTime: a.s.Now(), NewState: state})
		if err != nil {
			return err
		}
		if n == 0 {
			return sortConflict()
		}
		return nil
	})
	if err == nil {
		a.publish(ctx, events.Cleanup)
	}
	return err
}

// ConfirmArchiveSort requests the running state on the current sort.
func (a *api) ConfirmArchiveSort(ctx context.Context, r gen.ConfirmArchiveSortRequestObject) (gen.ConfirmArchiveSortResponseObject, error) {
	if err := a.transitionSort(ctx, r.MailboxId, r.SortId, "running"); err != nil {
		return nil, err
	}
	return gen.ConfirmArchiveSort202Response{}, nil
}

// StopArchiveSort requests the stopped state on the current sort.
func (a *api) StopArchiveSort(ctx context.Context, r gen.StopArchiveSortRequestObject) (gen.StopArchiveSortResponseObject, error) {
	if err := a.transitionSort(ctx, r.MailboxId, r.SortId, "stopped"); err != nil {
		return nil, err
	}
	return gen.StopArchiveSort202Response{}, nil
}

// UndoArchiveSort requests the undo state on the current sort.
func (a *api) UndoArchiveSort(ctx context.Context, r gen.UndoArchiveSortRequestObject) (gen.UndoArchiveSortResponseObject, error) {
	if err := a.transitionSort(ctx, r.MailboxId, r.SortId, "undo"); err != nil {
		return nil, err
	}
	return gen.UndoArchiveSort202Response{}, nil
}
