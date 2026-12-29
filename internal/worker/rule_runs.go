// SPDX-License-Identifier: Elastic-2.0

package worker

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/rules"
	"github.com/ostendorf-cloud/inbox-agent/internal/services"
)

// The states of a mail of a run.
const (
	runWaiting   = "waiting"
	runChanging  = "changing"
	runChanged   = "changed"
	runSkipped   = "skipped"
	runReturning = "returning"
	runReturned  = "returned"
	runLost      = "lost"
)

const (
	codeRunOutdated = "run_outdated"
	// maxReturning is far above the mails of one inbox.
	maxReturning = 1_000_000
)

var (
	errRunOutdated      = errors.New("the mails of the inbox have new numbers")
	errFolderNotAllowed = errors.New("the folder is marked as trash or junk")
)

// RunNext claims the next run of a rule that is due and counts, carries out or undoes a part of it.
// It reports false when none is due.
func (w *Worker) RunNext(ctx context.Context) (bool, error) {
	now := w.Now()
	claimed, err := sqlcgen.New(w.Pool).ClaimRun(ctx, sqlcgen.ClaimRunParams{Now: now, LeaseUntil: now.Add(mailboxLease)})
	if err != nil || len(claimed) == 0 {
		return false, err
	}
	j := job{claimed[0].ID, claimed[0].UserID, claimed[0].MailboxID}
	ctx, cancel := context.WithTimeout(ctx, runTimeout)
	defer cancel()
	box, _, err := w.load(ctx, j.userID, j.mailboxID)
	var run sqlcgen.GetRunRow
	if err == nil {
		run, err = w.getRun(ctx, j)
	}
	if db.IsNoRows(err) {
		return true, nil
	}
	if err != nil {
		return true, err
	}
	undo := deref(run.UndoState) == "running"
	switch {
	case undo:
		err = w.returnRun(ctx, j, box, run)
	case run.State == "counting":
		err = w.count(ctx, j, box, run)
	case run.State == "running":
		err = w.carryOut(ctx, j, box, run)
	default:
		return true, nil
	}
	if err == nil {
		return true, nil
	}

	release, done := detached(ctx)
	defer done()
	// The turn counts as a failure only when no batch was done in it.
	attempts := run.Attempts
	if current, readErr := w.getRun(release, j); readErr == nil &&
		(current.LastUid != run.LastUid || current.ProcessedCount != run.ProcessedCount || current.UndoneCount != run.UndoneCount) {
		attempts = 1
	}
	next, failures, code := w.outcome(ctx, err, attempts)
	var storeErr error
	switch {
	case code == "":
		storeErr = db.InActiveTx(release, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
			return q.DeferRun(release, sqlcgen.DeferRunParams{UserID: j.userID, ID: j.id, NextRunAt: next, Attempts: failures})
		})
		w.publish(release, j.userID, events.Cleanup)
	case undo:
		storeErr = db.InActiveTx(release, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
			return q.FinishRunUndo(release, sqlcgen.FinishRunUndoParams{UserID: j.userID, ID: j.id, State: undoFailed, ErrorCode: &code})
		})
		w.publish(release, j.userID, events.Cleanup)
	default:
		storeErr = w.endRun(release, j, run, "failed", code)
	}
	if code == mailbox.CodeInternal {
		return true, errors.Join(fmt.Errorf("run %s: %w", j.id, err), storeErr)
	}
	return true, storeErr
}

func (w *Worker) getRun(ctx context.Context, j job) (sqlcgen.GetRunRow, error) {
	return db.InUser(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) (sqlcgen.GetRunRow, error) {
		return q.GetRun(ctx, sqlcgen.GetRunParams{UserID: j.userID, ID: j.id})
	})
}

