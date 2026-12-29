// SPDX-License-Identifier: Elastic-2.0

package worker

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/rules"
)

// The states of an undo that ended.
const (
	undoDone   = "done"
	undoFailed = "failed"
)

// back is one mail that an undo puts back into the inbox.
type back struct {
	id        uuid.UUID
	hash      []byte
	wasUnread bool
	unique    bool
	ambiguous bool
}

// returning is the work of one undo: the mails of one folder that are not back yet.
type returning struct {
	// from is the folder the mails went to, nil when they stayed in the inbox.
	from *string
	left []back
	// A service undo cannot attribute a copy found in both folders to its MOVE.
	inbox map[string]bool
	// done stores a part, renew keeps the lease for the rest.
	done  func(ids []uuid.UUID) error
	renew func(left []back) error
}

func (r *returning) checkInbox(session *mailbox.Session, hashes [][]byte) error {
	if _, err := session.SelectInbox(true); err != nil {
		return err
	}
	r.inbox = map[string]bool{}
	return session.Find(hashes, func(found []mailbox.Found) error {
		for _, f := range found {
			r.inbox[string(f.Hash)] = true
		}
		return nil
	})
}

// put puts the mails back that are in the open folder: unread again when the rule made them read, and
// into the inbox when they are not there.
func (r *returning) put(session *mailbox.Session, moved bool) error {
	// A Done or service archive undo needs both one claimant and one matching UID. Keep ambiguous
	// entries in left for failure reporting, even during the fallback inbox search.
	var check, wanted [][]byte
	claims := map[string]int{}
	for _, m := range r.left {
		claims[string(m.hash)]++
		if m.unique && !m.ambiguous {
			check = append(check, m.hash, m.hash)
		}
	}
	matches := map[string][]mailbox.Found{}
	if err := session.Find(check, func(batch []mailbox.Found) error {
		for _, f := range batch {
			key := string(f.Hash)
			matches[key] = append(matches[key], f)
		}
		return nil
	}); err != nil {
		return err
	}
	var verified []mailbox.Found
	for i, m := range r.left {
		switch {
		case !m.unique:
			wanted = append(wanted, m.hash)
		case moved && r.inbox[string(m.hash)] && len(matches[string(m.hash)]) != 0:
			r.left[i].ambiguous = true
		case m.ambiguous || claims[string(m.hash)] > 1 || len(matches[string(m.hash)]) > 1:
			r.left[i].ambiguous = true
		default:
			verified = append(verified, matches[string(m.hash)]...)
		}
	}
	if len(verified) > 0 {
		if err := r.restore(session, moved, verified); err != nil {
			return err
		}
	}
	return session.Find(wanted, func(batch []mailbox.Found) error {
		return r.restore(session, moved, batch)
	})
}

func (r *returning) restore(session *mailbox.Session, moved bool, found []mailbox.Found) error {
	var uids, unread []uint32
	var ids []uuid.UUID
	// A mail stays in left until it is stored as back: a failure before that leaves it to do.
	taken := map[uuid.UUID]bool{}
	for _, f := range found {
		i := slices.IndexFunc(r.left, func(m back) bool { return !m.ambiguous && !taken[m.id] && string(m.hash) == string(f.Hash) })
		uids = append(uids, f.UID)
		if r.left[i].wasUnread {
			unread = append(unread, f.UID)
		}
		ids = append(ids, r.left[i].id)
		taken[r.left[i].id] = true
	}
	if err := session.MarkUnread(unread); err != nil {
		return err
	}
	if moved && len(uids) > 0 {
		if err := session.Move(uids, "INBOX"); err != nil {
			return err
		}
	}
	if len(ids) > 0 {
		if err := r.done(ids); err != nil {
			return err
		}
	}
	r.left = slices.DeleteFunc(r.left, func(m back) bool { return taken[m.id] })
	return r.renew(r.left)
}

// run puts every mail back that can be found. What is left afterwards is gone.
func (r *returning) run(session *mailbox.Session) error {
	from := "INBOX"
	if r.from != nil {
		from = *r.from
	}
	if _, err := session.SelectFolder(from, false); err != nil {
		return err
	}
	if r.from != nil && !session.MoveSupported() {
		return mailbox.ErrMoveMissing
	}
	if err := r.put(session, r.from != nil); err != nil {
		return err
	}
	if r.from == nil || len(r.left) == 0 {
		return nil
	}
	// A mail that is in the inbox is back already: the person did that, or an earlier try that ended
	// before it was stored.
	if _, err := session.SelectInbox(false); err != nil {
		return err
	}
	return r.put(session, false)
}

