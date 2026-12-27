package node

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"fiatjaf.com/nostr"
	"fiatjaf.com/nostr/nip19"
)

type ownerTransport func(*http.Request) (*http.Response, error)

func (f ownerTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestResolveOwner(t *testing.T) {
	pk := nostr.Generate().Public()
	want := nip19.EncodeNpub(pk)
	never := ownerTransport(func(r *http.Request) (*http.Response, error) {
		t.Fatal("unexpected external request")
		return nil, nil
	})
	for _, input := range []string{want, "nostr:" + want} {
		if got, err := resolveOwner(t.Context(), input, never); err != nil || got != want {
			t.Fatal(got, err)
		}
	}
	for _, input := range []string{"", "localhost", "name@127.0.0.1", "127.0.0.1", "name@x.example:9000", "https://foo.example/", "@example.org", "a@b@c.example", "npub1bad", "nsec1secret@example.org", "name+extra@example.org", "example.org?name=other"} {
		if _, err := resolveOwner(t.Context(), input, never); err == nil {
			t.Errorf("accepted %q", input)
		}
	}
	for input, name := range map[string]string{"dergigi.com": "_", "_@dergigi.com": "_", " Alice@DERGIGI.COM ": "alice"} {
		calls := 0
		fixture := ownerTransport(func(req *http.Request) (*http.Response, error) {
			calls++
			if req.URL.String() != "https://dergigi.com/.well-known/nostr.json?name="+name || req.Method != "GET" || req.Header.Get("Authorization") != "" {
				t.Fatal(req.URL)
			}
			body := fmt.Sprintf(`{"names":{"%s":"%s"},"relays":{"ignored":["wss://untrusted.example"]}}`, name, pk.Hex())
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
		})
		if got, err := resolveOwner(t.Context(), input, fixture); err != nil || got != want || calls != 1 {
			t.Fatal(input, got, err, calls)
		}
	}
}

func TestOwnerLookupFailsClosed(t *testing.T) {
	for _, test := range []struct {
		status int
		body   string
	}{
		{302, `{}`}, {404, `{}`}, {200, `not JSON`}, {200, `{"names":{"alice":"bad"}}`}, {200, `{"names":{"_":"bad"}}`}, {200, strings.Repeat(" ", 1<<20+1)},
	} {
		calls := 0
		fixture := ownerTransport(func(req *http.Request) (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: test.status, Header: http.Header{"Location": {"https://elsewhere.example/"}}, Body: io.NopCloser(strings.NewReader(test.body))}, nil
		})
		if got, err := resolveOwner(t.Context(), "example.org", fixture); err == nil || got != "" || calls != 1 {
			t.Fatal(test.status, got, err, calls)
		}
	}
}