// endRun stores how a count or a run ended. After a run the mailbox is read again, so that the day
// page follows.
func (w *Worker) endRun(ctx context.Context, j job, run sqlcgen.GetRunRow, state, code string) error {
	ctx, cancel := detached(ctx)
	defer cancel()
	var errorCode *string
	if code != "" {
		errorCode = &code
	}
	confirmed := run.ConfirmedAt != nil
	var ended int64
	err := db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		var err error
		ended, err = q.FinishRun(ctx, sqlcgen.FinishRunParams{UserID: j.userID, ID: j.id, State: state, ErrorCode: errorCode, Now: w.Now()})
		if err != nil {
			return err
		}
		// A run that was stopped meanwhile is free too.
		if err := q.ReleaseRun(ctx, sqlcgen.ReleaseRunParams{UserID: j.userID, ID: j.id}); err != nil || !confirmed {
			return err
		}
		_, err = q.SyncMailboxNow(ctx, sqlcgen.SyncMailboxNowParams{UserID: j.userID, ID: j.mailboxID, Now: w.Now()})
		return err
	})
	if err != nil {
		return err
	}
	if ended > 0 && confirmed {
		w.Metrics.RuleRun(ctx, state)
	}
	w.publish(ctx, j.userID, events.Cleanup)
	return nil
}

// deferRun gives up the turn of a run, so that other work gets one.
func (w *Worker) deferRun(ctx context.Context, j job) error {
	ctx, cancel := detached(ctx)
	defer cancel()
	return db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		return q.DeferRun(ctx, sqlcgen.DeferRunParams{UserID: j.userID, ID: j.id, NextRunAt: w.Now()})
	})
}

// count reads the inbox above the position of the run and stores the mails the rule decides. It
// returns nil when the count is done, was deleted or gives up its turn.
func (w *Worker) count(ctx context.Context, j job, box sqlcgen.Mailbox, run sqlcgen.GetRunRow) error {
	session, inbox, err := w.open(ctx, box, true)
	if err != nil {
		return err
	}
	defer session.Close()
	validity := int64(inbox.UIDValidity)
	switch run.UidValidity {
	case 0:
		if err := db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
			return q.SetRunValidity(ctx, sqlcgen.SetRunValidityParams{UserID: j.userID, ID: j.id, UidValidity: validity})
		}); err != nil {
			return err
		}
	case validity:
	default:
		return errRunOutdated
	}
	uids, err := session.SearchAbove(uint32(run.LastUid)) //nolint:gosec // A UID has 32 bits.
	if err != nil {
		return err
	}
	read, last := run.ReadCount, run.LastUid
	total := read + int32(len(uids)) //nolint:gosec // At most the UIDs of one search.
	turns := 0
	for chunk := range slices.Chunk(uids, batch) {
		if turns == turnBatches {
			return w.deferRun(ctx, j)
		}
		turns++
		headers, err := session.Headers(chunk)
		if err != nil {
			return err
		}
		next := int64(chunk[len(chunk)-1])
		read += int32(len(chunk)) //nolint:gosec // At most a batch.
		stored, err := w.storeCounted(ctx, j, run, validity, headers, last, next, read, total)
		if err != nil || !stored {
			return err
		}
		last = next
		w.publish(ctx, j.userID, events.Cleanup)
	}
	if run.SortByService {
		for range turnBatches {
			done, e := w.resolveRun(ctx, j, session, box, run)
			if e != nil {
				return e
			}
			if done {
				break
			}
			turns++
			if turns >= turnBatches {
				return w.deferRun(ctx, j)
			}
		}
	}
	if err := db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		_, err := q.FinishCounting(ctx, sqlcgen.FinishCountingParams{UserID: j.userID, ID: j.id, Now: w.Now()})
		return err
	}); err != nil {
		return err
	}
	w.publish(ctx, j.userID, events.Cleanup)
	return nil
}

