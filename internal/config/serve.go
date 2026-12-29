// SPDX-License-Identifier: Elastic-2.0

package config

import (
	"crypto/ecdh"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/mail"
	"net/netip"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/ostendorf-cloud/inbox-agent/internal/seal"
	"github.com/ostendorf-cloud/inbox-agent/internal/secret"
)

// The defaults of the settings of the service.
const (
	// MaxModelName matches the model column of messages.
	MaxModelName        = 200
	DefaultSessionTTL   = 7 * 24 * time.Hour
	DefaultDBWait       = time.Minute
	DefaultSyncInterval = 15 * time.Minute
	// DefaultAIDailyMessages is the most mails of one person the model sees in a day.
	DefaultAIDailyMessages = 300
	// DefaultAIReplyTimeout is how long a proposed reply waits for the model.
	DefaultAIReplyTimeout = 90 * time.Second
)

// Database holds what the migration and the server need to reach PostgreSQL.
type Database struct {
	URL secret.String
	// Wait is how long the start waits for the database.
	Wait time.Duration
}

// Push holds what web push needs. An empty PrivateKey means that notifications are off.
type Push struct {
	// PrivateKey is the VAPID key, 32 bytes in the Base64 URL form without padding.
	PrivateKey secret.String
	// Subject is the mailto: or https: address that the push services may contact.
	Subject string
}

// AI says which model is asked. BaseURL configures only the shared model.
type AI struct {
	ReasoningEffort   string
	AllowOwn          bool
	AllowedEmails     []string
	DailyTokens       *int64
	Provider, Country string
	BaseURL           string
	Model             string
	Key               secret.String
	// DailyMessages is the most mails of one person and day.
	DailyMessages int
	// ReplyTimeout is how long a proposed reply waits for the model. Summaries have their own limit.
	ReplyTimeout time.Duration
}

// Service holds the settings that only the server needs.
type Service struct {
	SMTP     SMTP
	Database Database
	// AppURL is the address of the web app, without a path or a final slash. The API answers below
	// /v1 and /auth of the same address, which is also the allowed origin.
	AppURL string
	// AllowedHosts are the values of the Host header that are answered.
	AllowedHosts []string
	OIDCIssuer   string
	// OIDCName is on the button of the sign-in page.
	OIDCName         string
	OIDCKind         string
	OIDCClientID     string
	OIDCClientSecret secret.String
	AllowedEmails    []string
	EncryptionKey    []byte
	SessionTTL       time.Duration
	// TrustedProxyHeader names the header with the address of the client, set by a proxy.
	TrustedProxyHeader string
	// SyncInterval is the time between two looks for new mail.
	SyncInterval time.Duration
	// PrivateMailHosts are mail servers that may have an internal address.
	PrivateMailHosts []string
	// MailRoots are the system certificate authorities and those of MAIL_CA_FILE, nil for the
	// system ones alone.
	MailRoots *x509.CertPool
	AI        AI
	Push      Push
}

type reader struct {
	getenv Getenv
	errs   []error
}

func (r *reader) value(name string) string {
	v, _ := r.getenv(Prefix + name)
	return v
}

func (r *reader) fail(name, format string, args ...any) {
	r.errs = append(r.errs, fmt.Errorf("%s%s: "+format, append([]any{Prefix, name}, args...)...))
}

func (r *reader) required(name string) string {
	v := r.value(name)
	if v == "" {
		r.fail(name, "is required")
	}
	return v
}

// secret reads a required secret from the variable or from the file that <name>_FILE names.
func (r *reader) secret(name string) secret.String {
	value := r.optionalSecret(name)
	if value == "" {
		r.fail(name, "is required")
	}
	return value
}

// optionalSecret reads a secret that may be missing.
func (r *reader) optionalSecret(name string) secret.String {
	value, file := r.value(name), r.value(name+"_FILE")
	switch {
	case value != "" && file != "":
		r.fail(name, "set it or %s%s_FILE, not both", Prefix, name)
	case file != "":
		content, err := os.ReadFile(file) //nolint:gosec // The operator names the file.
		if err != nil {
			r.fail(name+"_FILE", "%v", err)
			break
		}
		value = strings.TrimRight(string(content), "\r\n")
	}
	return secret.String(value)
}

