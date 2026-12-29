// SPDX-License-Identifier: Elastic-2.0

package worker

import (
	"bytes"
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/rules"
	"github.com/ostendorf-cloud/inbox-agent/internal/services"
)

type sortBatch struct {
	cleanup bool
	uids    []int64
	w       *Worker
	box     sqlcgen.Mailbox
	s       *mailbox.Session
	source  string
	release sqlcgen.ReleaseSortParams
}

// SortNext claims one page. A scan must finish counting before any route is frozen.
func (w *Worker) SortNext(ctx context.Context) (bool, error) {
	now := w.Now()
	until := now.Add(actionLease)
	claims, err := sqlcgen.New(w.Pool).ClaimSort(ctx, sqlcgen.ClaimSortParams{AtTime: now, LeaseUntil: until})
	if err != nil || len(claims) == 0 {
		return false, err
	}
	c := claims[0]
	box, _, err := w.load(ctx, c.UserID, c.MailboxID)
	if err != nil {
		return true, err
	}
	r := &sortBatch{w: w, box: box, release: sqlcgen.ReleaseSortParams{ID: c.ID, UserID: c.UserID, LeaseExpiresAt: &until}}
	var work sqlcgen.SortWorkRow
	err = r.tx(ctx, func(q *sqlcgen.Queries) error {
		var e error
		work, e = q.SortWork(ctx, sqlcgen.SortWorkParams{UserID: c.UserID, ID: c.ID, LeaseExpiresAt: &until})
		return e
	})
	if db.IsNoRows(err) {
		return true, nil
	}
	if err != nil {
		return true, err
	}
	r.source = work.SourceFolder
	p := &r.release
	p.State, p.LastUid, p.UidValidity = work.State, work.LastUid, work.UidValidity
	run, cancel := context.WithTimeout(ctx, actionLease-time.Second*10)
	defer cancel()
	err = r.step(run)
	p.AtTime = w.Now()
	p.NextRunAt = p.AtTime
	if err != nil {
		p.State = work.State
		p.Attempts = work.Attempts + 1
		code := "mailbox_unavailable"
		switch {
		case errors.Is(err, services.ErrUnsafe), errors.Is(err, services.ErrAmbiguous), errors.Is(err, errScanNeeded):
			code = "destination_changed"
			p.State = "failed"
		case errors.Is(err, mailbox.ErrMoveMissing):
			code = "move_not_supported"
			p.State = "failed"
		case p.Attempts >= 3:
			p.State = "failed"
		default:
			p.NextRunAt = p.AtTime.Add(failedPause)
		}
		p.ErrorCode = &code
	}
	end, stop := detached(ctx)
	defer stop()
	err = r.tx(end, func(q *sqlcgen.Queries) error { return q.ReleaseSort(end, *p) })
	w.publish(end, c.UserID, events.Cleanup)
	return true, err
}

func (r *sortBatch) tx(ctx context.Context, fn func(*sqlcgen.Queries) error) error {
	return db.InActiveTx(ctx, r.w.Pool, r.box.UserID, fn)
}

func (r *sortBatch) step(ctx context.Context) error {
	s, err := r.w.signIn(ctx, r.box)
	if err != nil {
		return err
	}
	defer s.Close()
	r.s = s
	if !s.MoveSupported() {
		return mailbox.ErrMoveMissing
	}
	state := r.release.State
	folders, err := s.Folders()
	if err != nil {
		return err
	}
	if !mailbox.CanFile(folders, r.source) {
		return services.ErrUnsafe
	}
	if state == "undo" {
		return r.undo(ctx, folders)
	}
	if !r.box.SortByService || deref(r.box.ArchiveFolder) != r.source {
		return services.ErrUnsafe
	}
	layout, err := services.Inspect(s, folders, r.source)
	if err != nil {
		return err
	}
	if !layout.CanSort(r.source) {
		return services.ErrUnsafe
	}
	source, err := s.SelectFolder(r.source, state != "running")
	if err != nil {
		return err
	}
	if r.release.UidValidity != 0 && r.release.UidValidity != int64(source.UIDValidity) {
		return errScanNeeded
	}
	r.release.UidValidity = int64(source.UIDValidity)
	if state == "scan" {
		return r.scan(ctx)
	}
	states := []string{"scanned"}
	if state == "running" {
		states = []string{"ready", "moving"}
	}
	page, err := r.page(ctx, states)
	if err != nil {
		return err
	}
	if len(page) == 0 {
		r.release.State = "preview"
		if state == "running" {
			r.release.State = "done"
		}
		return nil
	}
	return r.file(ctx, layout, page)
}

