// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"fmt"
	"maps"
	"net/http"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/api/gen"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailstub"
)

const billing = "billing@cloud.example"

// letter puts a mail of the sender into the inbox, of a list when one is named.
func (e *env) letter(sender, list, subject string) {
	e.t.Helper()
	raw := "From: " + sender + "\nSubject: " + subject + "\nMessage-ID: <" + subject + "@example.net>\n"
	if list != "" {
		raw += "List-ID: <" + list + ">\n"
	}
	if _, err := e.mail.Append(mailstub.Inbox, []byte(raw+"\nx\n"), e.clock.Now()); err != nil {
		e.t.Fatal(err)
	}
}

// choice is a deliberate choice of the picker for one mail.
func choice(folder string, more map[string]any) map[string]any {
	out := map[string]any{"folder": folder, "override": true, "remember": true}
	for k, v := range more {
		out[k] = v
	}
	return out
}

func finishing(id uuid.UUID, done map[string]any) map[string]any {
	return map[string]any{"message_ids": []uuid.UUID{id}, "kind": "move", "done": []any{done}}
}

// finish confirms Done for the mail with the subject.
func (c *browser) finish(subject string, done map[string]any) gen.Result {
	c.e.t.Helper()
	var out gen.ResultList
	c.call(http.MethodPost, "/v1/actions", finishing(c.messages()[subject].Id, done), http.StatusOK, &out)
	if len(out.Items) != 1 || out.Items[0].Result != gen.ResultResultConfirmed {
		c.e.t.Fatalf("%s: %+v", subject, out.Items)
	}
	return out.Items[0]
}

func (c *browser) problem(method, path string, body any, status int, code gen.ProblemCode) gen.Problem {
	c.e.t.Helper()
	var problem gen.Problem
	c.call(method, path, body, status, &problem)
	if problem.Code != code {
		c.e.t.Errorf("%s %s: %s, want %s", method, path, problem.Code, code)
	}
	return problem
}

func (c *browser) doneFolders(query string) gen.DoneFolderPage {
	c.e.t.Helper()
	var out gen.DoneFolderPage
	c.call(http.MethodGet, "/v1/done-folders"+query, nil, http.StatusOK, &out)
	return out
}

func donePath(id uuid.UUID) string { return "/v1/done-folders/" + id.String() }
func rulePath(id uuid.UUID) string { return "/v1/rules/" + id.String() }

// saved describes both collections: folders for Done, then the rules in their order.
func (c *browser) saved() []string {
	c.e.t.Helper()
	out := []string{}
	for _, f := range c.doneFolders("").Items {
		out = append(out, fmt.Sprintf("done %s %s %s %v", f.KeyKind, f.KeyValue, f.Folder, f.Enabled))
	}
	for _, r := range c.rules() {
		out = append(out, fmt.Sprintf("rule %s%s%s %s %v", deref(r.Sender), deref(r.ListId), deref(r.Subject), deref(r.TargetFolder), r.Automatic))
	}
	return out
}

func (c *browser) wantSaved(want ...string) {
	c.e.t.Helper()
	if diff := cmp.Diff(append([]string{}, want...), c.saved()); diff != "" {
		c.e.t.Errorf("saved:\n%s", diff)
	}
}