// model reads the settings of the model. There is no default address.
func (r *reader) model() AI {
	s := AI{BaseURL: r.value("AI_BASE_URL"), Model: r.value("AI_MODEL"), DailyMessages: DefaultAIDailyMessages, ReplyTimeout: DefaultAIReplyTimeout}
	s.ReasoningEffort = r.value("AI_REASONING_EFFORT")
	if s.ReasoningEffort != "" && s.ReasoningEffort != "low" && s.ReasoningEffort != "none" {
		r.fail("AI_REASONING_EFFORT", "want low, none or an empty value")
	}
	s.AllowOwn = true
	switch r.value("AI_ALLOW_OWN") {
	case "false":
		s.AllowOwn = false
	case "", "true":
	default:
		r.fail("AI_ALLOW_OWN", "want true or false")
	}
	s.Provider = r.value("AI_PROVIDER")
	s.Country = r.value("AI_COUNTRY")
	s.AllowedEmails = r.list("AI_ALLOWED_EMAILS")
	if r.value("AI_ALLOWED_EMAILS") != "" && len(s.AllowedEmails) == 0 {
		r.fail("AI_ALLOWED_EMAILS", "want email addresses")
	}
	for i, v := range s.AllowedEmails {
		if parsed, err := mail.ParseAddress(v); err != nil || parsed.Address != v {
			r.fail("AI_ALLOWED_EMAILS", "want email addresses")
		}
		s.AllowedEmails[i] = strings.ToLower(v)
	}
	if v := r.value("AI_DAILY_TOKENS"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n < 0 {
			r.fail("AI_DAILY_TOKENS", "want a nonnegative integer")
		}
		s.DailyTokens = &n
	}
	s.ReplyTimeout = r.duration("AI_REPLY_TIMEOUT", DefaultAIReplyTimeout, time.Second, 90*time.Second)
	if v := r.value("AI_DAILY_MESSAGES"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 100000 {
			r.fail("AI_DAILY_MESSAGES", "want a number from 0 to 100000")
		}
		s.DailyMessages = n
	}
	if utf8.RuneCountInString(s.Model) > MaxModelName {
		r.fail("AI_MODEL", "want at most %d characters", MaxModelName)
	}
	if s.BaseURL == "" {
		return s
	}
	s.Key = r.optionalSecret("AI_API_KEY")
	if s.Model == "" {
		r.fail("AI_MODEL", "is required with %sAI_BASE_URL", Prefix)
	}
	// The address can hold a password, so no error repeats it.
	if u, err := url.Parse(s.BaseURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		r.fail("AI_BASE_URL", "want an address such as https://llm.example.com/v1")
	}
	return s
}

// push reads the settings of web push: both or none. No error repeats the key.
func (r *reader) push() Push {
	// optionalSecret reports a key that is set twice or whose file cannot be read.
	before := len(r.errs)
	key := r.optionalSecret("VAPID_PRIVATE_KEY")
	unread := len(r.errs) > before
	subject := r.value("VAPID_SUBJECT")
	switch {
	case unread || (key == "" && subject == ""):
		return Push{}
	case key == "":
		r.fail("VAPID_PRIVATE_KEY", "is required with %sVAPID_SUBJECT", Prefix)
		return Push{}
	case subject == "":
		r.fail("VAPID_SUBJECT", "is required with %sVAPID_PRIVATE_KEY", Prefix)
	case !contact(subject):
		r.fail("VAPID_SUBJECT", "want an address such as mailto:user@example.com or https://example.com")
	}
	// The standard and the URL form of Base64, with or without padding.
	text := strings.NewReplacer("+", "-", "/", "_").Replace(strings.TrimRight(strings.TrimSpace(key.Reveal()), "="))
	raw, err := base64.RawURLEncoding.DecodeString(text)
	if err == nil {
		_, err = ecdh.P256().NewPrivateKey(raw)
	}
	if err != nil {
		r.fail("VAPID_PRIVATE_KEY", "want a key of 32 bytes in Base64, for example from `openssl rand -base64 32`")
		return Push{}
	}
	return Push{PrivateKey: secret.String(base64.RawURLEncoding.EncodeToString(raw)), Subject: subject}
}

// contact reports whether a push service can use the address to reach the operator.
func contact(address string) bool {
	u, err := url.Parse(address)
	if err != nil {
		return false
	}
	if u.Scheme == "mailto" {
		return strings.HasPrefix(address, "mailto:") && strings.Contains(u.Opaque, "@")
	}
	return strings.HasPrefix(address, "https://") && u.Host != "" && u.User == nil
}

// LoadAI reads the settings of the model, which is all that the check of a model needs.
func LoadAI(getenv Getenv) (AI, error) {
	r := &reader{getenv: getenv}
	if r.value("AI_BASE_URL") == "" {
		r.fail("AI_BASE_URL", "is required")
	}
	s := r.model()
	return s, errors.Join(r.errs...)
}