func (r *sortBatch) scan(ctx context.Context) error {
	ids, err := r.s.SearchAbove(uint32(r.release.LastUid)) //nolint:gosec // IMAP UIDs have 32 bits.
	if err != nil {
		return err
	}
	if len(ids) == 0 {
		r.release.State = "resolving"
		return nil
	}
	ids = ids[:min(len(ids), cleanupBatch)]
	headers, err := r.s.Headers(ids)
	if err != nil {
		return err
	}
	p := sqlcgen.AddSortPageParams{UserID: r.box.UserID, MailboxID: r.box.ID, SortID: r.release.ID}
	for _, h := range headers {
		p.Uids = append(p.Uids, int64(h.UID))
		p.Hashes = append(p.Hashes, h.MessageIDHash)
		p.Unread = append(p.Unread, !h.Seen)
	}
	names := r.w.names(ctx, r.box, headers)
	err = r.tx(ctx, func(q *sqlcgen.Queries) error {
		if err := observe(ctx, q, r.box, r.w.Now(), headers, nil, names); err != nil {
			return err
		}
		return q.AddSortPage(ctx, p)
	})
	if err == nil {
		r.release.LastUid = int64(ids[len(ids)-1])
	}
	return err
}

func (r *sortBatch) page(ctx context.Context, states []string) ([]sqlcgen.SortPageRow, error) {
	var page []sqlcgen.SortPageRow
	if r.cleanup {
		err := r.tx(ctx, func(q *sqlcgen.Queries) error {
			rows, e := q.CleanupTargets(ctx, sqlcgen.CleanupTargetsParams{UserID: r.box.UserID, CleanupID: &r.release.ID, Uids: r.uids, Undo: len(r.uids) == 0})
			for _, row := range rows {
				page = append(page, sqlcgen.SortPageRow(row))
			}
			return e
		})
		return page, err
	}
	err := r.tx(ctx, func(q *sqlcgen.Queries) error {
		var e error
		page, e = q.SortPage(ctx, sqlcgen.SortPageParams{UserID: r.box.UserID, SortID: &r.release.ID, States: states})
		return e
	})
	return page, err
}

func (r *sortBatch) record(ctx context.Context, page []sqlcgen.SortPageRow) error {
	p := sqlcgen.RecordSortParams{UserID: r.box.UserID, SortID: &r.release.ID}
	if r.cleanup {
		p.SortID = nil
		p.CleanupID = &r.release.ID
	}
	for _, m := range page {
		p.Ids = append(p.Ids, m.ID)
		p.States = append(p.States, m.State)
		p.WasUnreads = append(p.WasUnreads, m.WasUnread)
		p.Targets = append(p.Targets, deref(m.Target))
		p.Creates = append(p.Creates, m.CreateFolder)
	}
	return r.tx(ctx, func(q *sqlcgen.Queries) error { return q.RecordSort(ctx, p) })
}

// Routes resolves one page of live headers after the full scan has been observed.
func Routes(ctx context.Context, q *sqlcgen.Queries, box sqlcgen.Mailbox, headers []mailbox.Header, layout services.Layout) (map[uint32]services.Destination, error) {
	sorting, err := LoadRules(ctx, q, box.UserID)
	if err != nil {
		return nil, err
	}
	params := sqlcgen.SortRoutesParams{UserID: box.UserID, MailboxID: box.ID}
	byID := map[int64]mailbox.Header{}
	for _, h := range headers {
		params.Uids = append(params.Uids, int64(h.UID))
		params.Senders = append(params.Senders, h.SenderAddress)
		params.Lists = append(params.Lists, h.ListID)
		byID[int64(h.UID)] = h
	}
	rows, err := q.SortRoutes(ctx, params)
	if err != nil {
		return nil, err
	}
	out := map[uint32]services.Destination{}
	archive := deref(box.ArchiveFolder)
	for _, row := range rows {
		h := byID[row.Uid]
		if h.TooLarge {
			continue
		}
		f, source := rules.DoneFolder(sorting, rules.Mail{MailboxID: box.ID, SenderAddress: h.SenderAddress, Recipients: h.Recipients, Subject: h.Subject, ListID: h.ListID, GithubReason: h.GitHubReason, GithubKind: h.GitHubKind}, deref(row.ListFolder), deref(row.SenderFolder), archive)
		d, _, e := layout.Route(archive, f, source, row.ServiceKind, row.ServiceName, deref(row.FolderOverride), deref(box.PeopleFolder), row.ServiceCount, int64(box.ServiceMinimum))
		if e == nil {
			out[h.UID] = d
		}
	}
	return out, nil
}

