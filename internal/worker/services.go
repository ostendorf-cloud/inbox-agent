// SPDX-License-Identifier: Elastic-2.0

package worker

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/services"
	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
)

func (w *Worker) names(ctx context.Context, box sqlcgen.Mailbox, headers []mailbox.Header) map[string]string {
	if !box.SortByService || w.Triage == nil {
		return nil
	}
	pending := map[string]triage.ServiceHint{}
	var keys []string
	for _, h := range headers {
		g, ok := services.Identify(h.SenderAddress)
		if !ok || g.Person || g.Key != "domain:"+g.Name || h.TooLarge {
			continue
		}
		if _, exists := pending[g.Key]; exists {
			continue
		}
		display := h.SenderName
		if strings.Contains(display, "@") {
			display = ""
		}
		pending[g.Key] = triage.ServiceHint{Domain: g.Name, Display: display}
		keys = append(keys, g.Key)
		if len(keys) == 20 {
			break
		}
	}
	if len(keys) == 0 {
		return nil
	}
	known, err := db.InUser(ctx, w.Pool, box.UserID, func(q *sqlcgen.Queries) ([]string, error) {
		return q.KnownServiceKeys(ctx, sqlcgen.KnownServiceKeysParams{UserID: box.UserID, MailboxID: box.ID, Keys: keys})
	})
	if err != nil {
		return nil
	}
	var hints []triage.ServiceHint
	for _, k := range keys {
		if !slices.Contains(known, k) {
			hints = append(hints, pending[k])
		}
	}
	if len(hints) == 0 {
		return nil
	}
	ticket, ok := w.Triage.Prepare(ctx, box.UserID)
	if !ok {
		return nil
	}
	return w.Triage.ServiceNames(ctx, ticket, hints)
}

// ObserveKnown fills the initial preview from retained headers on an upgraded mailbox.
func ObserveKnown(ctx context.Context, q *sqlcgen.Queries, box sqlcgen.Mailbox, now time.Time) error {
	p := sqlcgen.KnownServiceMailParams{UserID: box.UserID, MailboxID: box.ID, Since: now.Add(-Retention)}
	for {
		rows, err := q.KnownServiceMail(ctx, p)
		if err != nil {
			return err
		}
		page := sqlcgen.ObserveHeadersParams{UserID: box.UserID, MailboxID: box.ID}
		for _, m := range rows {
			p.AfterID = m.ID
			if len(m.MessageIDHash) == 32 {
				addObservation(&page, m.CreatedAt, m.SenderAddress, m.MessageIDHash, nil)
			}
		}
		if len(page.Senders) > 0 {
			if err := q.ObserveHeaders(ctx, page); err != nil {
				return err
			}
		}
		if len(rows) < 200 {
			return nil
		}
	}
}
