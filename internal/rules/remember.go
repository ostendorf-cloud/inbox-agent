// SPDX-License-Identifier: Elastic-2.0

package rules

import (
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/ostendorf-cloud/inbox-agent/internal/triage"
)

// The kinds of a Key.
const (
	KeySender = "sender"
	KeyList   = "list"
)

// Key names whose mail a remembered folder is for, inside one mailbox.
type Key struct{ Kind, Value string }

// MailKey is the key a mail is remembered by: its List-Id, otherwise the sender. It says false when
// the value cannot be stored.
func MailKey(listID, sender string) (Key, bool) {
	k, limit := Key{KeySender, sender}, 320
	if listID != "" {
		k, limit = Key{KeyList, listID}, 255
	}
	k.Value = strings.ToLower(strings.TrimSpace(k.Value))
	return k, k.Value != "" && utf8.RuneCountInString(k.Value) <= limit
}

// fullAddress says that a sender condition with the value means one address and not a domain.
func fullAddress(value string) bool {
	local, domain, ok := strings.Cut(value, "@")
	return ok && local != "" && domain != ""
}

// Remembered is the rule that moves new mail with the key. A sender that is no full address is
// refused, because as a condition it would match a whole domain.
func (k Key) Remembered(box uuid.UUID, folder, category string) (Rule, error) {
	r := Rule{MailboxID: box, Category: category, Action: Move, Folder: folder}
	if k.Kind == KeyList {
		r.ListID = k.Value
	} else {
		if !fullAddress(k.Value) {
			return Rule{}, Invalid("The sender is no full address.")
		}
		r.Sender = k.Value
	}
	if r.Category == "" {
		r.Category = triage.Info
		if k.Kind == KeyList {
			r.Category = triage.Automated
		}
	}
	return Normalize(r)
}

// Key is the key of a rule that says the same as a remembered folder: it moves mail of one mailbox
// and its only condition is a full sender or a List-Id.
func (r Rule) Key() (Key, bool) {
	if r.Action != Move || r.MailboxID == uuid.Nil {
		return Key{}, false
	}
	switch r.Conditions {
	case Conditions{Sender: r.Sender}:
		return Key{KeySender, strings.ToLower(r.Sender)}, fullAddress(r.Sender)
	case Conditions{ListID: r.ListID}:
		return Key{KeyList, strings.ToLower(r.ListID)}, r.ListID != ""
	}
	return Key{}, false
}

// WithKey are the rules of the mailbox that say the same as a remembered folder with the key.
func WithKey(sorting []Rule, box uuid.UUID, key Key) []Rule {
	var out []Rule
	for _, r := range sorting {
		if k, ok := r.Key(); ok && r.MailboxID == box && k == key {
			out = append(out, r)
		}
	}
	return out
}
