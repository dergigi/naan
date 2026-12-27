package node

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"time"

	"golang.org/x/net/html"
	"golang.org/x/net/html/charset"
)

func website(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 2048 || (u.Scheme != "http" && u.Scheme != "https") || !strings.Contains(u.Hostname(), ".") || u.Port() != "" || u.User != nil || net.ParseIP(u.Hostname()) != nil || strings.ContainsAny(raw, "\r\n\\") {
		return "", errors.New("use a public HTTP or HTTPS website URL without credentials or custom ports")
	}
	u.Fragment = ""
	return u.String(), nil
}

func public(ip netip.Addr) bool {
	if !ip.Is4() || !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, cidr := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4"} {
		if netip.MustParsePrefix(cidr).Contains(ip) {
			return false
		}
	}
	return true
}

// Resolve each connection once, then dial the validated IP. No environment proxy.
func dial(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip4", host)
	if err != nil {
		return nil, err
	}
	for _, ip := range ips {
		if !public(ip.Unmap()) {
			return nil, errors.New("non-public destination")
		}
	}
	d := net.Dialer{Timeout: 5 * time.Second}
	for _, ip := range ips {
		conn, err := d.DialContext(ctx, "tcp4", net.JoinHostPort(ip.String(), port))
		if err == nil {
			return conn, nil
		}
	}
	return nil, errors.New("no reachable public IPv4 address")
}

var client = &http.Client{Timeout: 15 * time.Second, Transport: &http.Transport{DialContext: dial, ForceAttemptHTTP2: true, TLSHandshakeTimeout: 6 * time.Second, MaxResponseHeaderBytes: 1 << 18, IdleConnTimeout: 30 * time.Second}, CheckRedirect: func(r *http.Request, via []*http.Request) error {
	if len(via) > 4 || via[0].Method != "GET" {
		return errors.New("redirect refused")
	}
	_, err := website(r.URL.String())
	return err
}}

func fetch(ctx context.Context, raw string, limit int64) ([]byte, string, *url.URL, error) {
	if _, err := website(raw); err != nil {
		return nil, "", nil, err
	}
	req, err := http.NewRequestWithContext(ctx, "GET", raw, nil)
	if err != nil {
		return nil, "", nil, err
	}
	req.Header.Set("User-Agent", "NAAN (+https://github.com/dergigi/naan)")
	res, err := client.Do(req)
	if err != nil {
		return nil, "", nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, "", nil, fmt.Errorf("website returned %s", res.Status)
	}
	typ, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	var reader io.Reader = res.Body
	if typ == "text/html" || typ == "text/css" {
		reader, err = charset.NewReader(reader, res.Header.Get("Content-Type"))
		if err != nil {
			return nil, "", nil, err
		}
	}
	b, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if int64(len(b)) > limit {
		return nil, "", nil, errors.New("download too large")
	}
	return b, typ, res.Request.URL, err
}

type download func(context.Context, string, int64) ([]byte, string, *url.URL, error)
type Page struct {
	Title string
	Data  []byte
}

var cssURL = regexp.MustCompile(`(?i)url\(\s*["']?([^"')]+)["']?\s*\)`)

const policy = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'`