// storeCounted stores the mails of a batch that count: those the rule of the run is the first to
// match, that the person has not decided about, and for mark_read that are unread. It reports false
// when the run is gone.
func (w *Worker) storeCounted(ctx context.Context, j job, run sqlcgen.GetRunRow, validity int64, headers []mailbox.Header,
	from, to int64, read, total int32,
) (bool, error) {
	stored := false
	err := db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		// A change of the rules waits, and deletes the count afterwards.
		if err := q.LockUser(ctx, j.userID); err != nil {
			return err
		}
		sorting, err := LoadRules(ctx, q, j.userID)
		if err != nil {
			return err
		}
		uids := make([]int64, len(headers))
		for i, h := range headers {
			uids[i] = int64(h.UID)
		}
		decided, err := q.ListDecidedUIDs(ctx, sqlcgen.ListDecidedUIDsParams{UserID: j.userID, MailboxID: j.mailboxID, UidValidity: validity, Uids: uids})
		if err != nil {
			return err
		}
		mails := sqlcgen.InsertRunMailsParams{UserID: j.userID, RunID: j.id}
		for _, h := range headers {
			if h.TooLarge || (run.Kind == rules.MarkRead && h.Seen) || slices.Contains(decided, int64(h.UID)) {
				continue
			}
			rule, ok := rules.Match(sorting, rules.Mail{
				MailboxID: j.mailboxID, SenderAddress: h.SenderAddress, Recipients: h.Recipients, Subject: h.Subject,
				ListID: h.ListID, GithubReason: h.GitHubReason, GithubKind: h.GitHubKind, Seen: h.Seen,
			})
			if !ok || run.RuleID == nil || rule.ID != *run.RuleID {
				continue
			}
			mails.Ids = append(mails.Ids, uuid.Must(uuid.NewV7()))
			mails.Uids = append(mails.Uids, int64(h.UID))
			mails.Hashes = append(mails.Hashes, h.MessageIDHash)
			mails.WasUnreads = append(mails.WasUnreads, !h.Seen)
		}
		lease := w.Now().Add(mailboxLease)
		n, err := q.AdvanceRunCount(ctx, sqlcgen.AdvanceRunCountParams{
			UserID: j.userID, ID: j.id, ExpectedLastUid: from, LastUid: to, ReadCount: read, InboxCount: total,
			Counted: int32(len(mails.Ids)), LeaseExpiresAt: &lease, //nolint:gosec // At most a batch.
		})
		if err != nil || n == 0 {
			return err
		}
		if err := observe(ctx, q, sqlcgen.Mailbox{ID: j.mailboxID, UserID: j.userID}, w.Now(), headers, nil, nil); err != nil {
			return err
		}
		stored = true
		return q.InsertRunMails(ctx, mails)
	})
	return stored && err == nil, err
}

// runBatch is one batch of a run that is carried out.
type runBatch struct {
	targets map[string][]int // indexes into change, grouped by destination
	// states are what the mails become, and uids those that are changed now and that have left the
	// inbox.
	states     sqlcgen.SetRunMailsParams
	change     []uint32
	gone       []int64
	processed  int32
	skipped    int32
	changingIx []int
}

// plan says what happens to the mails of a batch, by what the inbox holds now.
func (b *runBatch) plan(mails []sqlcgen.NextRunMailsRow, headers []mailbox.Header, kind string) {
	present := map[int64]mailbox.Header{}
	for _, h := range headers {
		present[int64(h.UID)] = h
	}
	for _, m := range mails {
		h, ok := present[m.Uid]
		ok = ok && string(h.MessageIDHash) == string(m.MessageIDHash)
		state, unread := runSkipped, m.WasUnread
		switch {
		case !ok:
			// A mail that was begun and is gone was moved: the turn ended after it.
			if m.State == runChanging {
				state = runChanged
			}
			b.gone = append(b.gone, m.Uid)
		case kind == rules.MarkRead && h.Seen && m.State == runWaiting:
		default:
			state = runChanging
			if m.State == runWaiting {
				unread = !h.Seen
			}
			b.change = append(b.change, h.UID)
			b.changingIx = append(b.changingIx, len(b.states.Ids))
		}
		b.states.Ids = append(b.states.Ids, m.ID)
		b.states.States = append(b.states.States, state)
		b.states.WasUnreads = append(b.states.WasUnreads, unread)
		b.processed++
		if state == runSkipped {
			b.skipped++
		}
	}
}

