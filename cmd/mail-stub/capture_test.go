// SPDX-License-Identifier: Elastic-2.0

package main

import (
	"crypto/x509"
	"net"
	"net/mail"
	"strings"
	"testing"

	"github.com/ostendorf-cloud/accounts-go"

	"github.com/ostendorf-cloud/inbox-agent/internal/auth"
	"github.com/ostendorf-cloud/inbox-agent/internal/config"
	"github.com/ostendorf-cloud/inbox-agent/internal/mailstub"
)

func TestCapture(t *testing.T) {
	t.Parallel()
	stub, err := mailstub.Start(mailstub.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer stub.Close()
	ctx := t.Context()
	var lc net.ListenConfig
	l, err := lc.Listen(ctx, "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = l.Close() }()
	var c capture
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			c.receive(conn, stub.TLSCertificate)
		}
	}()
	host, port, _ := net.SplitHostPort(l.Addr().String())
	s := config.SMTP{Host: host, Port: port, Roots: x509.NewCertPool(), From: mail.Address{Name: "Inbox Agent", Address: "accounts@example.com"}}
	const origin = "https://app.example.com"
	msg := accounts.Message{Purpose: accounts.Confirmation, Token: strings.Repeat("x", 43), Recipient: "user@example.com"}
	if err := auth.AccountMail(ctx, s, origin, nil).Mail.Send(ctx, msg); err == nil || strings.Contains(err.Error(), msg.Recipient) {
		t.Fatal("untrusted certificate or unsafe error")
	}
	s.Roots.AppendCertsFromPEM(stub.CA)
	sender := auth.AccountMail(ctx, s, origin, nil).Mail
	for _, purpose := range []accounts.MailPurpose{accounts.Confirmation, accounts.DeletionConfirmation, accounts.DeletionCompleted} {
		msg.Purpose = purpose
		if err := sender.Send(ctx, msg); err != nil {
			t.Fatal(err)
		}
	}
	msg.Purpose = accounts.NewSignIn
	if sender.Send(ctx, msg) == nil {
		t.Fatal("unexpected sign-in notice")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.messages) != 3 || !strings.Contains(c.messages[0], origin+"/account/verify#"+msg.Token) || !strings.Contains(c.messages[1], origin+"/account/delete#"+msg.Token) || strings.Contains(c.messages[2], msg.Token) {
		t.Fatal("wrong delivery")
	}
}