// A folder remembered without a timing is selected for the next Done and moves nothing by itself.
func TestRememberForDone(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{})
	e, c := a.e, a.c
	e.letter(billing, "", "First")
	e.letter(billing, "News.example", "Listed")
	e.sync()
	for _, subject := range []string{"First", "Listed"} {
		if d := c.messages()[subject].Done; d.Preference != nil || d.ArrivalRule != nil {
			t.Fatalf("%s: something is saved already: %+v", subject, d)
		}
	}
	first := c.finish("First", choice(folderGitHub, nil)).Saved
	c.finish("Listed", choice(mailstub.Archive, map[string]any{"timing": "finish"}))
	c.wantSaved("done list news.example Archive true", "done sender billing@cloud.example GitHub true")

	e.letter(billing, "", "Second")
	e.letter(billing, "news.example", "Listed again")
	e.sync()
	messages := c.messages()
	if d := messages["Second"].Done; d.Folder != folderGitHub || d.Source != gen.DoneSourceSender || d.Preference.Id != first.Id || !d.Preference.Enabled {
		t.Errorf("the sender: %+v %+v", d, d.Preference)
	}
	if d := messages["Listed again"].Done; d.Folder != mailstub.Archive || d.Source != gen.DoneSourceList || d.Preference.Id == first.Id {
		t.Errorf("the list: %+v %+v", d, d.Preference)
	}
	e.mails(map[string]int{mailstub.Inbox: 2, folderGitHub: 1, mailstub.Archive: 1})

	// Switched off it stays visible for the picker, and remembering again keeps its identity.
	c.call(http.MethodPatch, donePath(first.Id), map[string]any{"enabled": false}, http.StatusOK, nil)
	if d := c.messages()["Second"].Done; d.Source != gen.DoneSourceArchive || d.Preference == nil || d.Preference.Enabled {
		t.Errorf("switched off: %+v %+v", d, d.Preference)
	}
	// A choice for one mail leaves what is saved alone.
	c.finish("Second", map[string]any{"folder": folderGitHub, "override": true})
	c.wantSaved("done list news.example Archive true", "done sender billing@cloud.example GitHub false")
	e.letter(billing, "", "Third")
	e.sync()
	if again := c.finish("Third", choice(mailstub.Archive, nil)).Saved; again.Id != first.Id || again.Kind != gen.SavedEntryKindDoneFolder {
		t.Errorf("remembered again as %+v", again)
	}
	c.wantSaved("done list news.example Archive true", "done sender billing@cloud.example Archive true")
}

// A rule moves new mail only after the person chose that, never the mail that is there already.
func TestRememberForArrival(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{})
	e, c := a.e, a.c
	c.rule(map[string]any{"subject": "Bill", "mailbox_id": a.box.Id})
	e.letter(billing, "", "Bill 1")
	e.letter(billing, "", "Bill 2")
	e.sync()
	result := c.finish("Bill 1", choice(folderGitHub, map[string]any{"timing": "arrival"}))
	if result.Saved.Kind != gen.SavedEntryKindRule || c.rules()[0].Id != result.Saved.Id {
		t.Fatalf("saved %+v", result.Saved)
	}
	c.wantSaved("rule billing@cloud.example GitHub true", "rule Bill  false")
	e.sync()
	e.mails(map[string]int{mailstub.Inbox: 1, folderGitHub: 1})
	if got := proposal(c.messages()["Bill 2"]); got == "" {
		t.Error("the old mail has no proposal")
	}

	e.letter("other@cloud.example", "", "Bill 3")
	e.letter(billing, "", "Bill 4")
	e.sync()
	e.mails(map[string]int{mailstub.Inbox: 2, folderGitHub: 2})
	if n := e.count("SELECT count(*) FROM actions WHERE automatic AND state = 'done'"); n != 1 {
		t.Errorf("%d mails moved by themselves", n)
	}
	c.undo(gen.ResultResultUndoRequested, *result.ActionId)
	e.drain()
	e.mails(map[string]int{mailstub.Inbox: 3, folderGitHub: 1})

	// The same choice again changes the one rule and adds none.
	e.sync()
	again := c.finish("Bill 2", choice(mailstub.Archive, map[string]any{"timing": "arrival"}))
	if again.Saved.Id != result.Saved.Id {
		t.Error("a second rule for the same sender")
	}
	c.wantSaved("rule billing@cloud.example Archive true", "rule Bill  false")

	// The other timing for the same sender takes the place of the rule that the request names.
	c.finish("Bill 1", choice(mailstub.Archive, map[string]any{"replaces": again.Saved.Id}))
	c.wantSaved("done sender billing@cloud.example Archive true", "rule Bill  false")
	e.letter(billing, "", "Bill 5")
	e.sync()
	m := c.messages()["Bill 5"]
	if !m.InInbox || m.Done.Folder != mailstub.Archive {
		t.Errorf("after the change back: %+v", m.Done)
	}
	c.finish("Bill 5", choice(folderGitHub, map[string]any{"timing": "arrival", "replaces": m.Done.Preference.Id}))
	c.wantSaved("rule billing@cloud.example GitHub true", "rule Bill  false")
}

