// SPDX-License-Identifier: Elastic-2.0

package config_test

import (
	"encoding/base64"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/ostendorf-cloud/inbox-agent/internal/config"
)

func complete() map[string]string {
	return map[string]string{ //nolint:gosec // Made up values.
		"INBOX_AGENT_DATABASE_URL": "postgres://u:hunter2@db/x",
		"INBOX_AGENT_APP_URL":      "https://app.example.com/", "INBOX_AGENT_OIDC_ISSUER": "https://id.example.com/realms/x",
		"INBOX_AGENT_OIDC_CLIENT_ID": "inbox-agent", "INBOX_AGENT_OIDC_CLIENT_SECRET": "s3cret",
		"INBOX_AGENT_ALLOWED_EMAILS": " a@example.com, b@example.com ", "INBOX_AGENT_SECRETS_ENCRYPTION_KEY": base64.StdEncoding.EncodeToString(make([]byte, 32)),
	}
}

func load(env map[string]string) (config.Service, error) {
	return config.LoadService(func(k string) (string, bool) { v, ok := env[k]; return v, ok })
}

func TestLoadService(t *testing.T) {
	t.Parallel()
	got, err := load(complete())
	if err != nil {
		t.Fatal(err)
	}
	if got.AppURL != "https://app.example.com" {
		t.Errorf("app URL = %q", got.AppURL)
	}
	if diff := cmp.Diff([]string{"a@example.com", "b@example.com"}, got.AllowedEmails); diff != "" {
		t.Errorf("emails:\n%s", diff)
	}
	if diff := cmp.Diff([]string{"app.example.com"}, got.AllowedHosts); diff != "" {
		t.Errorf("hosts:\n%s", diff)
	}
	if printed := fmt.Sprintf("%v %+v", got, got.Database); strings.Contains(printed, "hunter2") || strings.Contains(printed, "s3cret") {
		t.Errorf("a secret is printed: %s", printed)
	}
}

