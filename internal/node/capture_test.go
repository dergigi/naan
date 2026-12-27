package node

import (
	"context"
	"net/netip"
	"net/url"
	"strings"
	"testing"
)

func fixture(_ context.Context, s string, _ int64) ([]byte, string, *url.URL, error) {
	u, _ := url.Parse(s)
	switch u.Path {
	case "/site.css":
		return []byte("body{color:navy}"), "text/css", u, nil
	case "/image":
		return []byte("picture"), "image/png", u, nil
	}
	return []byte(`<title>Test</title><link rel="stylesheet" href="/site.css"><p onclick="go()">Saved article</p><script>bad()</script><img src="/image">`), "text/html", u, nil
}
func TestCapture(t *testing.T) {
	for _, s := range []string{"127.0.0.1", "10.0.0.1", "100.64.1.1", "169.254.169.254", "::1", "192.168.0.1"} {
		if public(netip.MustParseAddr(s)) {
			t.Fatal(s)
		}
	}
	p, e := capture(context.Background(), "https://example.org/", fixture)
	if e != nil {
		t.Fatal(e)
	}
	for _, part := range []string{"Saved article", "body{color:navy}", "data:image/png;base64,", "Content-Security-Policy"} {
		if !strings.Contains(string(p.Data), part) {
			t.Fatal(part)
		}
	}
	for _, part := range []string{"onclick", "<script", "/image", "site.css"} {
		if strings.Contains(string(p.Data), part) {
			t.Fatal(part)
		}
	}
}
