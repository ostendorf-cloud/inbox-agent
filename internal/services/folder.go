// SPDX-License-Identifier: Elastic-2.0

package services

import (
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
)

var (
	// ErrUnsafe means that the proposed target cannot be used for filing.
	ErrUnsafe = errors.New("folder unavailable")
	// ErrAmbiguous requires a person to choose among similar folders.
	ErrAmbiguous = errors.New("multiple matching folders")
)

// Layout describes the personal namespace and selectable folders of one mailbox.
type Layout struct {
	Prefix    string
	Separator string
	Folders   []mailbox.Folder
}

// Destination is the result of a read-only preview.
type Destination struct {
	Folder string
	Create bool
}

func normalized(name string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsPunct(r) || unicode.IsSpace(r) {
			return -1
		}
		return unicode.ToLower(r)
	}, name)
}

func (l Layout) safe(path string) bool {
	if !strings.HasPrefix(path, l.Prefix) || utf8.RuneCountInString(path) > 500 || strings.ContainsAny(path, "*%") || strings.ContainsFunc(path, unicode.IsControl) {
		return false
	}
	relative := strings.TrimPrefix(path, l.Prefix)
	parts := []string{relative}
	if l.Separator != "" {
		parts = strings.Split(relative, l.Separator)
	}
	if len(parts) > 5 {
		return false
	}
	for i, part := range parts {
		switch strings.ToLower(strings.TrimSpace(part)) {
		case "", "inbox", "[gmail]", "[google mail]", "trash", "junk":
			return false
		}
		ancestor := l.Prefix + strings.Join(parts[:i+1], l.Separator)
		for _, f := range l.Folders {
			if f.Name == ancestor && (f.Trash || f.Junk || f.All || f.Drafts || (i < len(parts)-1 && f.NoInferiors)) {
				return false
			}
		}
	}
	return true
}

// Resolve defaults to the archive when it can have children. An explicit
// empty parent selects the namespace root.
func (l Layout) Resolve(archive string, parent *string, name string) (Destination, error) {
	if !mailbox.CanFile(l.Folders, archive) {
		return Destination{}, ErrUnsafe
	}
	base := ""
	for _, f := range l.Folders {
		if f.Name == archive && !f.All && !f.NoInferiors && f.Separator != "" {
			base = archive
		}
	}
	if parent != nil {
		base = *parent
	}
	prefix := l.Prefix
	if base != "" {
		if !mailbox.CanFile(l.Folders, base) || l.Separator == "" {
			return Destination{}, ErrUnsafe
		}
		for _, f := range l.Folders {
			if f.Name == base && f.Separator != l.Separator {
				return Destination{}, ErrUnsafe
			}
		}
		prefix = base + l.Separator
	}
	segment, ok := Segment(name, l.Separator)
	path := prefix + segment
	if !ok || normalized(segment) == "" || !l.safe(path) || strings.EqualFold(path, archive) {
		return Destination{}, ErrUnsafe
	}
	if mailbox.CanFile(l.Folders, path) {
		return Destination{Folder: path}, nil
	}
	var match string
	for _, f := range l.Folders {
		sibling, found := strings.CutPrefix(f.Name, prefix)
		if !found || (l.Separator != "" && strings.Contains(sibling, l.Separator)) || normalized(sibling) != normalized(segment) {
			continue
		}
		if match != "" {
			return Destination{}, ErrAmbiguous
		}
		match = f.Name
	}
	if match == "" {
		return Destination{Folder: path, Create: true}, nil
	}
	if !l.safe(match) || match == archive {
		return Destination{}, ErrUnsafe
	}
	return Destination{Folder: match}, nil
}
