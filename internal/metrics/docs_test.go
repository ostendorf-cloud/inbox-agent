// SPDX-License-Identifier: Elastic-2.0

package metrics_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/ostendorf-cloud/inbox-agent/internal/metrics"
	"github.com/ostendorf-cloud/inbox-agent/internal/telemetry"
)

func TestDocumentedCounters(t *testing.T) {
	t.Parallel()
	tel, err := telemetry.Setup(t.Context(), func(string) (string, bool) { return "", false }, "inbox-agent")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := tel.Shutdown(context.Background()); err != nil {
			t.Error(err)
		}
	})
	if _, err := metrics.New(t.Context(), tel.MeterProvider); err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	tel.MetricsHandler.ServeHTTP(w, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/metrics", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("metrics returned %d", w.Code)
	}
	want := map[string]int{}
	for line := range strings.SplitSeq(w.Body.String(), "\n") {
		if strings.HasPrefix(line, "inbox_agent_") {
			want[strings.Fields(line)[0]]++
		}
	}
	if len(want) == 0 {
		t.Fatal("no application counters served")
	}
	for _, locale := range []string{"en", "de"} {
		t.Run(locale, func(t *testing.T) {
			t.Parallel()
			dir := "../../docs"
			if locale == "de" {
				dir = filepath.Join(dir, locale)
			}
			page, err := os.ReadFile(filepath.Join(dir, "05.operations", "2.metrics.md"))
			if err != nil {
				t.Fatal(err)
			}
			got := map[string]int{}
			for line := range strings.SplitSeq(string(page), "\n") {
				if !strings.HasPrefix(line, "| `") {
					continue
				}
				cols := strings.Split(line, "|")
				if len(cols) != 5 {
					t.Fatalf("invalid metric row %q", line)
				}
				name := strings.Trim(cols[1], " `")
				labels := strings.TrimSpace(cols[2])
				if labels == "none" || labels == "keine" {
					got[name]++
					continue
				}
				key, values, ok := strings.Cut(labels, ": ")
				if !ok {
					t.Fatalf("invalid labels for %s", name)
				}
				for value := range strings.SplitSeq(values, ", ") {
					got[name+"{"+strings.Trim(key, "`")+"=\""+strings.Trim(value, "`")+"\"}"]++
				}
			}
			if diff := cmp.Diff(want, got); diff != "" {
				t.Errorf("counter series (-served +documented):\n%s", diff)
			}
		})
	}
}
