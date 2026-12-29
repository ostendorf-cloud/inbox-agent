// SPDX-License-Identifier: Elastic-2.0

package httpserver_test

import (
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"io"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/mail"
	"net/textproto"
	"strings"
	"testing"
	"time"

	"github.com/ostendorf-cloud/accounts-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/auth"
	"github.com/ostendorf-cloud/inbox-agent/internal/config"
)

func TestAccountMailImplicitTLS(t *testing.T) {
	t.Parallel()
	e := newEnv(t, options{})
	browser := e.signIn(ada)
	ctx := t.Context()
	listener, err := net.ListenTCP("tcp", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = listener.Close() }()
	host, port, _ := net.SplitHostPort(listener.Addr().String())
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(e.mail.CA)
	sender := auth.AccountMail(ctx, config.SMTP{Host: host, Port: port, Roots: roots, Implicit: true, User: "test", Password: "example", From: mail.Address{Address: "accounts@example.com"}}, appURL, e.app).Mail
	var previous string
	for _, locale := range []string{"en-US", "de-DE"} {
		browser.call(http.MethodPatch, "/v1/me", map[string]any{"locale": locale}, http.StatusOK, nil)
		if err := listener.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
			t.Fatal(err)
		}
		done := make(chan error, 1)
		go func() {
			done <- sender.Send(ctx, accounts.Message{Purpose: accounts.Confirmation, Token: strings.Repeat("x", 43), Recipient: ada})
		}()
		message := receiveMail(t, listener, e.mail.TLSCertificate)
		if err := <-done; err != nil {
			t.Fatal(err)
		}
		id := message.Header.Get("Message-ID")
		if id == "" || id == previous {
			t.Fatal("missing or repeated message ID")
		}
		previous = id
		body, err := io.ReadAll(quotedprintable.NewReader(message.Body))
		if err != nil || strings.Contains(string(body), "Verify your address") != (locale == "en-US") || strings.Contains(string(body), "Bestätige deine Adresse") != (locale == "de-DE") {
			t.Fatal("wrong language")
		}
	}
}

func receiveMail(t *testing.T, l net.Listener, cert tls.Certificate) *mail.Message {
	t.Helper()
	conn, err := l.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	if err := conn.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		t.Fatal(err)
	}
	p := textproto.NewConn(tls.Server(conn, &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}))
	for _, step := range []struct{ reply, command string }{
		{"220 test", "EHLO localhost"},
		{"250-test\r\n250 AUTH PLAIN", "AUTH PLAIN " + base64.StdEncoding.EncodeToString([]byte("\x00test\x00example"))},
		{"235 OK", "MAIL FROM:<accounts@example.com>"},
		{"250 OK", "RCPT TO:<" + ada + ">"},
		{"250 OK", "DATA"},
	} {
		if err := p.PrintfLine("%s", step.reply); err != nil {
			t.Fatal(err)
		}
		if line, err := p.ReadLine(); err != nil || line != step.command {
			t.Fatal("unexpected SMTP command")
		}
	}
	if err := p.PrintfLine("354 Send"); err != nil {
		t.Fatal(err)
	}
	data, err := p.ReadDotBytes()
	if err != nil {
		t.Fatal(err)
	}
	if err := p.PrintfLine("250 OK"); err != nil {
		t.Fatal(err)
	}
	msg, err := mail.ReadMessage(strings.NewReader(string(data)))
	if err != nil {
		t.Fatal(err)
	}
	return msg
}
