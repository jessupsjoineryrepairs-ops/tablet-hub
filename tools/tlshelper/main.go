// tlshelper: makes one HTTPS request whose TLS and HTTP/2 handshake looks like Chrome's, because Arlo's login
// (behind Cloudflare) refuses Node's. Reads one JSON request on stdin, writes one JSON answer on stdout.
// DNS goes to public resolvers directly, since a static Go binary has no Android resolver config.
package main

import (
	"context"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"io"
	"net"
	"os"
	"strings"
	"time"

	http "github.com/bogdanfinn/fhttp"
	tls_client "github.com/bogdanfinn/tls-client"
	"github.com/bogdanfinn/tls-client/profiles"
	_ "golang.org/x/crypto/x509roots/fallback"
)

type req struct {
	Method  string            `json:"method"`
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
	Timeout int               `json:"timeout"`
}
type resp struct {
	Status  int                 `json:"status"`
	Headers map[string][]string `json:"headers"`
	Body    string              `json:"body"` // base64
	Error   string              `json:"error,omitempty"`
}

// Root certificates: a bundle file if this device has one (Termux keeps it under $PREFIX/etc/tls), else the
// list built into this program (golang.org/x/crypto/x509roots/fallback), which is used when roots stays nil.
func roots() *x509.CertPool {
	files := []string{os.Getenv("SSL_CERT_FILE"), os.Getenv("PREFIX") + "/etc/tls/cert.pem", "/data/data/com.termux/files/usr/etc/tls/cert.pem", "/etc/ssl/certs/ca-certificates.crt"}
	for _, f := range files {
		if f == "" || f == "/etc/tls/cert.pem" {
			continue
		}
		if b, err := os.ReadFile(f); err == nil {
			p := x509.NewCertPool()
			if p.AppendCertsFromPEM(b) {
				return p
			}
		}
	}
	return nil
}

func out(r resp) { json.NewEncoder(os.Stdout).Encode(r) }

func main() {
	var in req
	if err := json.NewDecoder(os.Stdin).Decode(&in); err != nil {
		out(resp{Error: "bad input: " + err.Error()})
		return
	}
	if in.Timeout <= 0 {
		in.Timeout = 20
	}
	resolver := &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
		d := net.Dialer{Timeout: 4 * time.Second}
		c, err := d.DialContext(ctx, "udp", "1.1.1.1:53")
		if err != nil {
			return d.DialContext(ctx, "udp", "8.8.8.8:53")
		}
		return c, nil
	}}
	c, err := tls_client.NewHttpClient(tls_client.NewNoopLogger(),
		tls_client.WithTimeoutSeconds(in.Timeout),
		tls_client.WithClientProfile(profiles.Chrome_131),
		tls_client.WithCookieJar(tls_client.NewCookieJar()),
		tls_client.WithTransportOptions(&tls_client.TransportOptions{RootCAs: roots()}),
		tls_client.WithDialer(net.Dialer{Timeout: 10 * time.Second, Resolver: resolver}),
	)
	if err != nil {
		out(resp{Error: err.Error()})
		return
	}
	var body io.Reader
	if in.Body != "" {
		body = strings.NewReader(in.Body)
	}
	r, err := http.NewRequest(in.Method, in.URL, body)
	if err != nil {
		out(resp{Error: err.Error()})
		return
	}
	order := []string{}
	for k, v := range in.Headers {
		r.Header.Set(k, v)
		order = append(order, strings.ToLower(k))
	}
	r.Header[http.HeaderOrderKey] = order
	res, err := c.Do(r)
	if err != nil {
		out(resp{Error: err.Error()})
		return
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	out(resp{Status: res.StatusCode, Headers: res.Header, Body: base64.StdEncoding.EncodeToString(b)})
}
