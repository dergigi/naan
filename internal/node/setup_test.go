package node

import (
	"os"
	"reflect"
	"regexp"
	"testing"
)

func TestSetup(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	n := testNode(t, dir, Defaults())
	before, err := n.Status()
	if err != nil || before.Settings.Policy != "local" || before.Settings.Profile != nil {
		t.Fatal(before, err)
	}
	if _, err = n.Archive("https://example.org"); err != nil {
		t.Fatal(err)
	}
	s := Settings{Policy: "local", Profile: &Profile{Name: "  Kitchen  ", Network: Network{[]string{"wss://RELAY.example.org/feed"}, []string{"https://blossom.example.org/"}}}}
	if err = n.Configure(s); err != nil {
		t.Fatal(err)
	}
	if s.Profile.Name != "Kitchen" || s.Profile.Relays[0] != "wss://relay.example.org/feed" || s.Profile.Mirrors[0] != "https://blossom.example.org" {
		t.Fatal(s.Profile)
	}
	for _, bad := range []string{"http://insecure.example", "https://user:pass@example.org", "https://127.0.0.1", "https://foo.example/path", "https://foo.example/?secret=1"} {
		invalid := Settings{Policy: "everyone", Profile: &Profile{Name: "Bad", Network: Network{[]string{"wss://relay.example.org"}, []string{bad}}}}
		if n.Configure(invalid) == nil {
			t.Fatal(bad)
		}
	}
	after, err := n.Status()
	if err != nil || !reflect.DeepEqual(after.Settings, s) {
		t.Fatal("failed setup changed current policy", after, err)
	}
	if err = n.Configure(Settings{Policy: "self", Owner: before.Identity}); err != nil {
		t.Fatal(err)
	}
	n.Close()
	n = testNode(t, dir, Defaults())
	saved, err := n.Status()
	if err != nil || saved.Name != "Kitchen" || saved.Settings.Policy != "self" || !reflect.DeepEqual(saved.Settings.Profile, s.Profile) || saved.Identity != before.Identity || saved.Pending != 1 || !reflect.DeepEqual(n.network(saved.Settings), s.Profile.Network) {
		t.Fatal(saved, err)
	}
}
func TestRelayValidation(t *testing.T) {
	for _, list := range [][]string{nil, {"ws://relay.example"}, {"wss://host.example", "wss://HOST.example/"}, {"wss://169.254.169.254"}, {"wss://relay.example:1234"}, {"wss://relay.example#private"}} {
		if endpoints(list, "wss", "relays") == nil {
			t.Fatal(list)
		}
	}
}

func TestGeneratedName(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	n := testNode(t, dir, Defaults())
	before, err := n.Status()
	if err != nil || !regexp.MustCompile(`^[A-Z][a-z]+ (Naan|Flatbread|Pita|Roti|Chapati|Paratha|Lavash) [1-9][0-9]{2}$`).MatchString(before.Name) {
		t.Fatal(before.Name, err)
	}
	if err = n.Configure(Settings{Policy: "self", Owner: before.Identity}); err != nil {
		t.Fatal(err)
	}
	n.Close()
	n = testNode(t, dir, Defaults())
	after, err := n.Status()
	if err != nil || before.Name != after.Name || after.Identity != before.Identity || after.Settings.Profile != nil || after.Settings.Owner != before.Identity {
		t.Fatal("restart or policy change modified the generated name or identity", err)
	}
}