// Done names the rule that decides its folder once the rule for arrival is gone. The rule of the mail
// can be another one, which matches first and names no folder.
func TestOtherRuleOfDone(t *testing.T) {
	t.Parallel()
	move := func(sender, folder string) map[string]any {
		return map[string]any{"sender": sender, "action": "move", "target_folder": folder}
	}
	keep := map[string]any{"subject": "Bill", "action": "keep", "notify": true}
	for name, tc := range map[string]struct {
		rules          []map[string]any
		arrival, other int
		// after is what Done selects for the next mail, once a folder was remembered.
		after string
	}{
		"a rule that keeps, then a domain":     {[]map[string]any{keep, move("cloud.example", folderGitHub)}, -1, 1, folderGitHub},
		"a rule that keeps, then the sender":   {[]map[string]any{keep, move(billing, folderGitHub)}, 1, -1, mailstub.Archive},
		"the sender, then a rule for a domain": {[]map[string]any{move(billing, mailstub.Archive), move("cloud.example", folderGitHub)}, 0, 1, folderGitHub},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newAutomated(t, options{})
			e, c := a.e, a.c
			// A new rule goes to the end.
			ids := []uuid.UUID{}
			for _, r := range tc.rules {
				r = maps.Clone(r)
				r["mailbox_id"], r["category"] = a.box.Id, "info"
				ids = append(ids, c.rule(r).Id)
			}
			e.letter(billing, "", "Bill 1")
			e.sync()
			m := c.messages()["Bill 1"]
			if m.RuleId == nil || *m.RuleId != ids[0] {
				t.Errorf("the rule of the mail: %v", m.RuleId)
			}
			want := choice(mailstub.Archive, map[string]any{"timing": "finish"})
			switch d := m.Done; {
			case (d.ArrivalRule != nil) != (tc.arrival >= 0), (d.OtherRule != nil) != (tc.other >= 0):
				t.Fatalf("arrival %+v, other %+v", d.ArrivalRule, d.OtherRule)
			case d.ArrivalRule != nil && d.ArrivalRule.Id != ids[tc.arrival]:
				t.Errorf("arrival %+v", d.ArrivalRule)
			case d.OtherRule != nil && (d.OtherRule.Id != ids[tc.other] || d.OtherRule.Folder != folderGitHub):
				t.Errorf("other %+v", d.OtherRule)
			}
			if m.Done.ArrivalRule != nil {
				want["replaces"] = m.Done.ArrivalRule.Id
			}
			c.finish("Bill 1", want)
			e.letter(billing, "", "Bill 2")
			e.sync()
			if d := c.messages()["Bill 2"].Done; d.Folder != tc.after {
				t.Errorf("Done selects %q, want %q", d.Folder, tc.after)
			}
		})
	}
}

