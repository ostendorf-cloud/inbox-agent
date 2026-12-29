// SPDX-License-Identifier: Elastic-2.0

package services_test

import (
	"testing"

	"github.com/ostendorf-cloud/inbox-agent/internal/services"
)

func TestIdentify(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ sender, key, name string }{
		{"orders@shop.amazon.co.uk", "domain:amazon.com", "Amazon"},
		{"info@amazon.de", "domain:amazon.com", "Amazon"},
		{"info@amazon.example", "domain:amazon.example", "amazon.example"},
		{"news@e.linkedin.com", "domain:linkedin.com", "LinkedIn"},
		{"alerts@notifications.github.com", "domain:github.com", "GitHub"},
		{"A@outlook.com", "person:a@outlook.com", "People"},
		{"b@outlook.com", "person:b@outlook.com", "People"},
		{"bad", "", ""},
	} {
		t.Run(tc.sender, func(t *testing.T) {
			got, ok := services.Identify(tc.sender)
			if ok != (tc.key != "") || got.Key != tc.key || got.Name != tc.name || got.Person != (tc.name == "People") {
				t.Fatalf("got %+v, %v", got, ok)
			}
		})
	}
}

func TestSegment(t *testing.T) {
	t.Parallel()
	for input, want := range map[string]string{
		" .Git/Hub.*% ": "GitHub",
		"a.b":           "ab",
		"IN/BOX":        "",
		"Tr\x00ash":     "",
		"\\Junk":        "",
		" ... ":         "",
		"a\u202eb":      "ab",
	} {
		t.Run(input, func(t *testing.T) {
			got, ok := services.Segment(input, ".")
			if got != want || ok != (want != "") {
				t.Fatalf("got %q, %v", got, ok)
			}
		})
	}
}