func capture(ctx context.Context, source string, load download) (Page, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	data, typ, base, err := load(ctx, source, 5<<20)
	if err != nil {
		return Page{}, err
	}
	if typ != "text/html" {
		return Page{}, errors.New("expected an HTML page")
	}
	doc, err := html.Parse(bytes.NewReader(data))
	if err != nil {
		return Page{}, err
	}
	remaining := int64(12 << 20)
	cache := map[string]string{}
	var asset func(*url.URL, string, bool) string
	style := func(css string, from *url.URL) string {
		return cssURL.ReplaceAllStringFunc(css, func(m string) string {
			ref := cssURL.FindStringSubmatch(m)[1]
			if strings.HasPrefix(ref, "data:") || strings.HasPrefix(ref, "#") {
				return m
			}
			return "url(" + asset(from, ref, false) + ")"
		})
	}
	asset = func(from *url.URL, ref string, css bool) string {
		u, err := from.Parse(ref)
		if err != nil || ref == "" || u.Host != base.Host || u.Scheme != base.Scheme {
			return ""
		}
		key := fmt.Sprint(css, u.String())
		if value, ok := cache[key]; ok {
			remaining -= int64(len(value))
			if remaining < 0 {
				return ""
			}
			return value
		}
		if len(cache) >= 32 || remaining <= 0 || ctx.Err() != nil {
			return ""
		}
		cache[key] = ""
		b, t, location, err := load(ctx, u.String(), min(remaining, 2<<20))
		if err != nil {
			return ""
		}
		remaining -= int64(len(b))
		if css && t == "text/css" {
			cache[key] = style(string(b), location)
		}
		if !css {
			switch t {
			case "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "font/woff", "font/woff2":
				cache[key] = "data:" + t + ";base64," + base64.StdEncoding.EncodeToString(b)
			}
		}
		return cache[key]
	}
	var head *html.Node
	var title string
	readable := false
	var clean func(*html.Node)
	clean = func(n *html.Node) {
		for child := n.FirstChild; child != nil; {
			c := child
			child = c.NextSibling
			if c.Type == html.TextNode && strings.TrimSpace(c.Data) != "" && n.Data != "title" && n.Data != "style" {
				readable = true
			}
			if c.Type != html.ElementNode {
				continue
			}
			attrs := map[string]string{}
			for _, a := range c.Attr {
				attrs[a.Key] = a.Val
			}
			switch c.Data {
			case "script", "iframe", "frame", "object", "embed", "meta", "base", "source", "template", "noscript", "portal", "foreignObject":
				n.RemoveChild(c)
				continue
			case "head":
				head = c
			case "title":
				if c.FirstChild != nil && n.Data == "head" {
					title = strings.TrimSpace(c.FirstChild.Data)
				}
			case "link", "style":
				css := ""
				if c.Data == "style" && c.FirstChild != nil {
					css = style(c.FirstChild.Data, base)
				}
				if c.Data == "link" && strings.EqualFold(attrs["rel"], "stylesheet") {
					css = asset(base, attrs["href"], true)
				}
				if css != "" && !strings.Contains(strings.ToLower(css), "</style") {
					tag := &html.Node{Type: html.ElementNode, Data: "style"}
					tag.AppendChild(&html.Node{Type: html.TextNode, Data: css})
					n.InsertBefore(tag, c)
				}
				n.RemoveChild(c)
				continue
			}
			c.Attr = nil
			for _, a := range attrsToKeep(attrs, c.Data, base) {
				if a.Key == "src" && !strings.HasPrefix(a.Val, "data:image/") {
					a.Val = asset(base, a.Val, false)
					if a.Val == "" {
						continue
					}
				}
				if a.Key == "style" {
					a.Val = style(a.Val, base)
				}
				c.Attr = append(c.Attr, a)
			}
			clean(c)
		}
	}
	clean(doc)
	if head == nil || !readable || strings.HasPrefix(title, "Just a moment") || strings.HasPrefix(title, "Access denied") {
		return Page{}, errors.New("no readable page or access denied")
	}
	for _, attrs := range [][]html.Attribute{{{Key: "http-equiv", Val: "Content-Security-Policy"}, {Key: "content", Val: policy}}, {{Key: "name", Val: "viewport"}, {Key: "content", Val: "width=device-width, initial-scale=1"}}, {{Key: "charset", Val: "utf-8"}}} {
		head.InsertBefore(&html.Node{Type: html.ElementNode, Data: "meta", Attr: attrs}, head.FirstChild)
	}
	var buf bytes.Buffer
	if err := html.Render(&buf, doc); err != nil {
		return Page{}, err
	}
	if buf.Len() > 28<<20 {
		return Page{}, errors.New("HTML exceeds archive size limit")
	}
	if title == "" {
		title = base.Host
	}
	return Page{string([]rune(title)[:min(250, len([]rune(title)))]), buf.Bytes()}, nil
}

func attrsToKeep(attrs map[string]string, tag string, base *url.URL) []html.Attribute {
	var out []html.Attribute
	for _, key := range strings.Fields("id class lang dir title alt width height role aria-label style colspan rowspan viewBox fill d stroke href src") {
		value, ok := attrs[key]
		if !ok {
			continue
		}
		if key == "src" && tag != "img" {
			continue
		}
		if key == "href" {
			if tag != "a" {
				continue
			}
			if !strings.HasPrefix(value, "#") {
				u, err := base.Parse(value)
				if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
					continue
				}
				value = u.String()
			}
		}
		out = append(out, html.Attribute{Key: key, Val: value})
	}
	return out
}