// What cannot be saved leaves no action behind either.
func TestRefusedArrivalMovesNothing(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{})
	e, c := a.e, a.c
	e.letter(billing, "", "One")
	e.letter(billing, "", "Two")
	e.sync()
	messages := c.messages()
	one := messages["One"].Id
	arrival := map[string]any{"timing": "arrival"}
	post := func(body map[string]any, status int, code gen.ProblemCode) {
		t.Helper()
		c.problem(http.MethodPost, "/v1/actions", body, status, code)
	}
	post(finishing(one, map[string]any{"folder": folderGitHub, "override": true, "timing": "arrival"}), http.StatusBadRequest, gen.ProblemCodeInvalidRequest)
	post(finishing(one, map[string]any{"folder": folderGitHub, "remember": true, "timing": "arrival"}), http.StatusBadRequest, gen.ProblemCodeInvalidRequest)
	post(finishing(one, choice(folderGitHub, map[string]any{"timing": "sometimes"})), http.StatusBadRequest, gen.ProblemCodeInvalidRequest)
	post(map[string]any{
		"message_ids": []uuid.UUID{one, messages["Two"].Id}, "kind": "move", "done": []any{choice(folderGitHub, arrival), choice(folderGitHub, arrival)},
	}, http.StatusBadRequest, gen.ProblemCodeInvalidRequest)
	post(finishing(one, choice(folderGitHub, map[string]any{"replaces": uuid.New()})), http.StatusConflict, gen.ProblemCodeDestinationChanged)
	post(finishing(one, choice(folderGitHub, map[string]any{"timing": "arrival", "replaces": uuid.New()})), http.StatusConflict, gen.ProblemCodeDestinationChanged)
	for _, folder := range []string{"missing", mailstub.Trash} {
		var out gen.ResultList
		c.call(http.MethodPost, "/v1/actions", finishing(one, choice(folder, arrival)), http.StatusOK, &out)
		if out.Items[0].Result != gen.ResultResultFolderUnavailable || out.Items[0].Saved != nil {
			t.Errorf("%s: %+v", folder, out.Items[0])
		}
	}
	c.wantSaved()

	twin := map[string]any{"sender": billing, "action": "move", "target_folder": folderGitHub, "mailbox_id": a.box.Id}
	c.rule(twin)
	c.rule(twin)
	post(finishing(one, choice(folderGitHub, arrival)), http.StatusConflict, gen.ProblemCodeSavedEntryAmbiguous)
	for _, r := range c.rules() {
		c.call(http.MethodDelete, rulePath(r.Id), nil, http.StatusNoContent, nil)
	}
	for i := range 200 {
		c.rule(map[string]any{"subject": fmt.Sprint("rule ", i)})
	}
	post(finishing(one, choice(folderGitHub, arrival)), http.StatusConflict, gen.ProblemCodeRuleLimit)
	if n := e.count("SELECT count(*) FROM actions WHERE proposed_by = 'person'"); n != 0 {
		t.Errorf("%d actions of refused requests", n)
	}
	// Finishing has no such limit, so a remembered folder can be at 200 rules without its conversion.
	c.finish("One", choice(folderGitHub, nil))
	entry := c.doneFolders("").Items[0]
	c.problem(http.MethodPost, donePath(entry.Id)+"/convert", map[string]any{}, http.StatusConflict, gen.ProblemCodeRuleLimit)
	if got := c.doneFolders("").Items; len(got) != 1 || got[0] != entry {
		t.Errorf("after the refused conversion: %+v", got)
	}
	e.drain()
	e.mails(map[string]int{mailstub.Inbox: 1, folderGitHub: 1})
}

func TestChangeARememberedFolder(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{mail: mailstub.Options{Junk: true}})
	e, c := a.e, a.c
	for i := range 3 {
		e.letter(fmt.Sprintf("person%d@example.org", i), "", fmt.Sprint(i))
	}
	e.sync()
	for i := range 3 {
		c.finish(fmt.Sprint(i), choice(folderGitHub, nil))
	}
	page := c.doneFolders("?limit=2")
	if len(page.Items) != 2 || page.NextCursor == nil || page.Items[0].KeyValue != "person2@example.org" {
		t.Fatalf("first page: %+v", page)
	}
	last := c.doneFolders("?limit=2&cursor=" + *page.NextCursor)
	if len(last.Items) != 1 || last.NextCursor != nil || last.Items[0].KeyValue != "person0@example.org" {
		t.Fatalf("last page: %+v", last)
	}
	for _, query := range []string{"?limit=0", "?limit=101", "?cursor=x", "?cursor=eA"} {
		c.problem(http.MethodGet, "/v1/done-folders"+query, nil, http.StatusBadRequest, gen.ProblemCodeInvalidRequest)
	}

	entry := donePath(last.Items[0].Id)
	c.problem(http.MethodPatch, entry, map[string]any{}, http.StatusBadRequest, gen.ProblemCodeInvalidRequest)
	c.problem(http.MethodPatch, entry, map[string]any{"folder": "inbox"}, http.StatusBadRequest, gen.ProblemCodeInvalidRequest)
	c.problem(http.MethodPatch, entry, map[string]any{"folder": "missing"}, http.StatusConflict, gen.ProblemCodeFolderUnavailable)
	c.problem(http.MethodPatch, entry, map[string]any{"folder": mailstub.Trash}, http.StatusConflict, gen.ProblemCodeFolderNotAllowed)
	c.problem(http.MethodPatch, entry, map[string]any{"folder": mailstub.Junk}, http.StatusConflict, gen.ProblemCodeFolderNotAllowed)
	var got gen.DoneFolder
	c.call(http.MethodPatch, entry, map[string]any{"folder": mailstub.Archive}, http.StatusOK, &got)
	if got.Folder != mailstub.Archive || !got.Enabled || got.Id != last.Items[0].Id {
		t.Errorf("changed: %+v", got)
	}

	// The folder becomes unusable. Switching off and deleting still work, switching on does not.
	e.mail.MarkJunk(mailstub.Archive)
	c.call(http.MethodPatch, entry, map[string]any{"enabled": false}, http.StatusOK, nil)
	c.problem(http.MethodPatch, entry, map[string]any{"enabled": true}, http.StatusConflict, gen.ProblemCodeFolderNotAllowed)
	c.problem(http.MethodPost, entry+"/convert", map[string]any{}, http.StatusConflict, gen.ProblemCodeFolderNotAllowed)
	c.call(http.MethodGet, entry, nil, http.StatusOK, &got)
	if got.Folder != mailstub.Archive || got.Enabled {
		t.Errorf("switched off: %+v", got)
	}
	e.mail.SetPassword("changed")
	c.call(http.MethodPatch, entry, map[string]any{"enabled": false}, http.StatusOK, nil)
	c.call(http.MethodDelete, entry, nil, http.StatusNoContent, nil)
	c.problem(http.MethodDelete, entry, nil, http.StatusNotFound, gen.ProblemCodeNotFound)
	c.problem(http.MethodGet, entry, nil, http.StatusNotFound, gen.ProblemCodeNotFound)
}