// mailRoots adds the authorities of a file to those of the system.
func (r *reader) mailRoots() *x509.CertPool {
	file := r.value("MAIL_CA_FILE")
	if file == "" {
		return nil
	}
	pem, err := os.ReadFile(file) //nolint:gosec // The operator names the file.
	if err != nil {
		r.fail("MAIL_CA_FILE", "%v", err)
		return nil
	}
	pool, err := x509.SystemCertPool()
	if err != nil {
		pool = x509.NewCertPool()
	}
	if !pool.AppendCertsFromPEM(pem) {
		r.fail("MAIL_CA_FILE", "holds no certificate in PEM form")
	}
	return pool
}

func (r *reader) list(name string) []string {
	var out []string
	for v := range strings.SplitSeq(r.value(name), ",") {
		if v = strings.TrimSpace(v); v != "" {
			out = append(out, v)
		}
	}
	return out
}

func (r *reader) duration(name string, fallback, minimum, maximum time.Duration) time.Duration {
	v := r.value(name)
	if v == "" {
		return fallback
	}
	d, err := time.ParseDuration(v)
	if err != nil || d < minimum || d > maximum {
		r.fail(name, "want a duration from %s to %s", minimum, maximum)
		return fallback
	}
	return d
}

func (r *reader) database() Database {
	return Database{URL: r.secret("DATABASE_URL"), Wait: r.duration("DB_WAIT", DefaultDBWait, 0, time.Hour)}
}

// LoadMigration reads the settings of `migrate`: the URL of the owner of the schema.
func LoadMigration(getenv Getenv) (Database, error) {
	r := &reader{getenv: getenv}
	d := Database{URL: r.secret("MIGRATE_DATABASE_URL"), Wait: r.duration("DB_WAIT", DefaultDBWait, 0, time.Hour)}
	return d, errors.Join(r.errs...)
}

func loopback(host string) bool {
	if host == "localhost" {
		return true
	}
	addr, err := netip.ParseAddr(host)
	return err == nil && addr.IsLoopback()
}

// web reads an address of a web server: scheme and host, nothing else.
func (r *reader) web(name string) *url.URL {
	v := r.required(name)
	if v == "" {
		return &url.URL{}
	}
	u, err := url.Parse(strings.TrimSuffix(v, "/"))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.User != nil || u.Fragment != "" {
		r.fail(name, "want an address such as https://app.example.com")
		return &url.URL{}
	}
	return u
}

// LoadService reads the settings of the server. The error lists every problem and holds no secret.
func LoadService(getenv Getenv) (Service, error) {
	r := &reader{getenv: getenv}
	s := Service{
		SMTP:               r.smtp(),
		Database:           r.database(),
		OIDCClientID:       r.required("OIDC_CLIENT_ID"),
		OIDCClientSecret:   r.secret("OIDC_CLIENT_SECRET"),
		OIDCIssuer:         r.required("OIDC_ISSUER"),
		OIDCName:           strings.TrimSpace(r.value("OIDC_NAME")),
		SessionTTL:         r.duration("SESSION_TTL", DefaultSessionTTL, time.Minute, 90*24*time.Hour),
		TrustedProxyHeader: r.value("TRUSTED_PROXY_HEADER"),
		SyncInterval:       r.duration("SYNC_INTERVAL", DefaultSyncInterval, time.Minute, 24*time.Hour),
		PrivateMailHosts:   r.list("PRIVATE_MAIL_HOSTS"),
		MailRoots:          r.mailRoots(),
		AI:                 r.model(),
		Push:               r.push(),
	}
	app := r.web("APP_URL")
	s.AppURL = app.String()
	s.SMTP.Roots = s.MailRoots
	// Plain HTTP sends the session in the clear, so it is for this machine only.
	local := app.Scheme == "http" && loopback(app.Hostname())
	if app.Scheme == "http" && !local {
		r.fail("APP_URL", "needs https, except on a loopback address")
	}
	// Until 0.5 the API had an address of its own.
	if v := strings.TrimSuffix(r.value("PUBLIC_URL"), "/"); v != "" && app.Host != "" && v != s.AppURL {
		r.fail("PUBLIC_URL", "remove it, or set it to the value of %sAPP_URL: the app and the API share one address", Prefix)
	}
	if utf8.RuneCountInString(s.OIDCName) > 60 {
		r.fail("OIDC_NAME", "want at most 60 characters")
	}
	if issuer, err := url.Parse(s.OIDCIssuer); s.OIDCIssuer != "" && (err != nil || issuer.Hostname() == "" || (issuer.Scheme != "https" && (issuer.Scheme != "http" || !local))) {
		r.fail("OIDC_ISSUER", "needs https, except while %sAPP_URL is a loopback address", Prefix)
	} else if issuer != nil {
		if s.OIDCName == "" {
			s.OIDCName = issuer.Hostname()
		}
		s.OIDCKind = providerKind(s.OIDCIssuer)
		if icon := r.value("OIDC_ICON"); icon != "" {
			if icon != "keycloak" || s.OIDCKind != "oidc" {
				r.fail("OIDC_ICON", "want keycloak only for a provider other than Google or Microsoft")
			} else {
				s.OIDCKind = icon
			}
		}
	}
	for e := range strings.SplitSeq(r.value("ALLOWED_EMAILS"), ",") {
		if e = strings.TrimSpace(e); e != "" {
			s.AllowedEmails = append(s.AllowedEmails, e)
		}
	}
	if len(s.AllowedEmails) == 0 {
		r.fail("ALLOWED_EMAILS", "is required: nobody could sign in")
	}
	if app.Host != "" {
		s.AllowedHosts = []string{app.Host}
	}
	for h := range strings.SplitSeq(r.value("ALLOWED_HOSTS"), ",") {
		if h = strings.TrimSpace(h); h != "" {
			if strings.ContainsAny(h, "/ ") {
				r.fail("ALLOWED_HOSTS", "want host names with an optional port, got %q", h)
				continue
			}
			if _, _, err := net.SplitHostPort(h); err != nil {
				h = strings.Trim(h, "[]")
			}
			s.AllowedHosts = append(s.AllowedHosts, h)
		}
	}
	if key := r.secret("SECRETS_ENCRYPTION_KEY"); key != "" {
		parsed, err := seal.ParseKey(key.Reveal())
		if err != nil {
			r.fail("SECRETS_ENCRYPTION_KEY", "%v", err)
		}
		s.EncryptionKey = parsed
	}
	if err := errors.Join(r.errs...); err != nil {
		return Service{}, err
	}
	return s, nil
}

