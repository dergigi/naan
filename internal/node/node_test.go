package node

import (
	"context"
	"encoding/json"
	"fiatjaf.com/nostr"
	"fiatjaf.com/nostr/nip19"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
)

func testNode(t *testing.T, dir string, net Network) *Node {
	t.Helper()
	n, err := Open(dir, net)
	if err != nil {
		t.Fatal(err)
	}
	n.load = fixture
	t.Cleanup(func() { n.Close() })
	return n
}
func TestLocal(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	n := testNode(t, dir, Network{})
	j, err := n.Archive("https://example.org")
	if err != nil {
		t.Fatal(err)
	}
	if !n.step(t.Context(), false, Settings{}, nil) {
		t.Fatal("not processed")
	}
	j, _ = n.Job(j.ID)
	if j.State != "saved" || j.Public || j.Receipt != "" {
		t.Fatal(j)
	}
	if _, err = os.Stat(j.Path); err != nil {
		t.Fatal(err)
	}
}

func TestWebRequest(t *testing.T) {
	sk := nostr.Generate()
	e, err := reaction(sk, "https://news.example/")
	if err != nil {
		t.Fatal(err)
	}
	if requestURL(e) != "https://news.example/" {
		t.Fatal("request parsing")
	}
	forged := e
	forged.Content = "other"
	if requestURL(forged) != "" {
		t.Fatal("forgery accepted")
	}
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	var mu sync.Mutex
	var posted nostr.Event
	var puts int
	visible := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/upload" {
			mu.Lock()
			puts++
			mu.Unlock()
			h := r.Header.Get("X-SHA-256")
			if !strings.HasPrefix(r.Header.Get("Authorization"), "Nostr ") {
				t.Error("missing auth")
			}
			json.NewEncoder(w).Encode(map[string]string{"sha256": h, "url": "https://mirror.invalid/" + h + ".html"})
			return
		}
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		ctx := context.Background()
		var msg []json.RawMessage
		if wsjson.Read(ctx, c, &msg) != nil {
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if string(msg[0]) == `"EVENT"` {
			var v nostr.Event
			if json.Unmarshal(msg[1], &v) != nil || v.Kind != 4554 || !v.CheckID() || !v.VerifySignature() {
				t.Error("bad signature")
				return
			}
			if posted.Kind != 0 && v.ID != posted.ID {
				t.Error("new ID on retry")
			}
			posted = v
			wsjson.Write(ctx, c, []any{"OK", v.ID.Hex(), true, ""})
			return
		}
		wsjson.Write(ctx, c, []any{"EVENT", "naan", e})
		if visible && posted.Kind != 0 {
			wsjson.Write(ctx, c, []any{"EVENT", "naan", posted})
		}
		wsjson.Write(ctx, c, []any{"EOSE", "naan"})
	}))
	defer server.Close()
	net := Network{[]string{"ws" + server.URL[4:]}, []string{server.URL}}
	n := testNode(t, dir, net)
	s := Settings{Policy: "self", Owner: nip19.EncodeNpub(sk.Public())}
	if err = n.Configure(s); err != nil {
		t.Fatal(err)
	}
	a, _, err := n.poll(t.Context(), s)
	if err != nil {
		t.Fatal(err)
	}
	n.step(t.Context(), true, s, a)
	j, err := n.Job(e.ID.Hex())
	if err != nil || j.State != "retry" || j.Receipt == "" {
		t.Fatal(j, err)
	}
	n.Close()
	n = testNode(t, dir, net)
	n.db.Exec("UPDATE jobs SET due=0")
	mu.Lock()
	visible = true
	mu.Unlock()
	n.step(t.Context(), true, s, a)
	j, _ = n.Job(j.ID)
	mu.Lock()
	defer mu.Unlock()
	if puts != 1 || j.State != "published" || j.Receipt != posted.ID.Hex() || !posted.Tags.ContainsAny("e", []string{e.ID.Hex()}) {
		t.Fatal(puts, j)
	}
}
