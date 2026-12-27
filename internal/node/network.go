package node

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"fiatjaf.com/nostr"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

type Network struct {
	Relays, Mirrors []string
}

func Defaults() Network {
	return Network{
		[]string{"wss://relay.primal.net", "wss://relay.nostr.net", "wss://relay.damus.io", "wss://nostr.wine"},
		[]string{"https://blossom.primal.net", "https://cdn.hzrd149.com"},
	}
}

func requestURL(e nostr.Event) string {
	if e.Kind != 17 || e.Content != "📚" || !e.CheckID() || !e.VerifySignature() {
		return ""
	}
	var raw string
	var external, web bool
	for _, tag := range e.Tags {
		if len(tag) < 2 {
			continue
		}
		switch tag[0] {
		case "k":
			if tag[1] != "web" {
				return ""
			}
			web = true
		case "i", "r":
			if tag[0] == "i" {
				external = true
			}
			if raw != "" && raw != tag[1] {
				return ""
			}
			raw = tag[1]
		}
	}
	if external && !web {
		return ""
	}
	s, _ := website(raw)
	return s
}

func reaction(sk nostr.SecretKey, raw string) (nostr.Event, error) {
	e := nostr.Event{Kind: 17, CreatedAt: nostr.Now(), Content: "📚", Tags: nostr.Tags{{"i", raw}, {"k", "web"}, {"r", raw}}}
	err := e.Sign(sk)
	return e, err
}

type reply struct {
	events []nostr.Event
	ok     bool
}

// Only configured secure endpoints use the public-address dialer.
// Plain ws/http endpoints are injected by the loopback fixtures only.
var serviceTransport = &http.Transport{DialContext: dial, IdleConnTimeout: 30 * time.Second, MaxResponseHeaderBytes: 1 << 18}

func serviceClient(raw string) *http.Client {
	hc := &http.Client{Timeout: 45 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if strings.HasPrefix(raw, "wss://") || strings.HasPrefix(raw, "https://") {
		hc.Transport = serviceTransport
	}
	return hc
}

// One bounded NIP-01 exchange per relay. Require EOSE for a negative lookup.
func exchange(ctx context.Context, addr string, f nostr.Filter, publish *nostr.Event) (out reply) {
	c, _, err := websocket.Dial(ctx, addr, &websocket.DialOptions{HTTPClient: serviceClient(addr)})
	if err != nil {
		return
	}
	defer c.CloseNow()
	c.SetReadLimit(512 << 10)
	msg := []any{"REQ", "naan", f}
	if publish != nil {
		msg = []any{"EVENT", *publish}
	}
	if wsjson.Write(ctx, c, msg) != nil {
		return
	}
	for range 512 {
		var frame []json.RawMessage
		if wsjson.Read(ctx, c, &frame) != nil {
			return
		}
		if len(frame) < 2 {
			continue
		}
		var kind, id string
		if json.Unmarshal(frame[0], &kind) != nil || json.Unmarshal(frame[1], &id) != nil {
			continue
		}
		if publish != nil {
			if kind == "OK" && id == publish.ID.Hex() && len(frame) >= 3 {
				out.ok = string(frame[2]) == "true"
				return
			}
			continue
		}
		if id != "naan" {
			continue
		}
		if kind == "EOSE" {
			out.ok = true
			return
		}
		if kind == "CLOSED" {
			return
		}
		if kind != "EVENT" || len(frame) != 3 || len(out.events) >= f.Limit {
			continue
		}
		var e nostr.Event
		if json.Unmarshal(frame[2], &e) == nil && f.Matches(e) && e.CreatedAt <= nostr.Now()+60 && e.CheckID() && e.VerifySignature() {
			out.events = append(out.events, e)
		}
	}
	return
}

func (net Network) query(ctx context.Context, f nostr.Filter, publish *nostr.Event) ([]nostr.Event, int) {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	ch := make(chan reply, len(net.Relays))
	for _, addr := range net.Relays {
		go func() { ch <- exchange(ctx, addr, f, publish) }()
	}
	var events []nostr.Event
	ok := 0
	seen := map[nostr.ID]bool{}
	for range net.Relays {
		r := <-ch
		if r.ok {
			ok++
		}
		for _, e := range r.events {
			if !seen[e.ID] {
				seen[e.ID] = true
				events = append(events, e)
			}
		}
	}
	return events, ok
}
func (net Network) existing(ctx context.Context, raw string) (string, error) {
	events, n := net.query(ctx, nostr.Filter{Kinds: []nostr.Kind{4554, 30041}, Tags: nostr.TagMap{"r": {raw}}, Limit: 10}, nil)
	for _, e := range events {
		for _, t := range e.Tags {
			if len(t) >= 2 && t[0] == "url" {
				u, err := url.Parse(t[1])
				if err == nil && u.Scheme == "https" && u.Host != "" {
					return e.ID.Hex(), nil
				}
			}
		}
	}
	if n == 0 {
		return "", errors.New("could not check for existing archives")
	}
	return "", nil
}
func (net Network) publish(ctx context.Context, e nostr.Event) error {
	if !e.CheckID() || !e.VerifySignature() {
		return errors.New("invalid receipt")
	}
	_, n := net.query(ctx, nostr.Filter{}, &e)
	events, _ := net.query(ctx, nostr.Filter{IDs: []nostr.ID{e.ID}, Limit: 1}, nil)
	if len(events) == 0 {
		return fmt.Errorf("receipt not readable yet (%d relay acknowledgements)", n)
	}
	return nil
}

func upload(ctx context.Context, sk nostr.SecretKey, server, hash string, data []byte) (string, error) {
	auth := nostr.Event{Kind: 24242, CreatedAt: nostr.Now(), Content: "Upload HTML archive", Tags: nostr.Tags{{"t", "upload"}, {"x", hash}, {"expiration", strconv.FormatInt(time.Now().Unix()+300, 10)}}}
	if err := auth.Sign(sk); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, "PUT", server+"/upload", bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Nostr "+base64.StdEncoding.EncodeToString([]byte(auth.String())))
	req.Header.Set("X-SHA-256", hash)
	req.Header.Set("Content-Type", "text/html")
	hc := serviceClient(server)
	res, err := hc.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return "", fmt.Errorf("upload returned %s", res.Status)
	}
	var v struct{ SHA256, URL string }
	if json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&v) != nil || v.SHA256 != hash {
		return "", errors.New("mirror returned wrong digest")
	}
	u, err := url.Parse(v.URL)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		return "", errors.New("invalid mirror URL")
	}
	return v.URL, nil
}