func TestConvertBothWays(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{})
	e, c := a.e, a.c
	e.letter(billing, "", "One")
	e.sync()
	first := c.finish("One", choice(folderGitHub, nil)).Saved.Id
	e.letter(billing, "", "Two")
	e.sync()
	c.rule(map[string]any{"sender": "cloud.example", "mailbox_id": a.box.Id})

	var saved gen.SavedEntry
	c.call(http.MethodPost, donePath(first)+"/convert", map[string]any{"folder": mailstub.Archive}, http.StatusOK, &saved)
	c.wantSaved("rule billing@cloud.example Archive true", "rule cloud.example  false")
	if saved.Kind != gen.SavedEntryKindRule || saved.Id != c.rules()[0].Id {
		t.Errorf("the rule: %+v", saved)
	}
	e.letter(billing, "", "Three")
	e.letter("sales@cloud.example", "", "Four")
	e.sync()
	e.mails(map[string]int{mailstub.Inbox: 2, mailstub.Archive: 1})

	// What waits for the rule is dropped with it.
	e.letter(billing, "", "Five")
	e.look()
	c.call(http.MethodPost, rulePath(saved.Id)+"/convert", map[string]any{}, http.StatusOK, &saved)
	e.drain()
	c.wantSaved("done sender billing@cloud.example Archive true", "rule cloud.example  false")
	e.mails(map[string]int{mailstub.Inbox: 3, mailstub.Archive: 1})
	if d := c.messages()["Five"].Done; d.Source != gen.DoneSourceSender || d.Preference.Id != saved.Id {
		t.Errorf("Done after the conversion: %+v", d)
	}

	// What is off does not start to act by a change of its time.
	c.call(http.MethodPatch, donePath(saved.Id), map[string]any{"enabled": false}, http.StatusOK, nil)
	c.call(http.MethodPost, donePath(saved.Id)+"/convert", map[string]any{}, http.StatusOK, &saved)
	c.wantSaved("rule billing@cloud.example Archive false", "rule cloud.example  false")

	for name, more := range map[string]map[string]any{
		"another condition": {"sender": billing, "subject": "x"},
		"a domain":          {"sender": "cloud.example"},
		"no condition":      {"sender": nil, "github_owner": "acme"},
	} {
		input := map[string]any{"action": "move", "target_folder": folderGitHub, "mailbox_id": a.box.Id}
		for k, v := range more {
			input[k] = v
		}
		r := c.rule(input)
		t.Log(name)
		c.problem(http.MethodPost, rulePath(r.Id)+"/convert", map[string]any{}, http.StatusConflict, gen.ProblemCodeNotConvertible)
		c.call(http.MethodDelete, rulePath(r.Id), nil, http.StatusNoContent, nil)
	}
}

