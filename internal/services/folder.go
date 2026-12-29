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
		case "", "inbox", "trash", "junk":
			return false
		}
		ancestor := l.Prefix + strings.Join(parts[:i+1], l.Separator)
		for _, f := range l.Folders {
			if f.Name == ancestor && (f.Trash || f.Junk || f.Drafts || f.NoSelect || (i < len(parts)-1 && f.NoInferiors)) {
				return false
			}
		}
	}
	return true
}

// CanSort requires a selectable archive with room for one safe child.
func (l Layout) CanSort(archive string) bool {
	if l.Separator == "" || !mailbox.CanFile(l.Folders, archive) || !l.safe(archive+l.Separator+"x") {
		return false
	}
	for _, f := range l.Folders {
		if f.Name == archive {
			return f.Separator == l.Separator && !f.NoInferiors
		}
	}
	return false
}

// Resolve only proposes a direct child of the configured archive.
func (l Layout) Resolve(archive, name string) (Destination, error) {
	if !l.CanSort(archive) {
		return Destination{}, ErrUnsafe
	}
	prefix := archive + l.Separator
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
	if !l.safe(match) || !mailbox.CanFile(l.Folders, match) || match == archive {
		return Destination{}, ErrUnsafe
	}
	return Destination{Folder: match}, nil
}

// Inspect uses the delimiter of the selected archive, never a global default.
func Inspect(s *mailbox.Session, folders []mailbox.Folder, archive string) (Layout, error) {
	folders = s.ServiceFolders(folders)
	for _, f := range folders {
		if f.Name != archive || f.NoInferiors || f.Separator == "" {
			continue
		}
		prefix, ok, err := s.PersonalPrefix(archive, f.Separator)
		if err != nil || !ok {
			return Layout{}, err
		}
		return Layout{Prefix: prefix, Separator: f.Separator, Folders: folders}, nil
	}
	return Layout{}, nil
}

// Route applies the service threshold only after fixed and remembered choices.
func (l Layout) Route(archive, folder, source, kind, name, override, people string, count, minimum int64) (Destination, string, error) {
	if !l.CanSort(archive) {
		return Destination{}, source, ErrUnsafe
	}
	if source == "archive" {
		switch {
		case kind == "person" && people != "":
			folder, source = people, "person"
		case kind == "service" && count >= minimum:
			if override == "" {
				d, err := l.Resolve(archive, name)
				return d, "service", err
			}
			folder, source = override, "service"
		}
	}
	if !mailbox.CanFile(l.Folders, folder) || !l.safe(folder) {
		return Destination{}, source, ErrUnsafe
	}
	return Destination{Folder: folder}, source, nil
}
