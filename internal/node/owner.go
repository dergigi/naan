package node

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"fiatjaf.com/nostr"
	"fiatjaf.com/nostr/nip05"
	"fiatjaf.com/nostr/nip19"
	"golang.org/x/net/idna"
)

var invalidOwner = errors.New("enter an npub, a NIP-05 address or a domain such as dergigi.com")

// Resolve once at setup. Never use relay hints or re-resolve a saved account.
func ResolveOwner(ctx context.Context, input string) (string, error) {
	return resolveOwner(ctx, input, serviceTransport)
}

func resolveOwner(ctx context.Context, input string, transport http.RoundTripper) (string, error) {
	input = strings.ToLower(strings.TrimSpace(input))
	input = strings.TrimPrefix(input, "nostr:")
	if input == "" || len(input) > 320 || strings.Contains(input, "nsec1") {
		return "", invalidOwner
	}
	if strings.HasPrefix(input, "npub1") && !strings.Contains(input, ".") {
		prefix, _, err := nip19.Decode(input)
		if err != nil || prefix != "npub" {
			return "", invalidOwner
		}
		return input, nil
	}
	// NIP-05 treats a bare domain as the name "_".
	local, host, found := strings.Cut(input, "@")
	if !found {
		local, host = "_", input
	}
	domain, err := idna.Lookup.ToASCII(host)
	if err != nil || len(domain) > 253 || strings.Contains(local, "+") || strings.Contains(domain, "_") {
		return "", invalidOwner
	}
	name, domain, err := nip05.ParseIdentifier(local + "@" + domain)
	if err != nil {
		return "", invalidOwner
	}
	endpoint := "https://" + domain + "/.well-known/nostr.json?name=" + url.QueryEscape(name)
	if _, err = website(endpoint); err != nil {
		return "", invalidOwner
	}

	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", invalidOwner
	}
	req.Header.Set("Accept", "application/json")
	// Use NAAN's public-address-only transport. NIP-05 forbids redirects.
	client := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return "", errors.New("could not reach the NIP-05 domain. Check the address or use an npub")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", errors.New("the domain did not return a NIP-05 record. Check the address or use an npub")
	}
	const limit = 1 << 20
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	var record struct {
		Names map[string]string `json:"names"`
	}
	if err != nil || len(data) > limit || json.Unmarshal(data, &record) != nil {
		return "", errors.New("invalid or oversized NIP-05 response")
	}
	raw, ok := record.Names[name]
	if !ok {
		return "", errors.New("no NIP-05 entry for this name. Check the address or use an npub")
	}
	pk, err := nostr.PubKeyFromHex(raw)
	if err != nil {
		return "", errors.New("the NIP-05 entry contains an invalid public key")
	}
	return nip19.EncodeNpub(pk), nil
}