// Another entry for the same mail changes only when the request names it.
func TestConversionConflicts(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{})
	e, c := a.e, a.c
	e.letter("x@example.org", "news.example", "One")
	e.sync()
	folder := c.finish("One", choice(folderGitHub, nil)).Saved.Id
	input := map[string]any{"list_id": "News.Example", "action": "move", "target_folder": mailstub.Archive, "mailbox_id": a.box.Id, "also_mark_read": true}
	rule := c.rule(input)
	before := c.saved()

	problem := c.problem(http.MethodPost, donePath(folder)+"/convert", map[string]any{}, http.StatusConflict, gen.ProblemCodeSavedEntryExists)
	if problem.Saved == nil || problem.Saved.Id != rule.Id || problem.Saved.Kind != gen.SavedEntryKindRule {
		t.Errorf("the rule in the way: %+v", problem.Saved)
	}
	c.problem(http.MethodPost, donePath(folder)+"/convert", map[string]any{"replaces": uuid.New()}, http.StatusConflict, gen.ProblemCodeSavedEntryExists)
	problem = c.problem(http.MethodPost, rulePath(rule.Id)+"/convert", map[string]any{}, http.StatusConflict, gen.ProblemCodeSavedEntryExists)
	if problem.Saved == nil || problem.Saved.Id != folder || problem.Saved.Kind != gen.SavedEntryKindDoneFolder {
		t.Errorf("the folder in the way: %+v", problem.Saved)
	}
	twin := c.rule(input)
	c.problem(http.MethodPost, donePath(folder)+"/convert", map[string]any{"replaces": rule.Id}, http.StatusConflict, gen.ProblemCodeSavedEntryAmbiguous)
	c.call(http.MethodDelete, rulePath(twin.Id), nil, http.StatusNoContent, nil)
	c.wantSaved(before...)

	var saved gen.SavedEntry
	c.call(http.MethodPost, donePath(folder)+"/convert", map[string]any{"replaces": rule.Id}, http.StatusOK, &saved)
	c.wantSaved("rule News.Example GitHub true")
	if r := c.rules()[0]; r.Id != rule.Id || r.AlsoMarkRead == nil || !*r.AlsoMarkRead {
		t.Errorf("the rule lost what only it has: %+v", r)
	}
	e.letter("x@example.org", "news.example", "Two")
	e.letter("x@example.org", "", "Three")
	e.sync()
	// The first move was Done, the second the rule.
	e.mails(map[string]int{mailstub.Inbox: 1, folderGitHub: 2})
}

// What is remembered in one mailbox says nothing about the same sender in another one.
func TestRememberedFolderBelongsToAMailbox(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{})
	e, c := a.e, a.c
	// The stub takes the name in any case, so both mailboxes see the same mail.
	input := mailboxInput(mailPass)
	input["username"] = strings.ToUpper(mailUser)
	var second gen.Mailbox
	c.call(http.MethodPost, "/v1/mailboxes", input, http.StatusCreated, &second)
	e.drain()
	in := func(subject string, box uuid.UUID) gen.Message {
		t.Helper()
		var page gen.MessagePage
		c.call(http.MethodGet, "/v1/messages?date="+c.today()+"&mailbox_id="+box.String(), nil, http.StatusOK, &page)
		for _, m := range page.Items {
			if m.Subject == subject {
				return m
			}
		}
		t.Fatalf("no mail %q", subject)
		return gen.Message{}
	}
	finish := func(m gen.Message, done map[string]any) {
		t.Helper()
		var out gen.ResultList
		c.call(http.MethodPost, "/v1/actions", finishing(m.Id, done), http.StatusOK, &out)
		if out.Items[0].Result != gen.ResultResultConfirmed {
			t.Fatalf("%+v", out.Items[0])
		}
	}
	for _, subject := range []string{"One", "Two"} {
		e.letter(billing, "", subject)
	}
	e.look()
	finish(in("One", a.box.Id), choice(folderGitHub, nil))
	if d := in("Two", a.box.Id).Done; d.Preference == nil || d.Folder != folderGitHub {
		t.Errorf("the same mailbox: %+v", d)
	}
	if d := in("Two", second.Id).Done; d.Preference != nil || d.Folder != mailstub.Archive {
		t.Errorf("the other mailbox: %+v", d)
	}
	finish(in("Two", a.box.Id), choice(folderGitHub, map[string]any{"timing": "arrival"}))
	e.letter(billing, "", "Three")
	e.look()
	if m := in("Three", a.box.Id); m.Action == nil || m.Action.State != gen.ActionStateConfirmed || m.Done.ArrivalRule == nil {
		t.Errorf("the same mailbox: %+v", m.Action)
	}
	if m := in("Three", second.Id); m.RuleId != nil || m.Done.ArrivalRule != nil {
		t.Errorf("the other mailbox: %+v", m)
	}
}

