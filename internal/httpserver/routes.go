// SPDX-License-Identifier: Elastic-2.0

package httpserver

import (
	"cmp"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/ostendorf-cloud/inbox-agent/internal/auth"
)

// mountByHand registers the route the generator leaves out: a stream.
func (s *server) mountByHand(mux *guardedMux) {
	mux.HandleFunc("GET /v1/events", s.streamEvents)
}

// pictureRoute takes an image, the largest body of all requests.
const (
	pictureRoute    = auth.Mount + "/v1/accounts/current/profile/picture"
	maxPictureBytes = 5<<20 + 1
	// maxPictures is how many images the process decodes at once. Each needs some 100 MB at most.
	maxPictures = 2
)

// accounts answers the routes of accounts-go, which check the session, the origin and the CSRF
// token themselves.
func (s *server) accounts(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == pictureRoute && r.Method == http.MethodPut {
		select {
		case s.pictures <- struct{}{}:
			defer func() { <-s.pictures }()
		default:
			writeRateLimited(w, time.Second)
			return
		}
	}
	s.Auth.ServeHTTP(w, r, s.clientKey(r))
}

const (
	// defaultKeepAlive is how often the event stream sends a comment line.
	defaultKeepAlive = 20 * time.Second
	// writeDeadline is how long one write to the stream may take.
	writeDeadline = 10 * time.Second
)

// streamEvents sends the topics that changed. The stream ends when the client goes, when the
// shutdown begins or when the person may no longer read.
func (s *server) streamEvents(w http.ResponseWriter, r *http.Request) {
	id := userFrom(r.Context()).ID
	rc := http.NewResponseController(w)
	// Every write has a deadline: a client that stops reading must not hold the stream for ever.
	write := func(text string) error {
		_ = rc.SetWriteDeadline(time.Now().Add(writeDeadline))
		if _, err := io.WriteString(w, text); err != nil {
			return err
		}
		return rc.Flush()
	}
	ctx := r.Context()
	topics := s.Events.Subscribe(ctx, id)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	// The server has a read timeout, which would end the stream.
	_ = rc.SetReadDeadline(time.Time{})
	if err := write(": connected\n\n"); err != nil {
		return
	}
	ticker := time.NewTicker(cmp.Or(s.KeepAlive, defaultKeepAlive))
	defer ticker.Stop()
	for {
		var err error
		select {
		case <-ctx.Done():
			return
		case <-s.Lifecycle.Done():
			return
		case <-ticker.C:
			// The session may have ended or the address left the list since the stream began.
			if _, err := s.identify(r, auth.Read); err != nil {
				return
			}
			err = write(": keep-alive\n\n")
		case topic, open := <-topics:
			if _, authErr := s.identify(r, auth.Read); !open || authErr != nil {
				return
			}
			err = write(fmt.Sprintf("event: %s\ndata: {}\n\n", topic))
		}
		if err != nil {
			return
		}
	}
}
