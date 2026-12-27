package node

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"
)

// A label is local to this installation. It never replaces the signing key.
type Profile struct {
	Name string
	Network
}

func endpoints(values []string, scheme, label string) error {
	if len(values) == 0 || len(values) > 8 {
		return fmt.Errorf("choose 1 to 8 %s", label)
	}
	seen := map[string]bool{}
	for i, raw := range values {
		raw = strings.TrimSpace(raw)
		u, err := url.Parse(raw)
		if err != nil || len(raw) > 320 || u.Scheme != scheme || u.User != nil || u.Host == "" || u.RawQuery != "" || u.ForceQuery || strings.Contains(raw, "#") || (scheme == "https" && u.Path != "" && u.Path != "/") {
			return fmt.Errorf("check %s entry %d. Use a %s:// address without credentials or query parameters", label, i+1, scheme)
		}
		u.Host = strings.ToLower(u.Host)
		if u.Path == "/" {
			u.Path = ""
		}
		if _, err = website("https://" + u.Host); err != nil || strings.HasSuffix(u.Host, ":") {
			return fmt.Errorf("use a public domain without a custom port for %s entry %d", label, i+1)
		}
		if seen[u.String()] {
			return fmt.Errorf("duplicate address in %s", label)
		}
		seen[u.String()] = true
		values[i] = u.String()
	}
	return nil
}

func (p *Profile) encode() (string, error) {
	p.Name = strings.TrimSpace(p.Name)
	if p.Name == "" || utf8.RuneCountInString(p.Name) > 48 || strings.IndexFunc(p.Name, unicode.IsControl) >= 0 || strings.Contains(strings.ToLower(p.Name), "nsec1") {
		return "", errors.New("choose a node name of 1 to 48 characters, without secret keys")
	}
	if err := endpoints(p.Relays, "wss", "Nostr relays"); err != nil {
		return "", err
	}
	if err := endpoints(p.Mirrors, "https", "Blossom servers"); err != nil {
		return "", err
	}
	data, err := json.Marshal(p)
	return string(data), err
}

func (n *Node) network(s Settings) Network {
	if s.Profile != nil {
		return s.Profile.Network
	}
	return n.net
}