func TestSavedFoldersBelongToOnePerson(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{})
	e, c := a.e, a.c
	e.letter(billing, "", "One")
	e.letter("rule@cloud.example", "", "Two")
	e.sync()
	folder := c.finish("One", choice(folderGitHub, nil)).Saved.Id
	rule := c.finish("Two", choice(folderGitHub, map[string]any{"timing": "arrival"})).Saved.Id
	want := c.saved()
	other := e.signIn(grace)
	if got := other.doneFolders("").Items; len(got) != 0 {
		t.Errorf("folders of another person: %+v", got)
	}
	for _, r := range []struct {
		method, path string
		body         any
	}{
		{http.MethodGet, donePath(folder), nil},
		{http.MethodPatch, donePath(folder), map[string]any{"enabled": false}},
		{http.MethodDelete, donePath(folder), nil},
		{http.MethodPost, donePath(folder) + "/convert", map[string]any{}},
		{http.MethodPost, rulePath(rule) + "/convert", map[string]any{}},
	} {
		other.problem(r.method, r.path, r.body, http.StatusNotFound, gen.ProblemCodeNotFound)
	}
	c.wantSaved(want...)
	logs := e.logs.String()
	for _, value := range []string{billing, "rule@cloud.example", folderGitHub} {
		if strings.Contains(logs, value) {
			t.Errorf("the logs hold %q", value)
		}
	}
	c.deleteAccount()
	if n := e.count("SELECT count(*) FROM done_folders"); n != 0 {
		t.Errorf("%d folders are left", n)
	}
}

// A rule from the picker waits like any other when too much mail matches at once.
func TestArrivalRuleIsHeld(t *testing.T) {
	t.Parallel()
	a := newAutomated(t, options{limit: 2})
	e, c := a.e, a.c
	e.letter(billing, "", "One")
	e.sync()
	id := c.finish("One", choice(folderGitHub, map[string]any{"timing": "arrival"})).Saved.Id
	e.drain()
	for i := range 3 {
		e.letter(billing, "", fmt.Sprint("More ", i))
	}
	e.sync()
	e.mails(map[string]int{mailstub.Inbox: 3, folderGitHub: 1})
	if held := c.rules()[0].HeldCount; held == nil || *held != 3 {
		t.Errorf("held: %v", held)
	}
	c.ruleCall(id, "continue", http.StatusOK)
	e.drain()
	e.mails(map[string]int{mailstub.Inbox: 0, folderGitHub: 4})
}

func TestSwitchOnChecksTheFolder(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		options mailstub.Options
		folder  string
		code    gen.ProblemCode
	}{
		"missing": {mailstub.Options{}, "missing", gen.ProblemCodeFolderUnavailable},
		"no move": {mailstub.Options{NoMove: true}, folderGitHub, gen.ProblemCodeMoveNotSupported},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newAutomated(t, options{mail: tc.options})
			r := a.moveRule("acme", map[string]any{"target_folder": tc.folder})
			a.c.problem(http.MethodPost, rulePath(r.Id)+"/switch-on", nil, http.StatusConflict, tc.code)
			if a.c.rules()[0].Automatic {
				t.Error("the rule is on")
			}
		})
	}
}