// carryOut changes the mails of a confirmed run in batches, exactly those that were counted. It
// returns nil when the run is done, stopped or gives up its turn.
func (w *Worker) carryOut(ctx context.Context, j job, box sqlcgen.Mailbox, run sqlcgen.GetRunRow) error {
	session, inbox, err := w.open(ctx, box, false)
	if err != nil {
		return err
	}
	defer session.Close()
	if int64(inbox.UIDValidity) != run.UidValidity {
		return errRunOutdated
	}
	if run.TargetFolder != nil {
		if !session.MoveSupported() {
			return mailbox.ErrMoveMissing
		}
		folders, err := session.Folders()
		if err != nil {
			return err
		}
		if mailbox.TrashOrJunk(folders, *run.TargetFolder) {
			return errFolderNotAllowed
		}
	}
	processed := run.ProcessedCount
	for turns := 0; ; turns++ {
		mails, err := db.InUser(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) ([]sqlcgen.NextRunMailsRow, error) {
			return q.NextRunMails(ctx, sqlcgen.NextRunMailsParams{
				UserID: j.userID, RunID: j.id, States: []string{runWaiting, runChanging}, MaxRows: cleanupBatch,
			})
		})
		if err != nil {
			return err
		}
		if len(mails) == 0 {
			return w.endRun(ctx, j, run, "done", "")
		}
		if turns == turnBatches || ctx.Err() != nil {
			return w.deferRun(ctx, j)
		}
		uids := make([]uint32, len(mails))
		for i, m := range mails {
			uids[i] = uint32(m.Uid) //nolint:gosec // A UID has 32 bits.
		}
		headers, err := session.Headers(uids)
		if err != nil {
			return err
		}
		b := runBatch{states: sqlcgen.SetRunMailsParams{UserID: j.userID}}
		b.plan(mails, headers, run.Kind)
		if run.SortByService {
			if err := w.planRunBatch(ctx, j, session, run, mails, headers, &b); err != nil {
				return err
			}
		}
		state, err := w.carryOutBatch(ctx, j, session, run, &b, processed)
		if db.IsNoRows(err) {
			// Stopped before the batch began, another turn is further, or the mailbox is gone.
			state, err = "stopped", nil
		}
		if err != nil {
			return err
		}
		processed += b.processed
		w.publish(ctx, j.userID, events.Cleanup)
		if state != "running" {
			release, done := detached(ctx)
			defer done()
			return db.InActiveTx(release, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
				return q.ReleaseRun(release, sqlcgen.ReleaseRunParams{UserID: j.userID, ID: j.id})
			})
		}
	}
}

// changeRunGroup records intent only for the destination about to be changed.
// A stop after a lost response must leave later groups outside the undo.
func (w *Worker) changeRunGroup(ctx context.Context, j job, session *mailbox.Session, run sqlcgen.GetRunRow, b *runBatch, folder string, indexes []int) error {
	var ids []uint32
	begun := sqlcgen.SetRunMailsParams{UserID: j.userID}
	for _, ix := range indexes {
		ids = append(ids, b.change[ix])
		i := b.changingIx[ix]
		begun.Ids = append(begun.Ids, b.states.Ids[i])
		begun.States = append(begun.States, runChanging)
		begun.WasUnreads = append(begun.WasUnreads, b.states.WasUnreads[i])
	}
	if err := db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		if _, err := q.LockRunningRun(ctx, sqlcgen.LockRunningRunParams{UserID: j.userID, ID: j.id}); err != nil {
			return err
		}
		return q.SetRunMails(ctx, begun)
	}); err != nil {
		return err
	}
	if run.Kind == rules.MarkRead || run.AlsoMarkRead {
		if err := session.MarkRead(ids); err != nil {
			return err
		}
	}
	if folder != "" {
		return session.Move(ids, folder)
	}
	return nil
}

