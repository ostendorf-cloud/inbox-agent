// SPDX-License-Identifier: Elastic-2.0

package auth

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ostendorf-cloud/accounts-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/db/sqlcgen"

	"github.com/ostendorf-cloud/inbox-agent/internal/config"
)

type delivery struct {
	config.SMTP
	origin string
	pool   *pgxpool.Pool
}

var errDelivery = errors.New("account mail delivery failed")

// AccountMail bounds both the number of connections and the time each delivery takes.
func AccountMail(ctx context.Context, s config.SMTP, origin string, pool *pgxpool.Pool) *accounts.MailConfig {
	if s.Host == "" {
		return nil
	}
	slots := make(chan struct{}, 8)
	return &accounts.MailConfig{Mail: delivery{s, origin, pool}, Submit: func(work func(context.Context)) bool {
		select {
		case slots <- struct{}{}:
			go func() {
				defer func() { <-slots }()
				job, cancel := context.WithTimeout(ctx, 20*time.Second)
				defer cancel()
				work(job)
			}()
			return true
		default:
			return false
		}
	}}
}

func (d delivery) Send(ctx context.Context, m accounts.Message) error {
	var body, path string
	switch m.Purpose { //nolint:exhaustive // Deny every other purpose, including future ones.
	case accounts.Confirmation:
		path = "/account/verify"
		body = "Verify your address before requesting account deletion. This does not delete your account.\r\nBestätige deine Adresse vor dem Antrag auf Löschung. Dein Konto bleibt bestehen."
	case accounts.DeletionConfirmation:
		path = "/account/delete"
		body = "Review and confirm account deletion.\r\nPrüfe und bestätige die Löschung deines Kontos."
	case accounts.DeletionCompleted:
		body = "Your Inbox Agent account has been deleted.\r\nDein Konto bei Inbox Agent wurde gelöscht."
	default:
		return errDelivery
	}
	if path != "" {
		if m.Token == "" {
			return errDelivery
		}
		until := "Valid until / Gültig bis "
		if d.pool != nil {
			locale, err := sqlcgen.New(d.pool).AccountMailLocale(ctx, m.Recipient)
			if err != nil {
				return errDelivery
			}
			en, de, _ := strings.Cut(body, "\r\n")
			body, until = en, "Valid until "
			if locale == "de-DE" {
				body, until = de, "Gültig bis "
			}
		}
		body += "\r\n\r\n" + d.origin + path + "#" + m.Token + "\r\n" + until + m.ExpiresAt.UTC().Format(time.RFC3339)
	}
	to, err := mail.ParseAddress(m.Recipient)
	if err != nil || to.Address != m.Recipient || strings.ContainsAny(m.Recipient, "<>\r\n") {
		return errDelivery
	}
	if d.send(ctx, to, body) != nil {
		return errDelivery
	}
	return nil
}

func (d delivery) send(ctx context.Context, to *mail.Address, body string) error {
	var dialer net.Dialer
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(d.Host, d.Port))
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close() }()
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	if err = conn.SetDeadline(time.Now().Add(20 * time.Second)); err != nil {
		return err
	}
	secure := &tls.Config{ServerName: d.Host, RootCAs: d.Roots, MinVersion: tls.VersionTLS12}
	stream := conn
	if d.Implicit {
		stream = tls.Client(conn, secure)
	}
	c, err := smtp.NewClient(stream, d.Host)
	if err != nil {
		return err
	}
	if !d.Implicit {
		if err = c.StartTLS(secure); err != nil {
			return err
		}
	}
	if d.User != "" {
		if err = c.Auth(smtp.PlainAuth("", d.User, string(d.Password), d.Host)); err != nil {
			return err
		}
	}
	if err = c.Mail(d.From.Address); err != nil {
		return err
	}
	if err = c.Rcpt(to.Address); err != nil {
		return err
	}
	writer, err := c.Data()
	if err != nil {
		return err
	}
	if _, err = fmt.Fprintf(writer, "From: %s\r\nTo: %s\r\nDate: %s\r\nMessage-ID: <%s@inbox-agent.invalid>\r\nSubject: Inbox Agent - Account / Konto\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n", d.From.String(), to.String(), time.Now().UTC().Format(time.RFC1123Z), uuid.NewString()); err != nil {
		return err
	}
	enc := quotedprintable.NewWriter(writer)
	if _, err = io.WriteString(enc, body); err != nil {
		return err
	}
	if err = enc.Close(); err != nil {
		return err
	}
	return writer.Close()
}
