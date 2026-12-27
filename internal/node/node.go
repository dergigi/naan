package node

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"time"

	"fiatjaf.com/nostr"
	"fiatjaf.com/nostr/nip19"
	_ "modernc.org/sqlite"
)

type Settings struct {
	Policy, Owner string
	Profile       *Profile
}
type Job struct {
	ID, URL, State, Path, Title, Receipt, Error string
	Public                                      bool
	Attempts                                    int
}
type Status struct {
	Name                              string
	NameOptions                       NameOptions
	Defaults                          Network
	Identity, Directory, Message      string
	Settings                          Settings
	Relays, Reachable, Pending, Saved int
	Jobs                              []Job
}
type Node struct {
	defaultName string
	db          *sql.DB
	dir         string
	key         nostr.SecretKey
	Token       string
	net         Network
	load        download
	mu          sync.Mutex
	reachable   int
	message     string
	wake        chan struct{}
}

func Directory() string {
	if path := os.Getenv("NAAN_HOME"); path != "" {
		return path
	}
	home, err := os.UserHomeDir()
	if err != nil {
		panic(err)
	}
	return filepath.Join(home, ".local", "share", "naan")
}

func privateFile(path, value string) (string, error) {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
	if err == nil {
		_, err = file.WriteString(value + "\n")
		closed := file.Close()
		if err != nil {
			return "", err
		}
		if closed != nil {
			return "", closed
		}
	} else if !os.IsExist(err) {
		return "", err
	}
	info, err := os.Lstat(path)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 {
		return "", errors.New("key and token must be private regular files")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	s := strings.TrimSpace(string(b))
	if _, err := hex.DecodeString(s); len(s) != 64 || err != nil {
		return "", errors.New("invalid key or token file")
	}
	return s, nil
}

func Open(dir string, net Network) (*Node, error) {
	if !filepath.IsAbs(dir) {
		return nil, errors.New("NAAN_HOME must be absolute")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("use a private directory with mode 700 for NAAN_HOME")
	}
	if err := os.MkdirAll(filepath.Join(dir, "archives"), 0700); err != nil {
		return nil, err
	}
	secret, err := privateFile(filepath.Join(dir, "node.key"), nostr.Generate().Hex())
	if err != nil {
		return nil, err
	}
	key, err := nostr.SecretKeyFromHex(secret)
	if err != nil {
		return nil, err
	}
	var random [32]byte
	rand.Read(random[:])
	token, err := privateFile(filepath.Join(dir, "token"), hex.EncodeToString(random[:]))
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", filepath.Join(dir, "state.db"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,policy TEXT,owner TEXT);
 INSERT OR IGNORE INTO settings VALUES (1,'local','');
 CREATE TABLE IF NOT EXISTS node_defaults(id INTEGER PRIMARY KEY,name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS profile(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS jobs(
 id TEXT PRIMARY KEY,url TEXT NOT NULL,request TEXT NOT NULL,public INTEGER NOT NULL,
 state TEXT DEFAULT 'queued',attempts INTEGER DEFAULT 0,due INTEGER DEFAULT 0,
 path TEXT DEFAULT '',title TEXT DEFAULT '',hash TEXT DEFAULT '',mirrors TEXT DEFAULT '{}',
 signed TEXT DEFAULT '',receipt TEXT DEFAULT '',error TEXT DEFAULT '',UNIQUE(url,public));`)
	if err != nil {
		db.Close()
		return nil, err
	}
	name, err := defaultName(db)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Node{defaultName: name, dir: dir, db: db, key: key, Token: token, net: net, load: fetch, wake: make(chan struct{}, 1)}, nil
}
func (n *Node) Close() error { return n.db.Close() }
func (n *Node) notify() {
	select {
	case n.wake <- struct{}{}:
	default:
	}
}
func (n *Node) settings() (s Settings, err error) {
	var data string
	err = n.db.QueryRow("SELECT policy,owner,COALESCE(data,'') FROM settings LEFT JOIN profile USING(id) WHERE id=1").Scan(&s.Policy, &s.Owner, &data)
	if err == nil && data != "" {
		err = json.Unmarshal([]byte(data), &s.Profile)
	}
	return
}
func (n *Node) Configure(s Settings) error {
	switch s.Policy {
	case "local", "everyone":
		s.Owner = ""
	case "self", "follows":
		prefix, _, err := nip19.Decode(s.Owner)
		if prefix != "npub" || err != nil {
			return errors.New("enter your public npub")
		}
	default:
		return errors.New("unknown policy")
	}
	tx, err := n.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// CLI policy-only changes must leave the saved name and network intact.
	if s.Profile != nil {
		data, err := s.Profile.encode()
		if err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT OR REPLACE INTO profile(id,data) VALUES(1,?)", data); err != nil {
			return err
		}
	}
	if _, err = tx.Exec("UPDATE settings SET policy=?,owner=? WHERE id=1", s.Policy, s.Owner); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	n.notify()
	return nil
}

const columns = "id,url,state,path,title,receipt,error,public,attempts"

type scanner interface{ Scan(...any) error }

func scan(row scanner) (j Job, err error) {
	err = row.Scan(&j.ID, &j.URL, &j.State, &j.Path, &j.Title, &j.Receipt, &j.Error, &j.Public, &j.Attempts)
	return
}
func (n *Node) Job(id string) (Job, error) {
	return scan(n.db.QueryRow("SELECT "+columns+" FROM jobs WHERE id=?", id))
}
func (n *Node) Status() (s Status, err error) {
	n.mu.Lock()
	s.Reachable = n.reachable
	s.Message = n.message
	n.mu.Unlock()
	s.Directory = n.dir
	s.Identity = nip19.EncodeNpub(n.key.Public())
	s.Defaults = n.net
	s.Settings, err = n.settings()
	s.Name = n.defaultName
	s.NameOptions = names
	if s.Settings.Profile != nil {
		s.Name = s.Settings.Profile.Name
	}
	s.Relays = len(n.network(s.Settings).Relays)
	if err != nil {
		return
	}
	err = n.db.QueryRow("SELECT count(*) FILTER(WHERE state in ('queued','retry')), count(*) FILTER(WHERE path!='') FROM jobs").Scan(&s.Pending, &s.Saved)
	if err != nil {
		return
	}
	rows, err := n.db.Query("SELECT " + columns + " FROM jobs ORDER BY rowid DESC LIMIT 20")
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		j, e := scan(rows)
		if e != nil {
			return s, e
		}
		s.Jobs = append(s.Jobs, j)
	}
	return s, rows.Err()
}

func (n *Node) Archive(raw string) (Job, error) {
	u, err := website(strings.TrimSpace(raw))
	if err != nil {
		return Job{}, err
	}
	e, err := reaction(n.key, u)
	if err != nil {
		return Job{}, err
	}
	return n.enqueue(e, false)
}
func (n *Node) enqueue(e nostr.Event, publish bool) (Job, error) {
	u := requestURL(e)
	if u == "" {
		return Job{}, errors.New("invalid website reaction")
	}
	_, err := n.db.Exec("INSERT OR IGNORE INTO jobs(id,url,request,public) VALUES(?,?,?,?)", e.ID.Hex(), u, e.String(), publish)
	if err != nil {
		return Job{}, err
	}
	j, err := scan(n.db.QueryRow("SELECT "+columns+" FROM jobs WHERE url=? AND public=?", u, publish))
	if !publish {
		n.notify()
	}
	return j, err
}

func (n *Node) poll(ctx context.Context, s Settings) (map[nostr.PubKey]bool, int, error) {
	allowed := map[nostr.PubKey]bool{}
	f := nostr.Filter{Kinds: []nostr.Kind{17}, Since: nostr.Now() - 86400, Limit: 100}
	if s.Policy != "everyone" {
		_, pk, err := nip19.Decode(s.Owner)
		if err != nil {
			return nil, 0, err
		}
		owner, ok := pk.(nostr.PubKey)
		if !ok {
			return nil, 0, errors.New("invalid owner")
		}
		allowed[owner] = true
		if s.Policy == "follows" {
			lists, _ := n.network(s).query(ctx, nostr.Filter{Authors: []nostr.PubKey{owner}, Kinds: []nostr.Kind{3}, Limit: 1}, nil)
			var latest nostr.Event
			for _, e := range lists {
				if e.CreatedAt > latest.CreatedAt {
					latest = e
				}
			}
			if latest.CreatedAt == 0 {
				return nil, 0, errors.New("follow list unavailable")
			}
			for _, tag := range latest.Tags {
				if len(tag) > 1 && tag[0] == "p" {
					if p, err := nostr.PubKeyFromHex(tag[1]); err == nil {
						allowed[p] = true
					}
				}
			}
		}
		if len(allowed) <= 200 {
			for p := range allowed {
				f.Authors = append(f.Authors, p)
			}
		}
	}
	events, count := n.network(s).query(ctx, f, nil)
	if count == 0 {
		return nil, 0, errors.New("no relay answered")
	}
	for _, event := range events {
		if (s.Policy == "everyone" || allowed[event.PubKey]) && requestURL(event) != "" {
			if _, err := n.enqueue(event, true); err != nil {
				return nil, count, err
			}
		}
	}
	return allowed, count, nil
}

func (n *Node) Run(ctx context.Context) {
	var next time.Time
	var previous Settings
	for ctx.Err() == nil {
		s, err := n.settings()
		if err != nil {
			log.Print(err)
			return
		}
		due := time.Now().After(next) || !reflect.DeepEqual(s, previous)
		previous = s
		if due {
			next = time.Now().Add(time.Minute)
			var allowed map[nostr.PubKey]bool
			count := 0
			if s.Policy != "local" {
				allowed, count, err = n.poll(ctx, s)
			}
			n.mu.Lock()
			n.reachable = count
			n.message = ""
			if err != nil {
				n.message = err.Error()
				log.Print(err)
			}
			n.mu.Unlock()
			if err == nil && s.Policy != "local" {
				for range 3 {
					if !n.step(ctx, true, s, allowed) {
						break
					}
				}
			}
		}
		for range 3 {
			if !n.step(ctx, false, s, nil) {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-n.wake:
		case <-time.After(5 * time.Second):
		}
	}
}

func (n *Node) step(ctx context.Context, pub bool, s Settings, allowed map[nostr.PubKey]bool) bool {
	var request string
	var id string
	err := n.db.QueryRow("SELECT id,request FROM jobs WHERE public=? AND state IN ('queued','retry') AND due<=? ORDER BY rowid LIMIT 1", pub, time.Now().Unix()).Scan(&id, &request)
	if errors.Is(err, sql.ErrNoRows) {
		return false
	}
	if err != nil {
		log.Print(err)
		return false
	}
	j, err := n.Job(id)
	if err != nil {
		log.Print(err)
		return false
	}
	var e nostr.Event
	if json.Unmarshal([]byte(request), &e) != nil || requestURL(e) != j.URL {
		return false
	}
	if pub {
		current, err := n.settings()
		if err != nil || !reflect.DeepEqual(current, s) {
			return false
		}
		if e.CreatedAt < nostr.Now()-86400 || (s.Policy != "everyone" && !allowed[e.PubKey]) {
			_, err = n.db.Exec("UPDATE jobs SET state='skipped',error='expired or no longer permitted' WHERE id=?", id)
			return err == nil
		}
	}
	receipt, err := n.process(ctx, j, e, n.network(s))
	if ctx.Err() != nil {
		return false
	}
	state, msg := "saved", ""
	if pub {
		state = "published"
	}
	if err != nil {
		state = "retry"
		if j.Attempts >= 2 {
			state = "failed"
		}
		msg = err.Error()
		log.Printf("job %.12s: %v", id, err)
	}
	_, err = n.db.Exec("UPDATE jobs SET state=?,attempts=attempts+1,error=?,receipt=?,due=? WHERE id=?", state, msg, receipt, time.Now().Unix()+60, id)
	if err != nil {
		log.Print(err)
		return false
	}
	return true
}

func digest(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func (n *Node) process(ctx context.Context, j Job, e nostr.Event, network Network) (string, error) {
	if j.Public {
		id, err := network.existing(ctx, j.URL)
		if err != nil || id != "" {
			return id, err
		}
	}
	var hash, signed, mirrors string
	if err := n.db.QueryRow("SELECT hash,signed,mirrors FROM jobs WHERE id=?", j.ID).Scan(&hash, &signed, &mirrors); err != nil {
		return "", err
	}
	if j.Path == "" {
		page, err := capture(ctx, j.URL, n.load)
		if err != nil {
			return "", err
		}
		hash = digest(page.Data)
		j.Title = page.Title
		j.Path = filepath.Join(n.dir, "archives", hash+".html")
		if err = os.WriteFile(j.Path+".tmp", page.Data, 0600); err != nil {
			return "", err
		}
		if err = os.Rename(j.Path+".tmp", j.Path); err != nil {
			return "", err
		}
		if _, err = n.db.Exec("UPDATE jobs SET path=?,title=?,hash=? WHERE id=?", j.Path, j.Title, hash, j.ID); err != nil {
			return "", err
		}
	}
	if !j.Public {
		return "", nil
	}
	var receipt nostr.Event
	if signed != "" {
		if err := json.Unmarshal([]byte(signed), &receipt); err != nil {
			return "", err
		}
	} else {
		data, err := os.ReadFile(j.Path)
		if err != nil {
			return "", err
		}
		if digest(data) != hash {
			return "", errors.New("saved page changed")
		}
		urls := map[string]string{}
		if err = json.Unmarshal([]byte(mirrors), &urls); err != nil {
			return "", err
		}
		tags := nostr.Tags{{"r", j.URL}, {"x", hash}, {"e", j.ID}, {"p", e.PubKey.Hex(), "", "requester"}, {"m", "text/html"}, {"format", "html"}, {"size", strconv.Itoa(len(data))}, {"title", j.Title}, {"tool", "naan"}}
		accepted := 0
		for _, addr := range network.Mirrors {
			if urls[addr] == "" {
				u, err := upload(ctx, n.key, addr, hash, data)
				if err != nil {
					log.Printf("%s: %v", addr, err)
					continue
				}
				urls[addr] = u
				b, _ := json.Marshal(urls)
				if _, err = n.db.Exec("UPDATE jobs SET mirrors=? WHERE id=?", string(b), j.ID); err != nil {
					return "", err
				}
			}
			accepted++
			tags = append(tags, nostr.Tag{"url", urls[addr]})
		}
		if accepted == 0 {
			return "", errors.New("no mirror accepted the archive")
		}
		receipt = nostr.Event{CreatedAt: nostr.Now(), Kind: 4554, Tags: tags}
		if err = receipt.Sign(n.key); err != nil {
			return "", err
		}
		if _, err = n.db.Exec("UPDATE jobs SET signed=? WHERE id=?", receipt.String(), j.ID); err != nil {
			return "", err
		}
	}
	return receipt.ID.Hex(), network.publish(ctx, receipt)
}