// carryOutBatch marks a batch as begun, changes the mails and stores what became of them. It returns
// the state of the run, which the person may have changed meanwhile.
func (w *Worker) carryOutBatch(ctx context.Context, j job, session *mailbox.Session, run sqlcgen.GetRunRow, b *runBatch, processed int32) (string, error) {
	if b.targets == nil {
		indexes := make([]int, len(b.change))
		for i := range indexes {
			indexes[i] = i
		}
		b.targets = map[string][]int{deref(run.TargetFolder): indexes}
	}
	for folder, indexes := range b.targets {
		if err := w.changeRunGroup(ctx, j, session, run, b, folder, indexes); err != nil {
			return "", err
		}
	}
	for _, i := range b.changingIx {
		b.states.States[i] = runChanged
	}

	ctx, cancel := detached(ctx)
	defer cancel()
	changed := make([]int64, len(b.change))
	for i, u := range b.change {
		changed[i] = int64(u)
	}
	var state string
	err := db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		if err := q.SetRunMails(ctx, b.states); err != nil {
			return err
		}
		var err error
		state, err = q.AdvanceRun(ctx, sqlcgen.AdvanceRunParams{
			UserID: j.userID, ID: j.id, ExpectedProcessed: processed, Processed: b.processed, Skipped: b.skipped,
			LeaseExpiresAt: ptr(w.Now().Add(mailboxLease)),
		})
		if err != nil {
			return err
		}
		if run.Kind == rules.MarkRead || run.AlsoMarkRead {
			if err := q.SetRunMessagesSeen(ctx, sqlcgen.SetRunMessagesSeenParams{
				UserID: j.userID, MailboxID: j.mailboxID, UidValidity: run.UidValidity, Uids: changed,
			}); err != nil {
				return err
			}
			if err := q.SetScanMailsSeen(ctx, sqlcgen.SetScanMailsSeenParams{
				UserID: j.userID, MailboxID: j.mailboxID, UidValidity: run.UidValidity, Uids: changed,
			}); err != nil {
				return err
			}
		}
		left := b.gone
		if run.TargetFolder != nil {
			left = slices.Concat(left, changed)
		}
		if err := q.SetRunMessagesMoved(ctx, sqlcgen.SetRunMessagesMovedParams{
			UserID: j.userID, MailboxID: j.mailboxID, UidValidity: run.UidValidity, Uids: left,
		}); err != nil {
			return err
		}
		return q.DeleteMovedScanMails(ctx, sqlcgen.DeleteMovedScanMailsParams{
			UserID: j.userID, MailboxID: j.mailboxID, UidValidity: run.UidValidity, Uids: left,
		})
	})
	return state, err
}

func ptr[T any](v T) *T { return &v }

