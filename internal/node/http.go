package node

import (
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const Address = "127.0.0.1:4554"

func (n *Node) Handler(ui http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/status", func(w http.ResponseWriter, r *http.Request) {
		s, err := n.Status()
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		json.NewEncoder(w).Encode(s)
	})
	mux.HandleFunc("POST /api/resolve-owner", func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Owner string }
		if json.NewDecoder(r.Body).Decode(&req) != nil {
			http.Error(w, invalidOwner.Error(), http.StatusBadRequest)
			return
		}
		npub, err := ResolveOwner(r.Context(), req.Owner)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"Owner": npub})
	})
	mux.HandleFunc("POST /api/settings", func(w http.ResponseWriter, r *http.Request) {
		var s Settings
		if json.NewDecoder(r.Body).Decode(&s) != nil {
			http.Error(w, "invalid settings", 400)
			return
		}
		if err := n.Configure(s); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		json.NewEncoder(w).Encode(s)
	})
	mux.HandleFunc("POST /api/archive", func(w http.ResponseWriter, r *http.Request) {
		var req struct{ URL string }
		if json.NewDecoder(r.Body).Decode(&req) != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		j, err := n.Archive(req.URL)
		if err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		json.NewEncoder(w).Encode(j)
	})
	mux.HandleFunc("GET /api/jobs/{id}", func(w http.ResponseWriter, r *http.Request) {
		j, err := n.Job(r.PathValue("id"))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		json.NewEncoder(w).Encode(j)
	})
	mux.HandleFunc("GET /api/files/{id}", func(w http.ResponseWriter, r *http.Request) {
		j, err := n.Job(r.PathValue("id"))
		if err != nil || j.Path == "" {
			http.NotFound(w, r)
			return
		}
		f, err := os.Open(j.Path)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", "attachment; filename="+filepath.Base(j.Path))
		http.ServeContent(w, r, info.Name(), info.ModTime(), f)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != Address && r.Host != "localhost:4554" {
			http.Error(w, "invalid host", 403)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			ui.ServeHTTP(w, r)
			return
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+n.Token)) != 1 {
			http.Error(w, "run naan dashboard to connect", 401)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 8192)
		w.Header().Set("Content-Type", "application/json")
		mux.ServeHTTP(w, r)
	})
}