// authorized checks the job and mailbox again after reading the batch.
func (r *sortBatch) authorized(ctx context.Context) error {
	return r.tx(ctx, func(q *sqlcgen.Queries) error {
		if r.cleanup {
			c, err := q.GetCleanup(ctx, sqlcgen.GetCleanupParams{UserID: r.box.UserID, ID: r.release.ID})
			if err != nil {
				return err
			}
			if c.State != "running" || c.Emptied != (len(r.uids) == 0) {
				return errScanNeeded
			}
			if c.Emptied {
				return nil
			}
		} else {
			s, err := q.SortWork(ctx, sqlcgen.SortWorkParams{UserID: r.box.UserID, ID: r.release.ID, LeaseExpiresAt: r.release.LeaseExpiresAt})
			if err != nil {
				return err
			}
			if s.State != r.release.State {
				return errScanNeeded
			}
			if s.State == "undo" {
				return nil
			}
		}
		box, err := q.GetMailbox(ctx, sqlcgen.GetMailboxParams{UserID: r.box.UserID, ID: r.box.ID})
		if err != nil {
			return err
		}
		if !box.SortByService || deref(box.ArchiveFolder) != deref(r.box.ArchiveFolder) || box.ServiceMinimum != r.box.ServiceMinimum || deref(box.PeopleFolder) != deref(r.box.PeopleFolder) {
			return errScanNeeded
		}
		return nil
	})
}

func (r *sortBatch) file(ctx context.Context, layout services.Layout, page []sqlcgen.SortPageRow) error {
	ids := make([]uint32, 0, len(page))
	for _, m := range page {
		ids = append(ids, uint32(m.Uid)) //nolint:gosec // The schema bounds these UIDs.
	}
	headers, err := r.s.Headers(ids)
	if err != nil {
		return err
	}
	var destinations map[uint32]services.Destination
	err = r.tx(ctx, func(q *sqlcgen.Queries) error {
		var e error
		destinations, e = Routes(ctx, q, r.box, headers, layout)
		return e
	})
	if err != nil {
		return err
	}
	groups := map[string][]sqlcgen.SortPageRow{}
	for i := range page {
		m := &page[i]
		if m.State == "moved" || m.State == "skipped" || m.State == "missing" {
			continue
		}
		uid := ids[i]
		d := destinations[uid]
		index := slices.IndexFunc(headers, func(h mailbox.Header) bool { return h.UID == uid && bytes.Equal(h.MessageIDHash, m.MessageIDHash) })
		if index < 0 && m.State == "moving" {
			if err := r.reconcile(ctx, m); err != nil {
				return err
			}
			if !r.cleanup {
				return nil
			}
			inbox, err := r.s.SelectInbox(false)
			if err != nil {
				return err
			}
			if int64(inbox.UIDValidity) != r.release.UidValidity {
				return errScanNeeded
			}
			continue
		}
		if index < 0 || d.Folder == r.source || d.Folder == "" {
			if m.State != "scanned" && index >= 0 {
				return services.ErrUnsafe
			}
			m.State = "skipped"
			continue
		}
		if m.State == "scanned" {
			m.Target, m.CreateFolder, m.State = &d.Folder, d.Create, "ready"
			continue
		}
		if d.Folder != deref(m.Target) || d.Create && !m.CreateFolder {
			return services.ErrUnsafe
		}
		if m.State == "ready" {
			m.WasUnread = !headers[index].Seen
		}
		groups[d.Folder] = append(groups[d.Folder], *m)
	}
	if err := r.record(ctx, page); err != nil {
		return err
	}
	for folder, group := range groups {
		if err := r.authorized(ctx); err != nil {
			return err
		}
		if !mailbox.CanFile(layout.Folders, folder) {
			if !group[0].CreateFolder {
				return services.ErrUnsafe
			}
			prefix := deref(r.box.ArchiveFolder) + layout.Separator
			name, ok := strings.CutPrefix(folder, prefix)
			if !ok {
				return services.ErrUnsafe
			}
			created, err := r.s.CreateFolder(deref(r.box.ArchiveFolder), name)
			if err != nil {
				return err
			}
			layout.Folders, err = r.s.Folders()
			if err != nil {
				return err
			}
			layout.Folders = r.s.ServiceFolders(layout.Folders)
			after, e := layout.Resolve(deref(r.box.ArchiveFolder), name)
			if e != nil || created != folder || after.Folder != folder || after.Create {
				return services.ErrUnsafe
			}
		}
		var move []uint32
		for i, m := range group {
			group[i].State = "moving"
			move = append(move, uint32(m.Uid)) //nolint:gosec // Schema bounds these UIDs.
		}
		if err := r.record(ctx, group); err != nil {
			return err
		}
		if err := r.s.Move(move, folder); err != nil {
			return err
		}
		for i := range group {
			group[i].State = "moved"
		}
		if err := r.record(ctx, group); err != nil {
			return err
		}
		r.release.Amount += int32(len(move)) //nolint:gosec // A page is limited to 100.
	}
	return nil
}

