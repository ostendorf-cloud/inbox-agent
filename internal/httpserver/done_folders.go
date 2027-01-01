// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/db"
	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"
	"github.com/ostendorf-cloud/inbox-agent/internal/events"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/rules"
)

var (
	errRuleLimit      = refuse(http.StatusConflict, gen.ProblemCodeRuleLimit, "A person has at most 200 rules")
	errNotConvertible = refuse(http.StatusConflict, gen.ProblemCodeNotConvertible, "Only a move with one full sender or List-Id can change its time")
	errAmbiguous      = refuse(http.StatusConflict, gen.ProblemCodeSavedEntryAmbiguous, "Several rules move this mail. Change them in the list of rules")
	errEntryChanged   = refuse(http.StatusConflict, gen.ProblemCodeDestinationChanged, "The entry changed. Try again")
)

// entryExists refuses to change a saved entry that the request did not name.
func entryExists(saved gen.SavedEntry) error {
	return &problemError{
		status: http.StatusConflict, code: gen.ProblemCodeSavedEntryExists,
		title: "Another folder is already saved for this mail", saved: &saved,
	}
}

func savedFolder(id uuid.UUID) gen.SavedEntry {
	return gen.SavedEntry{Kind: gen.SavedEntryKindDoneFolder, Id: id}
}

func savedRule(id uuid.UUID) gen.SavedEntry {
	return gen.SavedEntry{Kind: gen.SavedEntryKindRule, Id: id}
}

// liveFolders asks the mail server for its folders and whether it can move mail.
func (a *api) liveFolders(ctx context.Context, box sqlcgen.Mailbox) ([]mailbox.Folder, bool, error) {
	ctx, cancel := context.WithTimeout(ctx, liveTimeout)
	defer cancel()
	session, err := a.live(ctx, box)
	if err != nil {
		return nil, false, err
	}
	defer session.Close()
	folders, err := session.Folders()
	if err != nil {
		return nil, false, mailError(err)
	}
	return folders, session.MoveSupported(), nil
}

// canMoveTo refuses a folder that the mail server cannot move mail into now.
func (a *api) canMoveTo(ctx context.Context, id uuid.UUID, folder string) error {
	box, err := a.mailbox(ctx, id)
	if err != nil {
		return err
	}
	folders, move, err := a.liveFolders(ctx, box)
	switch {
	case err != nil:
		return err
	case !move:
		return refuse(http.StatusConflict, gen.ProblemCodeMoveNotSupported, "The server cannot move mail")
	case mailbox.TrashOrJunk(folders, folder):
		return errFolderNotAllowed
	case !mailbox.CanFile(folders, folder):
		return refuse(http.StatusConflict, gen.ProblemCodeFolderUnavailable, "The folder does not exist or cannot hold mail")
	}
	return nil
}

func (a *api) remember(ctx context.Context, q *sqlcgen.Queries, box uuid.UUID, key rules.Key, folder string) (uuid.UUID, error) {
	return q.SaveDoneFolder(ctx, sqlcgen.SaveDoneFolderParams{
		ID: uuid.Must(uuid.NewV7()), UserID: a.user(ctx), MailboxID: box, KeyKind: key.Kind, KeyValue: key.Value, Folder: folder,
	})
}

func (a *api) forget(ctx context.Context, q *sqlcgen.Queries, id uuid.UUID) error {
	n, err := q.DeleteDoneFolder(ctx, sqlcgen.DeleteDoneFolderParams{UserID: a.user(ctx), ID: id})
	if err == nil && n == 0 {
		return errNotFound
	}
	return err
}