// returnRun puts every mail of a run back that can be found. The rest is lost.
func (w *Worker) returnRun(ctx context.Context, j job, box sqlcgen.Mailbox, run sqlcgen.GetRunRow) error {
	mails, err := db.InUser(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) ([]sqlcgen.NextRunMailsRow, error) {
		return q.NextRunMails(ctx, sqlcgen.NextRunMailsParams{
			UserID: j.userID, RunID: j.id, States: []string{runReturning}, MaxRows: maxReturning,
		})
	})
	if err != nil {
		return err
	}
	marked := run.Kind == rules.MarkRead || run.AlsoMarkRead
	work := &returning{}
	groups := map[string][]back{}
	for _, m := range mails {
		folder := deref(run.TargetFolder)
		if m.Target != nil {
			folder = *m.Target
		}
		groups[folder] = append(groups[folder], back{id: m.ID, hash: m.MessageIDHash, wasUnread: marked && m.WasUnread, unique: run.SortByService})
	}
	set := func(q *sqlcgen.Queries, ids []uuid.UUID, state string) error {
		return q.SetRunMailStates(ctx, sqlcgen.SetRunMailStatesParams{UserID: j.userID, Ids: ids, State: state})
	}
	work.done = func(ids []uuid.UUID) error {
		ctx, cancel := detached(ctx)
		defer cancel()
		return db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
			if err := set(q, ids, runReturned); err != nil {
				return err
			}
			return q.AdvanceRunUndo(ctx, sqlcgen.AdvanceRunUndoParams{
				UserID: j.userID, ID: j.id, Undone: int32(len(ids)), LeaseExpiresAt: ptr(w.Now().Add(mailboxLease)), //nolint:gosec // At most a batch.
			})
		})
	}
	work.renew = func([]back) error {
		w.publish(ctx, j.userID, events.Cleanup)
		return db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
			return q.RenewRunLease(ctx, sqlcgen.RenewRunLeaseParams{UserID: j.userID, ID: j.id, LeaseExpiresAt: ptr(w.Now().Add(mailboxLease))})
		})
	}
	if len(groups) > 0 {
		session, err := w.signIn(ctx, box)
		if err != nil {
			return err
		}
		defer session.Close()
		if run.SortByService {
			if _, err := session.SelectInbox(true); err != nil {
				return err
			}
			var hashes [][]byte
			for _, m := range mails {
				hashes = append(hashes, m.MessageIDHash)
			}
			work.inbox = map[string]bool{}
			if err := session.Find(hashes, func(found []mailbox.Found) error {
				for _, f := range found {
					work.inbox[string(f.Hash)] = true
				}
				return nil
			}); err != nil {
				return err
			}
		}
		var left []back
		for folder, group := range groups {
			work.left = group
			if folder != "" {
				work.from = &folder
			}
			if err := work.run(session); err != nil {
				return err
			}
			left = append(left, work.left...)
		}
		work.left = left
	}
	release, done := detached(ctx)
	defer done()
	err = db.InActiveTx(release, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		if err := set(q, leftIDs(work.left), runLost); err != nil {
			return err
		}
		if err := q.FinishRunUndo(release, sqlcgen.FinishRunUndoParams{UserID: j.userID, ID: j.id, State: undoDone}); err != nil {
			return err
		}
		_, err := q.SyncMailboxNow(release, sqlcgen.SyncMailboxNowParams{UserID: j.userID, ID: j.mailboxID, Now: w.Now()})
		return err
	})
	w.publish(release, j.userID, events.Cleanup)
	return err
}

func runLayout(s *mailbox.Session, box sqlcgen.Mailbox, run sqlcgen.GetRunRow) (services.Layout, error) {
	if !s.MoveSupported() {
		return services.Layout{}, mailbox.ErrMoveMissing
	}
	if !box.SortByService || deref(box.ArchiveFolder) != deref(run.TargetFolder) {
		return services.Layout{}, errRunOutdated
	}
	folders, err := s.Folders()
	if err != nil {
		return services.Layout{}, err
	}
	return services.Inspect(s, folders, deref(box.ArchiveFolder))
}

func (w *Worker) resolveRun(ctx context.Context, j job, s *mailbox.Session, box sqlcgen.Mailbox, run sqlcgen.GetRunRow) (bool, error) {
	rows, err := db.InUser(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) ([]sqlcgen.UnresolvedRunMailsRow, error) {
		return q.UnresolvedRunMails(ctx, sqlcgen.UnresolvedRunMailsParams{UserID: j.userID, RunID: j.id})
	})
	if err != nil || len(rows) == 0 {
		return true, err
	}
	layout, err := runLayout(s, box, run)
	if err != nil {
		return false, err
	}
	var ids []uint32
	for _, m := range rows {
		ids = append(ids, uint32(m.Uid)) //nolint:gosec // IMAP UIDs have 32 bits.
	}
	headers, err := s.Headers(ids)
	if err != nil {
		return false, err
	}
	err = db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		ds, err := Routes(ctx, q, box, headers, layout)
		if err != nil {
			return err
		}
		p := sqlcgen.SetRunTargetsParams{UserID: j.userID, RunID: j.id}
		for i, m := range rows {
			d, ok := ds[ids[i]]
			if !ok {
				return errRunOutdated
			}
			p.Ids = append(p.Ids, m.ID)
			p.Targets = append(p.Targets, d.Folder)
			p.Creates = append(p.Creates, d.Create)
		}
		return q.SetRunTargets(ctx, p)
	})
	return false, err
}

