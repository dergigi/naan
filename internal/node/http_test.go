package node

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestLocalAPI(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	n := testNode(t, dir, Network{})
	server := n.Handler(http.NotFoundHandler())
	call := func(method, path, payload, token, host string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(payload))
		r.Host = host
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		server.ServeHTTP(w, r)
		return w
	}
	if call("GET", "/api/status", "", "", Address).Code != 401 || call("GET", "/api/status", "", n.Token, "other.example").Code != 403 {
		t.Fatal("unprotected API")
	}
	status, err := n.Status()
	if err != nil {
		t.Fatal(err)
	}
	body := `{"Owner":"` + status.Identity + `"}`
	if call("POST", "/api/resolve-owner", body, "", Address).Code != 401 {
		t.Fatal("unprotected owner lookup")
	}
	resolved := call("POST", "/api/resolve-owner", body, n.Token, Address)
	if resolved.Code != 200 || !strings.Contains(resolved.Body.String(), status.Identity) {
		t.Fatal(resolved.Body.String())
	}
	if s, err := n.Status(); err != nil || s.Settings != status.Settings {
		t.Fatal("owner lookup changed policy")
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { n.Run(ctx); close(done) }()
	defer func() { cancel(); <-done }()
	w := call("POST", "/api/archive", `{"URL":"https://example.org/article"}`, n.Token, Address)
	var j Job
	if w.Code != 200 || json.NewDecoder(w.Body).Decode(&j) != nil {
		t.Fatal(w.Body.String())
	}
	for range 100 {
		j, _ = n.Job(j.ID)
		if j.State == "saved" {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	w = call("GET", "/api/files/"+j.ID, "", n.Token, Address)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "Saved article") || !strings.HasPrefix(w.Header().Get("Content-Disposition"), "attachment;") {
		t.Fatal(j)
	}
}