// arrival puts the wanted rule first. The one rule that says the same about the same mail is changed
// in place of adding a second one, and keeps what only a rule has. It returns the id of the rule.
func (a *api) arrival(ctx context.Context, q *sqlcgen.Queries, before []rules.Rule, want rules.Rule, on bool) ([]rules.Rule, uuid.UUID, error) {
	user := a.user(ctx)
	key, ok := want.Key()
	if !ok {
		return nil, uuid.Nil, errNotConvertible
	}
	same := rules.WithKey(before, want.MailboxID, key)
	rest := before
	switch len(same) {
	case 0:
		if len(before) >= rules.Limit {
			return nil, uuid.Nil, errRuleLimit
		}
		want.ID = uuid.Must(uuid.NewV7())
		if err := a.insertRule(ctx, q, want); err != nil {
			return nil, uuid.Nil, err
		}
	case 1:
		folder := want.Folder
		want = same[0]
		if want.Folder != folder {
			want.Folder = folder
			if err := a.replaceRule(ctx, q, want); err != nil {
				return nil, uuid.Nil, err
			}
		}
		rest = slices.DeleteFunc(slices.Clone(before), func(r rules.Rule) bool { return r.ID == want.ID })
	default:
		return nil, uuid.Nil, errAmbiguous
	}
	if on {
		if err := q.SwitchRuleOn(ctx, sqlcgen.SwitchRuleOnParams{UserID: user, ID: want.ID}); err != nil {
			return nil, uuid.Nil, err
		}
	}
	return append([]rules.Rule{want}, rest...), want.ID, nil
}

// rememberChoice saves what the person chose in the picker, in the transaction of their Done action.
func (a *api) rememberChoice(ctx context.Context, q *sqlcgen.Queries, m sqlcgen.GetMessageRow, choice gen.DoneChoice) (gen.SavedEntry, error) {
	key, ok := rules.MailKey(m.ListID, m.SenderAddress)
	if !ok {
		return gen.SavedEntry{}, errNotConvertible
	}
	if value(choice.Timing) != string(gen.Arrival) {
		id, err := a.remember(ctx, q, m.MailboxID, key, choice.Folder)
		if err != nil || choice.Replaces == nil {
			return savedFolder(id), err
		}
		remove, after := a.dropRule(ctx, *choice.Replaces)
		return savedFolder(id), a.applyRules(ctx, q, func(q *sqlcgen.Queries, before []rules.Rule) ([]rules.Rule, error) {
			if !slices.ContainsFunc(rules.WithKey(before, m.MailboxID, key), func(r rules.Rule) bool { return r.ID == *choice.Replaces }) {
				return nil, errEntryChanged
			}
			return remove(q, before)
		}, after)
	}
	want, err := rememberedRule(key, m.MailboxID, choice.Folder, value(m.Category))
	if err != nil {
		return gen.SavedEntry{}, err
	}
	if choice.Replaces != nil {
		if m.PreferenceID == nil || *m.PreferenceID != *choice.Replaces {
			return gen.SavedEntry{}, errEntryChanged
		}
		if err := a.forget(ctx, q, *choice.Replaces); err != nil {
			return gen.SavedEntry{}, err
		}
	}
	var id uuid.UUID
	err = a.applyRules(ctx, q, func(q *sqlcgen.Queries, before []rules.Rule) ([]rules.Rule, error) {
		sorting, rule, err := a.arrival(ctx, q, before, want, true)
		id = rule
		return sorting, err
	}, nil)
	return savedRule(id), err
}

func rememberedRule(key rules.Key, box uuid.UUID, folder, category string) (rules.Rule, error) {
	rule, err := key.Remembered(box, folder, category)
	if _, wrong := errors.AsType[rules.Invalid](err); wrong {
		return rules.Rule{}, errNotConvertible
	}
	return rule, err
}

// validTiming refuses a timing that needs more of the request than it has.
func validTiming(choices []gen.DoneChoice) error {
	for _, c := range choices {
		single := len(choices) == 1 && c.Remember != nil && *c.Remember && c.Override != nil && *c.Override
		if c.Timing != nil && !c.Timing.Valid() {
			return invalid("The timing is not one of the list.")
		}
		if !single && (value(c.Timing) == string(gen.Arrival) || c.Replaces != nil) {
			return invalid("Moving new mail on arrival needs one message with override and remember.")
		}
	}
	return nil
}

func toDoneFolder(f sqlcgen.GetDoneFolderRow) gen.DoneFolder {
	return gen.DoneFolder{
		Id: f.ID, MailboxId: f.MailboxID, KeyKind: gen.DoneFolderKeyKind(f.KeyKind), KeyValue: f.KeyValue, Folder: f.Folder, Enabled: f.Enabled,
	}
}

func (a *api) doneFolder(ctx context.Context, id uuid.UUID) (sqlcgen.GetDoneFolderRow, error) {
	var out sqlcgen.GetDoneFolderRow
	err := a.tx(ctx, func(q *sqlcgen.Queries) error {
		var err error
		out, err = q.GetDoneFolder(ctx, sqlcgen.GetDoneFolderParams{UserID: a.user(ctx), ID: id})
		return err
	})
	return out, found(err)
}