func providerKind(issuer string) string {
	if issuer == "https://accounts.google.com" {
		return "google"
	}
	if rest, ok := strings.CutPrefix(issuer, "https://login.microsoftonline.com/"); ok {
		if tenant, found := strings.CutSuffix(rest, "/v2.0"); found && tenant != "" && !strings.ContainsAny(tenant, "/?#%") {
			return "microsoft"
		}
	}
	return "oidc"
}

// SMTP supplies only the three messages for account deletion.
type SMTP struct {
	Roots            *x509.CertPool
	Host, Port, User string
	Password         secret.String
	Implicit         bool
	From             mail.Address
}

func (r *reader) smtp() SMTP {
	s := SMTP{Host: r.value("SMTP_HOST"), Port: r.value("SMTP_PORT"), User: r.value("SMTP_USER")}
	if s.Host == "" {
		return SMTP{}
	}
	if _, err := netip.ParseAddr(s.Host); err != nil && (strings.ContainsAny(s.Host, " /:@?#\\\t\r\n") || !validHostname(s.Host)) {
		r.fail("SMTP_HOST", "want a host name or IP address")
	}
	if s.Port == "" {
		s.Port = "587"
	}
	if n, err := strconv.ParseUint(s.Port, 10, 16); err != nil || n == 0 {
		r.fail("SMTP_PORT", "want a port from 1 to 65535")
	}
	switch r.value("SMTP_TLS") {
	case "", "starttls":
	case "implicit":
		s.Implicit = true
	default:
		r.fail("SMTP_TLS", "want starttls or implicit")
	}
	s.Password = r.optionalSecret("SMTP_PASSWORD")
	if (s.User == "") != (s.Password == "") {
		r.fail("SMTP_USER", "set both user and password or neither")
	}
	from := r.required("SMTP_FROM")
	a, err := mail.ParseAddress(from)
	if err != nil || strings.IndexFunc(from, unicode.IsControl) >= 0 || strings.IndexFunc(a.Name+a.Address, unicode.IsControl) >= 0 || strings.ContainsAny(a.Address, " <>") {
		r.fail("SMTP_FROM", "want one sender")
	} else {
		s.From = *a
		if s.From.Name == "" {
			s.From.Name = "Inbox Agent"
		}
	}
	return s
}

func validHostname(host string) bool {
	if len(host) > 253 {
		return false
	}
	for _, label := range strings.Split(host, ".") {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, c := range label {
			if c != '-' && !isHostLetter(c) {
				return false
			}
		}
	}
	return true
}

func isHostLetter(c rune) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9'
}
