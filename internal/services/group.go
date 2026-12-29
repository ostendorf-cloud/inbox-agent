// SPDX-License-Identifier: Elastic-2.0

// Package services groups senders within one mailbox.
package services

import (
	"net/mail"
	"strings"
	"unicode"

	"golang.org/x/net/idna"
	"golang.org/x/net/publicsuffix"
)

// Group keeps the stable identity separate from the proposed display name.
type Group struct {
	Key    string
	Name   string
	Person bool
}

// Identify expects a bare sender address. Unknown country domains stay separate
// even when the first label looks like a familiar company.
func Identify(sender string) (Group, bool) {
	sender = strings.ToLower(strings.TrimSpace(sender))
	parsed, err := mail.ParseAddress(sender)
	if err != nil || parsed.Address != sender || len(sender) > 320 {
		return Group{}, false
	}
	at := strings.LastIndexByte(sender, '@')
	if at < 1 {
		return Group{}, false
	}
	host, err := idna.Lookup.ToASCII(sender[at+1:])
	if err != nil {
		return Group{}, false
	}
	domain, err := publicsuffix.EffectiveTLDPlusOne(host)
	if err != nil {
		return Group{}, false
	}
	switch domain {
	case "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "gmx.de", "gmx.net", "web.de", "proton.me", "protonmail.com", "t-online.de", "mailbox.org", "posteo.de":
		return Group{Key: "person:" + sender[:at+1] + host, Name: "People", Person: true}, true
	case "amazon.com", "amazon.de", "amazon.co.uk", "amazon.fr", "amazon.it", "amazon.es", "amazon.ca", "amazon.co.jp", "amazon.com.au", "amazon.in":
		return Group{Key: "domain:amazon.com", Name: "Amazon"}, true
	case "github.com":
		return Group{Key: "domain:github.com", Name: "GitHub"}, true
	case "linkedin.com":
		return Group{Key: "domain:linkedin.com", Name: "LinkedIn"}, true
	}
	return Group{Key: "domain:" + domain, Name: domain}, true
}

// Segment returns one bounded folder component, never an IMAP pattern.
func Segment(name, delimiter string) (string, bool) {
	clean := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || strings.ContainsRune("/\\*%"+delimiter, r) {
			return -1
		}
		return r
	}, name)
	clean = strings.TrimFunc(clean, func(r rune) bool { return r == '.' || unicode.IsSpace(r) })
	if len([]rune(clean)) > 80 {
		return "", false
	}
	switch strings.ToLower(clean) {
	case "", "inbox", "trash", "junk", "spam", "[gmail]", "[google mail]", "drafts", "sent", "all mail":
		return "", false
	}
	return clean, true
}