func (w *Worker) planRunBatch(ctx context.Context, j job, s *mailbox.Session, run sqlcgen.GetRunRow, mails []sqlcgen.NextRunMailsRow, headers []mailbox.Header, b *runBatch) error {
	box, _, err := w.load(ctx, j.userID, j.mailboxID)
	if err != nil {
		return err
	}
	layout, err := runLayout(s, box, run)
	if err != nil {
		return err
	}
	ds, err := db.InUser(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) (map[uint32]services.Destination, error) {
		return Routes(ctx, q, box, headers, layout)
	})
	if err != nil {
		return err
	}
	if err := b.reconcileTargets(s, run, mails, layout); err != nil {
		return err
	}
	b.targets = map[string][]int{}
	for i, ix := range b.changingIx {
		m, uid := mails[ix], b.change[i]
		d, ok := ds[uid]
		if !ok || d.Folder != deref(m.Target) || d.Create && !m.CreateFolder {
			return errRunOutdated
		}
		b.targets[d.Folder] = append(b.targets[d.Folder], i)
	}
	if err := db.InActiveTx(ctx, w.Pool, j.userID, func(q *sqlcgen.Queries) error {
		_, e := q.LockRunningRun(ctx, sqlcgen.LockRunningRunParams{UserID: j.userID, ID: j.id})
		return e
	}); err != nil {
		return err
	}
	for folder, indexes := range b.targets {
		uid := b.change[indexes[0]]
		if !ds[uid].Create {
			continue
		}
		archive := deref(box.ArchiveFolder)
		name, ok := strings.CutPrefix(folder, archive+layout.Separator)
		if !ok {
			return errRunOutdated
		}
		created, err := s.CreateFolder(archive, name)
		if err != nil {
			return err
		}
		layout, err = runLayout(s, box, run)
		if err != nil {
			return err
		}
		after, e := layout.Resolve(archive, name)
		if e != nil || created != folder || after.Folder != folder || after.Create {
			return errRunOutdated
		}
	}
	return nil
}

// A group records intent before MOVE. A missing source UID alone
// cannot establish which of the destination groups the server processed.
func (b *runBatch) reconcileTargets(s *mailbox.Session, run sqlcgen.GetRunRow, mails []sqlcgen.NextRunMailsRow, layout services.Layout) error {
	groups := map[string][]int{}
	for i, m := range mails {
		if b.states.States[i] == runChanged && m.State == runChanging {
			groups[deref(m.Target)] = append(groups[deref(m.Target)], i)
		}
	}
	if len(groups) == 0 {
		return nil
	}
	for folder, indexes := range groups {
		var page []sqlcgen.SortPageRow
		claims := map[string]int{}
		for _, i := range indexes {
			hash := mails[i].MessageIDHash
			claims[string(hash)]++
			page = append(page, sqlcgen.SortPageRow{MessageIDHash: hash})
		}
		var matches map[string][]mailbox.Found
		if mailbox.CanFile(layout.Folders, folder) {
			var err error
			matches, err = (&sortBatch{s: s}).matches(folder, page)
			if err != nil {
				return err
			}
		}
		for key, i := range indexes {
			hash := page[key].MessageIDHash
			if claims[string(hash)] != 1 || len(matches[string(hash)]) != 1 {
				b.states.States[i] = runSkipped
				b.skipped++
			}
		}
	}
	inbox, err := s.SelectInbox(false)
	if err != nil {
		return err
	}
	if int64(inbox.UIDValidity) != run.UidValidity {
		return errRunOutdated
	}
	return nil
}