// ListDoneFolders implements gen.StrictServerInterface.
func (a *api) ListDoneFolders(ctx context.Context, r gen.ListDoneFoldersRequestObject) (gen.ListDoneFoldersResponseObject, error) {
	limit, before := defaultLimit, uuid.Max
	if r.Params.Limit != nil {
		limit = *r.Params.Limit
	}
	if limit < 1 || limit > 100 {
		return nil, errInvalid
	}
	if r.Params.Cursor != nil {
		raw, err := base64.RawURLEncoding.DecodeString(*r.Params.Cursor)
		if err != nil {
			return nil, errInvalid
		}
		if before, err = uuid.ParseBytes(raw); err != nil {
			return nil, errInvalid
		}
	}
	var rows []sqlcgen.ListDoneFoldersRow
	if err := a.tx(ctx, func(q *sqlcgen.Queries) error {
		var err error
		rows, err = q.ListDoneFolders(ctx, sqlcgen.ListDoneFoldersParams{
			UserID: a.user(ctx), BeforeID: before, MaxRows: int32(limit) + 1, //nolint:gosec // At most 101.
		})
		return err
	}); err != nil {
		return nil, err
	}
	out := gen.ListDoneFolders200JSONResponse{Items: []gen.DoneFolder{}}
	if len(rows) > limit {
		rows = rows[:limit]
		next := base64.RawURLEncoding.EncodeToString([]byte(rows[limit-1].ID.String()))
		out.NextCursor = &next
	}
	for _, f := range rows {
		out.Items = append(out.Items, toDoneFolder(sqlcgen.GetDoneFolderRow(f)))
	}
	return out, nil
}

// GetDoneFolder implements gen.StrictServerInterface.
func (a *api) GetDoneFolder(ctx context.Context, r gen.GetDoneFolderRequestObject) (gen.GetDoneFolderResponseObject, error) {
	f, err := a.doneFolder(ctx, r.DoneFolderId)
	if err != nil {
		return nil, err
	}
	return gen.GetDoneFolder200JSONResponse(toDoneFolder(f)), nil
}

func folderName(folder *string, kept string) (string, error) {
	if folder == nil {
		return kept, nil
	}
	if strings.TrimSpace(*folder) == "" || utf8.RuneCountInString(*folder) > 500 || strings.EqualFold(*folder, "INBOX") {
		return "", invalid("The folder cannot be used.")
	}
	return *folder, nil
}

// UpdateDoneFolder implements gen.StrictServerInterface.
func (a *api) UpdateDoneFolder(ctx context.Context, r gen.UpdateDoneFolderRequestObject) (gen.UpdateDoneFolderResponseObject, error) {
	b := r.Body
	if b.Folder == nil && b.Enabled == nil {
		return nil, invalid("Send a folder or a state.")
	}
	f, err := a.doneFolder(ctx, r.DoneFolderId)
	if err != nil {
		return nil, err
	}
	folder, err := folderName(b.Folder, f.Folder)
	if err != nil {
		return nil, err
	}
	if b.Folder != nil || *b.Enabled {
		if err := a.canMoveTo(ctx, f.MailboxID, folder); err != nil {
			return nil, err
		}
	}
	user := a.user(ctx)
	var changed sqlcgen.UpdateDoneFolderRow
	err = a.tx(ctx, func(q *sqlcgen.Queries) error {
		if err := q.LockUser(ctx, user); err != nil {
			return err
		}
		now, err := q.GetDoneFolder(ctx, sqlcgen.GetDoneFolderParams{UserID: user, ID: f.ID})
		if err != nil {
			return found(err)
		}
		if b.Folder == nil {
			// The folder that was checked is the one that is switched on.
			if b.Enabled != nil && *b.Enabled && now.Folder != folder {
				return errEntryChanged
			}
			folder = now.Folder
		}
		enabled := now.Enabled
		if b.Enabled != nil {
			enabled = *b.Enabled
		}
		changed, err = q.UpdateDoneFolder(ctx, sqlcgen.UpdateDoneFolderParams{UserID: user, ID: f.ID, Folder: folder, Enabled: enabled})
		return err
	})
	if err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return gen.UpdateDoneFolder200JSONResponse(toDoneFolder(sqlcgen.GetDoneFolderRow(changed))), nil
}