// UndoNext claims the oldest undo that a person asked for, together with others of the same folder,
// and puts the mails back. It reports false when there is none.
func (w *Worker) UndoNext(ctx context.Context) (bool, error) {
	now := w.Now()
	claimed, err := sqlcgen.New(w.Pool).ClaimUndo(ctx, sqlcgen.ClaimUndoParams{Now: now, LeaseUntil: now.Add(mailboxLease)})
	if err != nil || len(claimed) == 0 {
		return false, err
	}
	userID, mailboxID := claimed[0].UserID, claimed[0].MailboxID
	ids := make([]uuid.UUID, len(claimed))
	for i, c := range claimed {
		ids[i] = c.ID
	}
	ctx, cancel := context.WithTimeout(ctx, runTimeout)
	defer cancel()
	box, _, err := w.load(ctx, userID, mailboxID)
	var rows []sqlcgen.ListUndoRow
	if err == nil {
		rows, err = db.InUser(ctx, w.Pool, userID, func(q *sqlcgen.Queries) ([]sqlcgen.ListUndoRow, error) {
			return q.ListUndo(ctx, sqlcgen.ListUndoParams{UserID: userID, Ids: ids})
		})
	}
	if db.IsNoRows(err) || (err == nil && len(rows) == 0) {
		return true, nil
	}
	if err != nil {
		return true, err
	}

	finish := func(ctx context.Context, ids []uuid.UUID, state, code string) error {
		var errorCode *string
		if code != "" {
			errorCode = &code
		}
		ctx, cancel := detached(ctx)
		defer cancel()
		err := db.InActiveTx(ctx, w.Pool, userID, func(q *sqlcgen.Queries) error {
			return q.FinishUndo(ctx, sqlcgen.FinishUndoParams{UserID: userID, Ids: ids, State: state, ErrorCode: errorCode, Now: w.Now()})
		})
		w.publish(ctx, userID, events.Messages)
		return err
	}
	work := &returning{from: rows[0].MovedTo}
	var serviceHashes [][]byte
	var attempts int32
	for _, r := range rows {
		if r.ServiceRoute && r.MovedTo != nil {
			serviceHashes = append(serviceHashes, r.MessageIDHash)
		}
		// Unread again only when the rule made it read.
		marked := r.Kind == rules.MarkRead || r.AlsoMarkRead
		work.left = append(work.left, back{id: r.ID, unique: r.IsDoneAction || r.ServiceRoute, hash: r.MessageIDHash, wasUnread: marked && r.WasUnread != nil && *r.WasUnread})
		attempts = max(attempts, r.UndoAttempts)
	}
	work.done = func(ids []uuid.UUID) error { return finish(ctx, ids, undoDone, "") }
	work.renew = func(left []back) error {
		return db.InActiveTx(ctx, w.Pool, userID, func(q *sqlcgen.Queries) error {
			return q.LeaseUndo(ctx, sqlcgen.LeaseUndoParams{UserID: userID, Ids: leftIDs(left), Until: w.Now().Add(mailboxLease)})
		})
	}
	before := len(work.left)

	session, err := w.signIn(ctx, box)
	if err == nil {
		defer session.Close()
		if len(serviceHashes) > 0 {
			err = work.checkInbox(session, serviceHashes)
		}
		if err == nil {
			err = work.run(session)
		}
	}
	if err == nil {
		if len(work.left) > 0 {
			var missing, ambiguous []uuid.UUID
			for _, m := range work.left {
				if m.ambiguous {
					ambiguous = append(ambiguous, m.id)
				} else {
					missing = append(missing, m.id)
				}
			}
			if len(missing) > 0 {
				err = finish(ctx, missing, undoFailed, mailbox.Code(mailbox.ErrGone))
			}
			if len(ambiguous) > 0 {
				err = errors.Join(err, finish(ctx, ambiguous, undoFailed, "ambiguous_message"))
			}
		}
		// The mails are in the inbox again: the next look lists them there.
		release, done := detached(ctx)
		defer done()
		return true, errors.Join(err, db.InActiveTx(release, w.Pool, userID, func(q *sqlcgen.Queries) error {
			_, err := q.SyncMailboxNow(release, sqlcgen.SyncMailboxNowParams{UserID: userID, ID: mailboxID, Now: w.Now()})
			return err
		}))
	}

	// The turn counts as a failure only when no mail was put back in it.
	if len(work.left) < before {
		attempts = 1
	}
	next, failures, code := w.outcome(ctx, err, attempts)
	if code == "" {
		release, done := detached(ctx)
		defer done()
		return true, db.InActiveTx(release, w.Pool, userID, func(q *sqlcgen.Queries) error {
			return q.LeaseUndo(release, sqlcgen.LeaseUndoParams{UserID: userID, Ids: leftIDs(work.left), Until: next, Attempts: &failures})
		})
	}
	storeErr := finish(ctx, leftIDs(work.left), undoFailed, code)
	if code == mailbox.CodeInternal {
		return true, errors.Join(fmt.Errorf("undo in mailbox %s: %w", mailboxID, err), storeErr)
	}
	return true, storeErr
}

func leftIDs(left []back) []uuid.UUID {
	ids := make([]uuid.UUID, len(left))
	for i, m := range left {
		ids[i] = m.id
	}
	return ids
}
