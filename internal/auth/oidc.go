// SPDX-License-Identifier: Elastic-2.0

package auth

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"

	"github.com/ostendorf-cloud/inbox-agent/internal/db"
)

// openID talks to the provider. The first sign-in discovers it, so a provider that is down does not
// stop the start.
type openID struct {
	*Service
	mu       sync.Mutex
	provider *oidc.Provider
}

func (o *openID) discover(ctx context.Context) (*oidc.Provider, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.provider != nil {
		return o.provider, nil
	}
	// The provider outlives the request, and it keeps the context for its keys.
	p, err := oidc.NewProvider(oidc.ClientContext(context.WithoutCancel(ctx), o.o.Client), o.o.Issuer)
	if err != nil {
		return nil, fmt.Errorf("read the configuration of the OpenID provider: %w", err)
	}
	o.provider = p
	return p, nil
}

func (o *openID) oauth(p *oidc.Provider) *oauth2.Config {
	return &oauth2.Config{
		ClientID: o.o.ClientID, ClientSecret: o.o.ClientSecret.Reveal(), Endpoint: p.Endpoint(),
		RedirectURL: o.o.AppURL + CallbackPath, Scopes: []string{oidc.ScopeOpenID, "email"},
	}
}

// claims are what a checked ID token says about the person.
type claims struct {
	Issuer, Subject, Email string
	// Admitted says that the provider verified the address and that it is on the list.
	Admitted bool
}

// exchange trades the code for an ID token and checks it. since is when a repeated sign-in began,
// zero for the first one. The error names the check and never what the provider sent.
func (o *openID) exchange(ctx context.Context, verifier string, nonce [32]byte, code string, since time.Time) (claims, error) {
	p, err := o.discover(ctx)
	if err != nil {
		return claims{}, err
	}
	ctx = oidc.ClientContext(ctx, o.o.Client)
	tokens, err := o.oauth(p).Exchange(ctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		return claims{}, err
	}
	raw, _ := tokens.Extra("id_token").(string)
	id, err := p.Verifier(&oidc.Config{ClientID: o.o.ClientID, Now: o.o.Now}).Verify(ctx, raw)
	if err != nil {
		return claims{}, errors.New("the ID token is not valid")
	}
	if id.Nonce == "" || sha256.Sum256([]byte(id.Nonce)) != nonce {
		return claims{}, errors.New("the nonce does not match")
	}
	// The subject is half of the key of an identity. Without it, two people would share one.
	if strings.TrimSpace(id.Subject) == "" {
		return claims{}, errors.New("the ID token has no subject")
	}
	var body struct {
		Email string `json:"email"`
		// Some providers send the flag as text.
		EmailVerified any     `json:"email_verified"`
		Party         *string `json:"azp"`
		AuthTime      int64   `json:"auth_time"`
	}
	if err := id.Claims(&body); err != nil {
		return claims{}, errors.New("the claims cannot be read")
	}
	if (body.Party != nil && *body.Party != o.o.ClientID) || (len(id.Audience) > 1 && body.Party == nil) || !slices.Contains(id.Audience, o.o.ClientID) {
		return claims{}, errors.New("the ID token is for another party")
	}
	if !since.IsZero() && (body.AuthTime < since.Unix() || body.AuthTime > o.o.Now().Add(time.Minute).Unix()) {
		return claims{}, errors.New("the provider did not ask the person again")
	}
	email := strings.TrimSpace(body.Email)
	verified := body.EmailVerified == true || body.EmailVerified == "true"
	return claims{
		Issuer: id.Issuer, Subject: id.Subject, Email: email,
		Admitted: verified && db.ValidAddress(email) && o.Allowed(email),
	}, nil
}