// DeleteDoneFolder implements gen.StrictServerInterface.
func (a *api) DeleteDoneFolder(ctx context.Context, r gen.DeleteDoneFolderRequestObject) (gen.DeleteDoneFolderResponseObject, error) {
	if err := a.tx(ctx, func(q *sqlcgen.Queries) error { return a.forget(ctx, q, r.DoneFolderId) }); err != nil {
		return nil, err
	}
	a.publish(ctx, events.Messages)
	return gen.DeleteDoneFolder204Response{}, nil
}

// ConvertDoneFolder implements gen.StrictServerInterface.
func (a *api) ConvertDoneFolder(ctx context.Context, r gen.ConvertDoneFolderRequestObject) (gen.ConvertDoneFolderResponseObject, error) {
	f, err := a.doneFolder(ctx, r.DoneFolderId)
	if err != nil {
		return nil, err
	}
	folder, err := folderName(r.Body.Folder, f.Folder)
	if err != nil {
		return nil, err
	}
	want, err := rememberedRule(rules.Key{Kind: f.KeyKind, Value: f.KeyValue}, f.MailboxID, folder, "")
	if err != nil {
		return nil, err
	}
	if err := a.canMoveTo(ctx, f.MailboxID, folder); err != nil {
		return nil, err
	}
	user := a.user(ctx)
	var id uuid.UUID
	err = a.changeRules(ctx, func(q *sqlcgen.Queries, before []rules.Rule) ([]rules.Rule, error) {
		now, err := q.GetDoneFolder(ctx, sqlcgen.GetDoneFolderParams{UserID: user, ID: f.ID})
		if err != nil {
			return nil, found(err)
		}
		if now != f {
			return nil, errEntryChanged
		}
		key, _ := want.Key()
		if same := rules.WithKey(before, f.MailboxID, key); len(same) == 1 && (same[0].Folder != folder || f.Enabled && !same[0].Automatic) &&
			(r.Body.Replaces == nil || *r.Body.Replaces != same[0].ID) {
			return nil, entryExists(savedRule(same[0].ID))
		}
		sorting, rule, err := a.arrival(ctx, q, before, want, f.Enabled)
		if err != nil {
			return nil, err
		}
		id = rule
		return sorting, a.forget(ctx, q, f.ID)
	}, nil)
	if err != nil {
		return nil, err
	}
	return gen.ConvertDoneFolder200JSONResponse(savedRule(id)), nil
}

// ConvertRule implements gen.StrictServerInterface.
func (a *api) ConvertRule(ctx context.Context, r gen.ConvertRuleRequestObject) (gen.ConvertRuleResponseObject, error) {
	rule, err := a.rule(ctx, r.RuleId)
	if err != nil {
		return nil, err
	}
	key, ok := rule.Key()
	if !ok {
		return nil, errNotConvertible
	}
	folder, err := folderName(r.Body.Folder, rule.Folder)
	if err != nil {
		return nil, err
	}
	if err := a.canMoveTo(ctx, rule.MailboxID, folder); err != nil {
		return nil, err
	}
	var id uuid.UUID
	remove, after := a.dropRule(ctx, rule.ID)
	err = a.changeRules(ctx, func(q *sqlcgen.Queries, before []rules.Rule) ([]rules.Rule, error) {
		i, err := indexOf(before, rule.ID)
		if err != nil {
			return nil, err
		}
		if now := before[i]; now.MailboxID != rule.MailboxID || now.Conditions != rule.Conditions || now.Action != rule.Action || now.Folder != rule.Folder {
			return nil, errEntryChanged
		}
		existing, err := q.FindDoneFolder(ctx, sqlcgen.FindDoneFolderParams{UserID: a.user(ctx), MailboxID: rule.MailboxID, KeyKind: key.Kind, KeyValue: key.Value})
		if err != nil && !db.IsNoRows(err) {
			return nil, err
		}
		if err == nil && (existing.Folder != folder || !existing.Enabled) && (r.Body.Replaces == nil || *r.Body.Replaces != existing.ID) {
			return nil, entryExists(savedFolder(existing.ID))
		}
		if id, err = a.remember(ctx, q, rule.MailboxID, key, folder); err != nil {
			return nil, err
		}
		return remove(q, before)
	}, after)
	if err != nil {
		return nil, err
	}
	return gen.ConvertRule200JSONResponse(savedFolder(id)), nil
}
