// SPDX-License-Identifier: Elastic-2.0

package main

import (
	"context"
	"crypto/tls"
	"io"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/mail"
	"net/textproto"
	"strings"
	"sync"
	"time"
)

// capture has no relay. Only the invented account of Compose is accepted.
type capture struct {
	mu       sync.Mutex
	messages []string
}

func (c *capture) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	host, _, _ := net.SplitHostPort(r.Host)
	if (host != "localhost" && host != "127.0.0.1") || r.URL.Path != "/" || r.Method != "GET" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	c.mu.Lock()
	defer c.mu.Unlock()
	_, _ = io.WriteString(w, strings.Join(c.messages, "\n\n"))
}

func (c *capture) receive(conn net.Conn, cert tls.Certificate) {
	defer func() { _ = conn.Close() }()
	if conn.SetDeadline(time.Now().Add(10*time.Second)) != nil {
		return
	}
	p := textproto.NewConn(conn)
	step := func(reply, command string) bool {
		if p.PrintfLine("%s", reply) != nil {
			return false
		}
		line, err := p.ReadLine()
		return err == nil && strings.HasPrefix(line, command)
	}
	if !step("220 mail-stub", "EHLO ") || !step("250-mail-stub\r\n250 STARTTLS", "STARTTLS") || p.PrintfLine("220 Ready") != nil {
		return
	}
	p = textproto.NewConn(tls.Server(conn, &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}))
	if line, err := p.ReadLine(); err != nil || !strings.HasPrefix(line, "EHLO ") || !step("250 mail-stub", "MAIL FROM:<accounts@example.com>") || !step("250 OK", "RCPT TO:<user@example.com>") || !step("250 OK", "DATA") || p.PrintfLine("354 Send") != nil {
		return
	}
	m, err := mail.ReadMessage(io.LimitReader(p.DotReader(), 16384))
	if err != nil {
		return
	}
	body, err := io.ReadAll(quotedprintable.NewReader(m.Body))
	if err != nil {
		return
	}
	c.mu.Lock()
	c.messages = append(c.messages, string(body))
	if len(c.messages) > 20 {
		c.messages = c.messages[1:]
	}
	c.mu.Unlock()
	_ = p.PrintfLine("250 OK")
}

func startCapture(ctx context.Context, cert tls.Certificate) error {
	var lc net.ListenConfig
	listener, err := lc.Listen(ctx, "tcp", ":2587")
	if err != nil {
		return err
	}
	c := new(capture)
	web := &http.Server{Addr: ":8092", Handler: c, ReadHeaderTimeout: 5 * time.Second}
	context.AfterFunc(ctx, func() { _ = listener.Close(); _ = web.Close() })
	go func() { _ = web.ListenAndServe() }()
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go c.receive(conn, cert)
		}
	}()
	return nil
}