func (r *sortBatch) find(folder string, hash []byte) ([]mailbox.Found, error) {
	if _, err := r.s.SelectFolder(folder, false); err != nil {
		return nil, err
	}
	var matches []mailbox.Found
	err := r.s.Find([][]byte{hash, hash}, func(batch []mailbox.Found) error { matches = append(matches, batch...); return nil })
	return matches, err
}

func (r *sortBatch) reconcile(ctx context.Context, m *sqlcgen.SortPageRow) error {
	found, err := r.find(deref(m.Target), m.MessageIDHash)
	if err != nil {
		return err
	}
	m.State = "missing"
	if len(found) == 1 {
		m.State = "moved"
	}
	return r.record(ctx, []sqlcgen.SortPageRow{*m})
}

// matches asks for two copies of each identity to distinguish a unique UID
// from an ambiguous result, with one search per folder.
func (r *sortBatch) matches(folder string, page []sqlcgen.SortPageRow) (map[string][]mailbox.Found, error) {
	selected, err := r.s.SelectFolder(folder, false)
	if err != nil {
		return nil, err
	}
	if folder == r.source && r.release.UidValidity != 0 && int64(selected.UIDValidity) != r.release.UidValidity {
		return nil, errScanNeeded
	}
	var wanted [][]byte
	for _, m := range page {
		wanted = append(wanted, m.MessageIDHash, m.MessageIDHash)
	}
	out := map[string][]mailbox.Found{}
	err = r.s.Find(wanted, func(batch []mailbox.Found) error {
		for _, f := range batch {
			k := string(f.Hash)
			out[k] = append(out[k], f)
		}
		return nil
	})
	return out, err
}

func (r *sortBatch) undo(ctx context.Context, folders []mailbox.Folder) error {
	page, err := r.page(ctx, []string{"moved", "moving"})
	if err != nil {
		return err
	}
	if len(page) == 0 {
		r.release.State = "undone"
		return nil
	}
	original, err := r.matches(r.source, page)
	if err != nil {
		return err
	}
	groups := map[string][]sqlcgen.SortPageRow{}
	for _, m := range page {
		f := deref(m.Target)
		groups[f] = append(groups[f], m)
	}
	for folder, group := range groups {
		matches := map[string][]mailbox.Found{}
		if mailbox.CanFile(folders, folder) {
			matches, err = r.matches(folder, group)
			if err != nil {
				return err
			}
		}
		var read, unread, move []uint32
		for i, m := range group {
			found := matches[string(m.MessageIDHash)]
			group[i].State = "missing"
			switch {
			case len(original[string(m.MessageIDHash)]) == 1 && len(found) == 0 && mailbox.CanFile(folders, folder):
				group[i].State = "returned"
			case len(original[string(m.MessageIDHash)]) == 0 && len(found) == 1:
				f := found[0]
				if f.Seen == m.WasUnread {
					if m.WasUnread {
						unread = append(unread, f.UID)
					} else {
						read = append(read, f.UID)
					}
				}
				move = append(move, f.UID)
				group[i].State = "returned"
			}
		}
		if err := r.authorized(ctx); err != nil {
			return err
		}
		if len(read) > 0 {
			if err := r.s.MarkRead(read); err != nil {
				return err
			}
		}
		if len(unread) > 0 {
			if err := r.s.MarkUnread(unread); err != nil {
				return err
			}
		}
		if len(move) > 0 {
			if err := r.s.Move(move, r.source); err != nil {
				return err
			}
		}
		if err := r.record(ctx, group); err != nil {
			return err
		}
	}
	return nil
}
