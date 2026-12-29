// SPDX-License-Identifier: Elastic-2.0

package services_test

import (
	"errors"
	"testing"

	"github.com/ostendorf-cloud/inbox-agent/internal/mailbox"
	"github.com/ostendorf-cloud/inbox-agent/internal/services"
)

func TestResolve(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name  string
		extra []mailbox.Folder
		want  services.Destination
		err   error
	}{
		{"missing", nil, services.Destination{Folder: "Archive/GitHub", Create: true}, nil},
		{"reuse", []mailbox.Folder{{Name: "Archive/Git Hub"}}, services.Destination{Folder: "Archive/Git Hub"}, nil},
		{"ambiguous", []mailbox.Folder{{Name: "Archive/Git Hub"}, {Name: "Archive/git-hub"}}, services.Destination{}, services.ErrAmbiguous},
		{"exact", []mailbox.Folder{{Name: "Archive/GitHub"}, {Name: "Archive/git-hub"}}, services.Destination{Folder: "Archive/GitHub"}, nil},
		{"unselectable", []mailbox.Folder{{Name: "Archive/Git-Hub", NoSelect: true}}, services.Destination{}, services.ErrUnsafe},
		{"junk", []mailbox.Folder{{Name: "Archive/GitHub", Junk: true}}, services.Destination{}, services.ErrUnsafe},
	} {
		t.Run(tc.name, func(t *testing.T) {
			l := services.Layout{Separator: "/", Folders: append([]mailbox.Folder{{Name: "Archive", Separator: "/"}}, tc.extra...)}
			got, err := l.Resolve("Archive", "GitHub")
			if got != tc.want || !errors.Is(err, tc.err) {
				t.Fatalf("got %+v, %v", got, err)
			}
		})
	}
}

func TestNamespace(t *testing.T) {
	t.Parallel()
	l := services.Layout{Prefix: "INBOX.", Separator: ".", Folders: []mailbox.Folder{{Name: "INBOX.Archive", Separator: "."}}}
	got, err := l.Resolve("INBOX.Archive", "Git.Hub")
	if err != nil || got.Folder != "INBOX.Archive.GitHub" {
		t.Fatalf("dot namespace %+v %v", got, err)
	}
}

func TestFlatArchive(t *testing.T) {
	t.Parallel()
	for _, folder := range []mailbox.Folder{
		{Name: "Archive", Separator: "/", NoInferiors: true},
		{Name: "Archive"},
		{Name: "Archive", Separator: "."},
	} {
		l := services.Layout{Separator: "/", Folders: []mailbox.Folder{folder}}
		got, err := l.Resolve("Archive", "GitHub")
		if l.CanSort("Archive") || !errors.Is(err, services.ErrUnsafe) || got != (services.Destination{}) {
			t.Fatalf("flat archive %+v returned %+v, %v", folder, got, err)
		}
	}
}
