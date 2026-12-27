package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/dergigi/naan/internal/node"
)

const base = "http://" + node.Address
const help = `naan status                 Show this node and recent jobs
naan archive URL            Save one local HTML file, without publishing
naan dashboard              Print a private dashboard link
naan start self OWNER       Publish for your own 📚 requests
naan start follows OWNER    Include people you follow
naan start everyone         Accept requests from anyone
naan pause                  Stop polling for public requests

OWNER can be an npub, a NIP-05 address or a bare domain.`

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run(args []string) error {
	if len(args) == 0 || args[0] == "--help" || args[0] == "help" {
		fmt.Println(help)
		return nil
	}
	b, err := os.ReadFile(filepath.Join(node.Directory(), "token"))
	if err != nil {
		return errors.New("start naand first")
	}
	token := strings.TrimSpace(string(b))
	call := func(path string, data, out any) error {
		method := "GET"
		var body io.Reader
		if data != nil {
			method = "POST"
			payload, _ := json.Marshal(data)
			body = bytes.NewReader(payload)
		}
		req, err := http.NewRequest(method, base+"/api/"+path, body)
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		client := http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		res, err := client.Do(req)
		if err != nil {
			return fmt.Errorf("is naand running? %w", err)
		}
		defer res.Body.Close()
		if res.StatusCode != 200 {
			b, _ := io.ReadAll(io.LimitReader(res.Body, 512))
			return errors.New(strings.TrimSpace(string(b)))
		}
		return json.NewDecoder(res.Body).Decode(out)
	}
	switch args[0] {
	case "status", "dashboard":
		var s node.Status
		if err := call("status", nil, &s); err != nil {
			return err
		}
		if args[0] == "dashboard" {
			fmt.Println("Private dashboard link. Keep it secret.\n" + base + "/#" + token)
			return nil
		}
		if s.Name != "" {
			fmt.Println(s.Name)
		} else if s.Settings.Profile != nil {
			fmt.Println(s.Settings.Profile.Name)
		}
		fmt.Printf("NAAN · %s\n%s\n%d saved · %d pending · %d/%d relays answered\n", s.Settings.Policy, s.Identity, s.Saved, s.Pending, s.Reachable, s.Relays)
		if s.Message != "" {
			fmt.Println(s.Message)
		}
		for _, j := range s.Jobs {
			fmt.Printf("%-10s %s %s %s\n", j.State, j.URL, j.Path, j.Error)
		}
	case "archive":
		if len(args) != 2 {
			return errors.New(help)
		}
		var j node.Job
		if err := call("archive", map[string]string{"URL": args[1]}, &j); err != nil {
			return err
		}
		deadline := time.Now().Add(100 * time.Second)
		for j.State == "queued" && time.Now().Before(deadline) {
			time.Sleep(400 * time.Millisecond)
			if err := call("jobs/"+j.ID, nil, &j); err != nil {
				return err
			}
		}
		if j.State != "saved" {
			return fmt.Errorf("%s %s (check naan status)", j.State, j.Error)
		}
		fmt.Println(j.Path)
	case "start", "pause":
		s := node.Settings{Policy: "local"}
		if args[0] == "start" {
			if len(args) < 2 || len(args) > 3 {
				return errors.New(help)
			}
			s.Policy = args[1]
			if len(args) == 3 && (s.Policy == "self" || s.Policy == "follows") {
				owner, err := node.ResolveOwner(context.Background(), args[2])
				if err != nil {
					return err
				}
				s.Owner = owner
				fmt.Println("Request account:", owner)
			}
		}
		if err := call("settings", s, &s); err != nil {
			return err
		}
		fmt.Println("Request policy:", s.Policy)
	default:
		return errors.New(help)
	}
	return nil
}