func TestLoadServiceReadsSecretFiles(t *testing.T) {
	t.Parallel()
	file := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(file, []byte("from-a-file\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	env := complete()
	delete(env, "INBOX_AGENT_OIDC_CLIENT_SECRET")
	env["INBOX_AGENT_OIDC_CLIENT_SECRET_FILE"] = file
	got, err := load(env)
	if err != nil || got.OIDCClientSecret.Reveal() != "from-a-file" {
		t.Errorf("secret from the file: %v", err)
	}
}

func TestLoadServiceRefuses(t *testing.T) {
	t.Parallel()
	for name, change := range map[string]map[string]string{
		"INBOX_AGENT_DATABASE_URL":           {"INBOX_AGENT_DATABASE_URL": ""},
		"INBOX_AGENT_PUBLIC_URL":             {"INBOX_AGENT_PUBLIC_URL": "https://api.example.com"},
		"app and the API share one address":  {"INBOX_AGENT_PUBLIC_URL": "https://api.example.com"},
		"needs https, except on a loopback":  {"INBOX_AGENT_APP_URL": "http://app.example.com"},
		"INBOX_AGENT_OIDC_NAME":              {"INBOX_AGENT_OIDC_NAME": strings.Repeat("x", 61)},
		"INBOX_AGENT_APP_URL":                {"INBOX_AGENT_APP_URL": "https://app.example.com/mail"},
		"INBOX_AGENT_OIDC_ISSUER":            {"INBOX_AGENT_OIDC_ISSUER": "http://id.example.com"},
		"INBOX_AGENT_ALLOWED_EMAILS":         {"INBOX_AGENT_ALLOWED_EMAILS": " , "},
		"INBOX_AGENT_SECRETS_ENCRYPTION_KEY": {"INBOX_AGENT_SECRETS_ENCRYPTION_KEY": "c2hvcnQ="}, //nolint:gosec // Made up.
		"INBOX_AGENT_SESSION_TTL":            {"INBOX_AGENT_SESSION_TTL": "1s"},
		"INBOX_AGENT_OIDC_CLIENT_SECRET":     {"INBOX_AGENT_OIDC_CLIENT_SECRET_FILE": "/does/not/matter"},
	} {
		env := complete()
		maps.Copy(env, change)
		_, err := load(env)
		if err == nil || !strings.Contains(err.Error(), name) {
			t.Errorf("%v: error = %v, want one that names %s", change, err, name)
		}
	}
	local := complete()
	local["INBOX_AGENT_APP_URL"] = "http://localhost:3000"
	local["INBOX_AGENT_OIDC_ISSUER"] = "http://oidc-stub:8090"
	if _, err := load(local); err != nil {
		t.Errorf("loopback: %v", err)
	}
	// The old name still works with the value that is right now.
	same := complete()
	same["INBOX_AGENT_PUBLIC_URL"] = "https://app.example.com"
	if _, err := load(same); err != nil {
		t.Errorf("the same address twice: %v", err)
	}
}

func TestLoadServiceModel(t *testing.T) {
	t.Parallel()
	file := filepath.Join(t.TempDir(), "key")
	if err := os.WriteFile(file, []byte("from-a-file\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	// Personal processing also needs the limits without a shared URL.
	env := complete()
	env["INBOX_AGENT_AI_DAILY_MESSAGES"] = "x"
	if _, err := load(env); err == nil {
		t.Fatal("ignored invalid message limit")
	}
	env["INBOX_AGENT_AI_DAILY_MESSAGES"] = "1"
	env["INBOX_AGENT_AI_DAILY_TOKENS"] = "0"
	if got, err := load(env); err != nil || !got.AI.AllowOwn || got.AI.DailyTokens == nil || *got.AI.DailyTokens != 0 || got.AI.DailyMessages != 1 || got.SyncInterval != 15*time.Minute {
		t.Errorf("off: %+v %v", got.AI, err)
	}
	env = complete()
	maps.Copy(env, map[string]string{
		"INBOX_AGENT_AI_BASE_URL": "http://10.0.0.5:11434/v1", "INBOX_AGENT_AI_MODEL": "local",
		"INBOX_AGENT_AI_API_KEY_FILE": file, "INBOX_AGENT_AI_DAILY_MESSAGES": "0",
		"INBOX_AGENT_PRIVATE_MAIL_HOSTS": "mail.internal, mail-stub", "INBOX_AGENT_SYNC_INTERVAL": "1h",
		"INBOX_AGENT_AI_REPLY_TIMEOUT": "45s",
		"INBOX_AGENT_AI_COUNTRY":       "Germany or Finland",
	})
	got, err := load(env)
	if err != nil {
		t.Fatal(err)
	}
	unset := maps.Clone(env)
	delete(unset, "INBOX_AGENT_AI_REPLY_TIMEOUT")
	if d, err := load(unset); err != nil || d.AI.ReplyTimeout != 90*time.Second {
		t.Errorf("default: %s %v", d.AI.ReplyTimeout, err)
	}
	if got.AI.Country != "Germany or Finland" || got.AI.Model != "local" || got.AI.Key.Reveal() != "from-a-file" || got.AI.DailyMessages != 0 || got.AI.ReplyTimeout != 45*time.Second || got.SyncInterval != time.Hour {
		t.Errorf("%+v", got.AI)
	}
	if diff := cmp.Diff([]string{"mail.internal", "mail-stub"}, got.PrivateMailHosts); diff != "" {
		t.Errorf("hosts:\n%s", diff)
	}
	if strings.Contains(fmt.Sprintf("%v %+v", got, got.AI), "from-a-file") {
		t.Error("the key is printed")
	}
}

func TestLoadServiceRefusesModelSettings(t *testing.T) {
	t.Parallel()
	base := map[string]string{"INBOX_AGENT_AI_BASE_URL": "https://llm.example.com/v1", "INBOX_AGENT_AI_MODEL": "m"}
	for _, tc := range []struct{ name, value string }{
		{"INBOX_AGENT_AI_MODEL", ""},
		{"INBOX_AGENT_AI_BASE_URL", "ftp://llm.example.com"},
		{"INBOX_AGENT_AI_BASE_URL", "https://user:hunter2@llm.example.com"}, //nolint:gosec // Made up.
		{"INBOX_AGENT_AI_ALLOW_OWN", "hunter2"},
		{"INBOX_AGENT_AI_ALLOWED_EMAILS", "hunter2@"},
		{"INBOX_AGENT_AI_DAILY_TOKENS", "-1"},
		{"INBOX_AGENT_AI_DAILY_TOKENS", "hunter2"},
		{"INBOX_AGENT_AI_DAILY_MESSAGES", "-1"},
		{"INBOX_AGENT_AI_DAILY_MESSAGES", "many"},
		{"INBOX_AGENT_AI_REPLY_TIMEOUT", "0s"},
		{"INBOX_AGENT_AI_REPLY_TIMEOUT", "91s"},
		{"INBOX_AGENT_AI_REPLY_TIMEOUT", "soon"},
		{"INBOX_AGENT_SYNC_INTERVAL", "1s"},
		{"INBOX_AGENT_MAIL_CA_FILE", "/does/not/exist"},
	} {
		env := complete()
		maps.Copy(env, base)
		env[tc.name] = tc.value
		_, err := load(env)
		if err == nil || !strings.Contains(err.Error(), tc.name) || strings.Contains(err.Error(), "hunter2") {
			t.Errorf("%s=%q: error = %v, want one that names it", tc.name, tc.value, err)
		}
	}
}

// vapidKey is the number 1, a valid key for tests only.
const vapidKey = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE" //nolint:gosec // Made up.

func TestLoadServicePush(t *testing.T) {
	t.Parallel()
	off, err := load(complete())
	if err != nil || off.Push != (config.Push{}) {
		t.Fatalf("without settings: %v %v", off.Push, err)
	}
	file := filepath.Join(t.TempDir(), "key")
	if err := os.WriteFile(file, []byte(vapidKey+"=\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	for name, settings := range map[string]map[string]string{
		"URL form":         {"INBOX_AGENT_VAPID_PRIVATE_KEY": vapidKey, "INBOX_AGENT_VAPID_SUBJECT": "mailto:user@example.com"},
		"standard, padded": {"INBOX_AGENT_VAPID_PRIVATE_KEY": vapidKey + "=", "INBOX_AGENT_VAPID_SUBJECT": "https://example.com/contact"},
		"read from a file": {"INBOX_AGENT_VAPID_PRIVATE_KEY_FILE": file, "INBOX_AGENT_VAPID_SUBJECT": "mailto:user@example.com"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			env := complete()
			maps.Copy(env, settings)
			got, err := load(env)
			if err != nil {
				t.Fatal(err)
			}
			if got.Push.PrivateKey.Reveal() != vapidKey || got.Push.Subject != settings["INBOX_AGENT_VAPID_SUBJECT"] {
				t.Errorf("push settings: subject %q", got.Push.Subject)
			}
			if printed := fmt.Sprintf("%v %+v %#v", got.Push, got.Push, got.Push); strings.Contains(printed, vapidKey) {
				t.Errorf("the key is printed: %s", printed)
			}
		})
	}
}

func TestLoadServiceRefusesPushSettings(t *testing.T) {
	t.Parallel()
	const subject = "mailto:user@example.com"
	zero := base64.StdEncoding.EncodeToString(make([]byte, 32))
	short := base64.StdEncoding.EncodeToString([]byte("too short"))
	for name, tc := range map[string]struct{ key, subject, want string }{
		"only the key":     {vapidKey, "", "INBOX_AGENT_VAPID_SUBJECT"},
		"only the subject": {"", subject, "INBOX_AGENT_VAPID_PRIVATE_KEY"},
		"not Base64":       {"not a key!", subject, "INBOX_AGENT_VAPID_PRIVATE_KEY"},
		"too short":        {short, subject, "INBOX_AGENT_VAPID_PRIVATE_KEY"},
		"zero":             {zero, subject, "INBOX_AGENT_VAPID_PRIVATE_KEY"},
		"no scheme":        {vapidKey, "user@example.com", "INBOX_AGENT_VAPID_SUBJECT"},
		"plain HTTP":       {vapidKey, "http://example.com", "INBOX_AGENT_VAPID_SUBJECT"},
		"empty mailto":     {vapidKey, "mailto:", "INBOX_AGENT_VAPID_SUBJECT"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			env := complete()
			env["INBOX_AGENT_VAPID_PRIVATE_KEY"], env["INBOX_AGENT_VAPID_SUBJECT"] = tc.key, tc.subject
			_, err := load(env)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error = %v, want one about %s", err, tc.want)
			}
			if tc.key != "" && strings.Contains(err.Error(), tc.key) {
				t.Errorf("the error repeats the key: %v", err)
			}
		})
	}
}

func TestReasoningEffort(t *testing.T) {
	t.Parallel()
	for _, value := range []string{"", "low", "none", "high"} {
		got, err := config.LoadAI(env(map[string]string{"INBOX_AGENT_AI_REASONING_EFFORT": value, "INBOX_AGENT_AI_BASE_URL": "https://example.com", "INBOX_AGENT_AI_MODEL": "test"}))
		if (err != nil) != (value == "high") || err == nil && got.ReasoningEffort != value {
			t.Errorf("effort %q: %v", value, err)
		}
	}
}

func TestModelNameLength(t *testing.T) {
	t.Parallel()
	values := map[string]string{"INBOX_AGENT_AI_BASE_URL": "https://example.org/v1", "INBOX_AGENT_AI_MODEL": strings.Repeat("ü", 200)}
	if _, err := config.LoadAI(env(values)); err != nil {
		t.Fatal(err)
	}
	values["INBOX_AGENT_AI_MODEL"] += "x"
	if _, err := config.LoadAI(env(values)); err == nil || !strings.Contains(err.Error(), "AI_MODEL") || strings.Contains(err.Error(), "ü") {
		t.Fatal("expected a safe model length error")
	}
}

func TestProviderPresentation(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ issuer, icon, name, kind, label string }{
		{"https://accounts.google.com", "", "  Example  ", "google", "Example"},
		{"https://accounts.google.com.example.com", "", "", "oidc", "accounts.google.com.example.com"},
		{"https://login.microsoftonline.com/org/v2.0", "", "", "microsoft", "login.microsoftonline.com"},
		{"https://login.microsoftonline.com/org/x/v2.0", "", "", "oidc", "login.microsoftonline.com"},
		{"https://id.example.com:8443/path", "keycloak", " ", "keycloak", "id.example.com"},
		{"https://accounts.google.com", "keycloak", "", "", ""},
		{"https://login.microsoftonline.com/org/v2.0", "keycloak", "", "", ""},
		{"https://id.example.com", "other", "", "", ""},
	} {
		env := complete()
		env["INBOX_AGENT_OIDC_ISSUER"] = tc.issuer
		env["INBOX_AGENT_OIDC_ICON"] = tc.icon
		env["INBOX_AGENT_OIDC_NAME"] = tc.name
		got, err := load(env)
		if tc.kind == "" {
			if err == nil || !strings.Contains(err.Error(), "INBOX_AGENT_OIDC_ICON") {
				t.Error("expected an icon error")
			}
			continue
		}
		if err != nil || got.OIDCKind != tc.kind || got.OIDCName != tc.label {
			t.Errorf("unexpected provider for %s: %v", tc.issuer, err)
		}
	}
}

func TestDeletionSMTP(t *testing.T) {
	t.Parallel()
	env := complete()
	env["INBOX_AGENT_SMTP_HOST"] = "smtp.example.org"
	env["INBOX_AGENT_SMTP_FROM"] = "service@example.org"
	s, err := load(env)
	if err != nil || s.SMTP.From.Name != "Inbox Agent" || s.SMTP.Port != "587" || s.SMTP.Implicit {
		t.Fatal("SMTP defaults", err)
	}
	for key, value := range map[string]string{"USER": "alone", "PASSWORD": "private", "TLS": "off", "PORT": "65536", "HOST": "https://example.org", "FROM": "a@example.org\r\nCc:b@example.org"} {
		name := "INBOX_AGENT_SMTP_" + key
		old := env[name]
		env[name] = value
		if _, err := load(env); err == nil || strings.Contains(err.Error(), value) {
			t.Errorf("validation of %s", key)
		}
		env[name] = old
	}
}
