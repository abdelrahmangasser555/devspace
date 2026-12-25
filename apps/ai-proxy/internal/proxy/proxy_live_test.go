package proxy

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const proxyTestDB = "devspace_proxy_test"

var (
	liveOnce sync.Once
	livePool *pgxpool.Pool
	liveErr  error
)

func liveDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	liveOnce.Do(func() {
		liveErr = setupProxyTestDB()
	})
	if liveErr != nil {
		t.Fatalf("proxy test database: %v", liveErr)
	}
	return livePool
}

func setupProxyTestDB() error {
	ctx := context.Background()
	adminURL := "postgres://devspace:devspace@127.0.0.1:5432/postgres"
	admin, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		return err
	}
	defer admin.Close(ctx)

	var exists bool
	if err := admin.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = $1)`, proxyTestDB).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		if _, err := admin.Exec(ctx, `CREATE DATABASE `+proxyTestDB+` OWNER devspace`); err != nil && !strings.Contains(err.Error(), "already exists") {
			return err
		}
	}

	dbURL := "postgres://devspace:devspace@127.0.0.1:5432/" + proxyTestDB
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		return err
	}
	if err := applyProxyMigrations(ctx, pool); err != nil {
		pool.Close()
		return err
	}
	livePool = pool
	return nil
}

func applyProxyMigrations(ctx context.Context, pool *pgxpool.Pool) error {
	_, err := pool.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			id TEXT PRIMARY KEY,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)
	`)
	if err != nil {
		return err
	}
	dir, err := migrationsDir()
	if err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !strings.HasSuffix(name, ".sql") {
			continue
		}
		var applied bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE id = $1)`, name).Scan(&applied); err != nil {
			return err
		}
		if applied {
			continue
		}
		sql, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			return err
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, string(sql)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("%s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING`, name); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}
	return nil
}

func migrationsDir() (string, error) {
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		return "", fmt.Errorf("could not locate proxy tests")
	}
	dir := filepath.Clean(filepath.Join(filepath.Dir(file), "../../../../packages/db/migrations"))
	if _, err := os.Stat(dir); err != nil {
		return "", err
	}
	return dir, nil
}

type liveUser struct {
	userID  string
	tokenID string
	token   string
}

func seedLiveUser(t *testing.T, pool *pgxpool.Pool, provider string, limit int64) liveUser {
	t.Helper()
	ctx := context.Background()
	suffix := randomHex(6)
	user := liveUser{
		userID:  "usr_proxy_" + suffix,
		tokenID: "tok_proxy_" + suffix,
		token:   "dsp_proxy_" + suffix + randomHex(8),
	}
	email := user.userID + "@devspace.test"
	_, err := pool.Exec(ctx, `
		INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
		VALUES ($1, $2, $3, TRUE, 'developer', 'local', TRUE)
	`, user.userID, "Proxy "+suffix, email)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	sum := sha256.Sum256([]byte(user.token))
	_, err = pool.Exec(ctx, `
		INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash)
		VALUES ($1, $2, 'live', $3, $4)
	`, user.tokenID, user.userID, user.token[:12], hex.EncodeToString(sum[:]))
	if err != nil {
		t.Fatalf("insert token: %v", err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO allowances (id, user_id, provider, meter_id, kind, label, limit_units)
		VALUES ($1, $2, $3, $4, 'monthly', 'Monthly', $5)
	`, "alw_"+suffix, user.userID, provider, provider+"-monthly", limit)
	if err != nil {
		t.Fatalf("insert allowance: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM "user" WHERE id = $1`, user.userID)
	})
	return user
}

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func startProxy(t *testing.T, pool *pgxpool.Pool, upstream http.Handler) *httptest.Server {
	t.Helper()
	up := httptest.NewServer(upstream)
	t.Cleanup(up.Close)
	proxy := httptest.NewServer(New(pool, up.URL, "test-cliproxy-key"))
	t.Cleanup(proxy.Close)
	return proxy
}

func slowClaudeUpstream(delay time.Duration) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/messages" {
			http.NotFound(w, r)
			return
		}
		time.Sleep(delay)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"msg_live","type":"message","role":"assistant","content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":12,"output_tokens":8}}`))
	})
}

func postClaude(proxyURL, token string, body []byte) (int, []byte, error) {
	req, err := http.NewRequest(http.MethodPost, proxyURL+"/anthropic/v1/messages", bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	out, err := io.ReadAll(resp.Body)
	return resp.StatusCode, out, err
}

func allowanceState(t *testing.T, pool *pgxpool.Pool, userID, provider string) (used, reserved, limit int64) {
	t.Helper()
	err := pool.QueryRow(context.Background(), `
		SELECT used_units, reserved_units, limit_units FROM allowances WHERE user_id = $1 AND provider = $2
	`, userID, provider).Scan(&used, &reserved, &limit)
	if err != nil {
		t.Fatalf("allowance: %v", err)
	}
	return used, reserved, limit
}

func waitSettled(t *testing.T, pool *pgxpool.Pool, userID, provider string) (used, reserved, limit int64) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		used, reserved, limit = allowanceState(t, pool, userID, provider)
		if reserved == 0 {
			return used, reserved, limit
		}
		if time.Now().After(deadline) {
			t.Fatalf("reservation did not settle: used=%d reserved=%d", used, reserved)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestSingleRequestSettlesReservation(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000)
	proxy := startProxy(t, pool, slowClaudeUpstream(0))
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	code, out, err := postClaude(proxy.URL, user.token, body)
	if err != nil {
		t.Fatal(err)
	}
	if code != http.StatusOK {
		t.Fatalf("status %d body %s", code, out)
	}
	used, reserved, _ := waitSettled(t, pool, user.userID, "claude")
	if reserved != 0 || used != 20 {
		t.Fatalf("single request used=%d reserved=%d body=%s", used, reserved, out)
	}
}

func TestClientDisconnectMidStreamChargesEstimate(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "codex", 1_000_000)
	started := make(chan struct{})
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		flusher, _ := w.(http.Flusher)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("event: response.created\ndata: {\"type\":\"response.created\",\"response\":{\"id\":\"resp_live\"}}\n\n"))
		if flusher != nil {
			flusher.Flush()
		}
		close(started)
		time.Sleep(250 * time.Millisecond)
		_, _ = w.Write([]byte("event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"partial Codex output before the client left\"}\n\n"))
		if flusher != nil {
			flusher.Flush()
		}
		select {
		case <-r.Context().Done():
			return
		case <-time.After(800 * time.Millisecond):
		}
		_, _ = w.Write([]byte("event: response.completed\ndata: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":10,\"output_tokens\":9}}}\n\n"))
	})
	proxy := startProxy(t, pool, upstream)

	ctx, cancel := context.WithCancel(context.Background())
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, proxy.URL+"/codex/v1/responses", bytes.NewReader([]byte(`{"model":"codex-mock","stream":true,"input":"disconnect me mid stream please"}`)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream did not start streaming")
	}
	buf := make([]byte, 64)
	_, _ = resp.Body.Read(buf)
	cancel()
	_ = resp.Body.Close()

	deadline := time.Now().Add(3 * time.Second)
	var units int64
	var estimated bool
	var status string
	for {
		err := pool.QueryRow(context.Background(), `
			SELECT units, estimated, status FROM usage_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1
		`, user.userID).Scan(&units, &estimated, &status)
		if err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("usage record missing after disconnect: %v", err)
		}
		time.Sleep(20 * time.Millisecond)
	}
	if status != "interrupted" {
		t.Fatalf("status=%s want interrupted", status)
	}
	if !estimated {
		t.Fatal("disconnected stream must be marked estimated")
	}
	if units <= 1 {
		t.Fatalf("units=%d, a Codex reply stopped before the last event must not cost 1", units)
	}
	_, reserved, _ := waitSettled(t, pool, user.userID, "codex")
	if reserved != 0 {
		t.Fatalf("reserved leftover %d", reserved)
	}
}

func TestGzipUpstreamUsageIsCounted(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000)
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var buf bytes.Buffer
		gz := gzip.NewWriter(&buf)
		_, _ = gz.Write([]byte(`{"id":"msg_gzip","type":"message","role":"assistant","content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":12,"output_tokens":8}}`))
		_ = gz.Close()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Encoding", "gzip")
		_, _ = w.Write(buf.Bytes())
	})
	proxy := startProxy(t, pool, upstream)
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/anthropic/v1/messages", bytes.NewReader([]byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept-Encoding", "gzip")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status %d body %s", resp.StatusCode, body)
	}
	used, _, _ := waitSettled(t, pool, user.userID, "claude")
	if used != 20 {
		t.Fatalf("gzip usage used=%d want 20", used)
	}
	var estimated bool
	if err := pool.QueryRow(context.Background(), `SELECT estimated FROM usage_records WHERE user_id = $1`, user.userID).Scan(&estimated); err != nil {
		t.Fatal(err)
	}
	if estimated {
		t.Fatal("decoded gzip usage should be recorded as complete usage")
	}
}

func TestOversizedBodyIsRejectedAfterAuth(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000)
	proxy := startProxy(t, pool, slowClaudeUpstream(0))

	unauth, err := http.NewRequest(http.MethodPost, proxy.URL+"/anthropic/v1/messages", bytes.NewReader(bytes.Repeat([]byte("x"), 9<<20)))
	if err != nil {
		t.Fatal(err)
	}
	unauth.Header.Set("Content-Type", "application/json")
	unauthResp, err := http.DefaultClient.Do(unauth)
	if err != nil {
		t.Fatal(err)
	}
	unauthBody, _ := io.ReadAll(unauthResp.Body)
	_ = unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauthenticated oversized body status %d body %s, want 401 before reading the body as a model error", unauthResp.StatusCode, unauthBody)
	}

	tooBig := append([]byte(`{"model":"claude-mock","pad":"`), bytes.Repeat([]byte("a"), (32<<20)+8)...)
	tooBig = append(tooBig, []byte(`"}`)...)
	code, out, err := postClaude(proxy.URL, user.token, tooBig)
	if err != nil {
		t.Fatal(err)
	}
	if code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized body status %d body %s", code, out)
	}
	if !bytes.Contains(out, []byte("request_too_large")) || !bytes.Contains(out, []byte("32 MB")) {
		t.Fatalf("too-large error was not clear: %s", out)
	}

	largeOK := append([]byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"`), bytes.Repeat([]byte("b"), 9<<20)...)
	largeOK = append(largeOK, []byte(`"}]}`)...)
	code, out, err = postClaude(proxy.URL, user.token, largeOK)
	if err != nil {
		t.Fatal(err)
	}
	if code != http.StatusOK {
		t.Fatalf("9 MB coding request should be accepted, status %d body %s", code, out)
	}
}

func TestParallelRequestsWithPlentyOfAllowance(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000)
	proxy := startProxy(t, pool, slowClaudeUpstream(350*time.Millisecond))
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)

	var wg sync.WaitGroup
	codes := make([]int, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i], _, errs[i] = postClaude(proxy.URL, user.token, body)
		}(i)
	}
	wg.Wait()
	for i := 0; i < 2; i++ {
		if errs[i] != nil {
			t.Fatalf("request %d: %v", i, errs[i])
		}
		if codes[i] != http.StatusOK {
			t.Fatalf("request %d status %d, both parallel requests should succeed when allowance is plentiful", i, codes[i])
		}
	}
	used, reserved, _ := waitSettled(t, pool, user.userID, "claude")
	if reserved != 0 {
		t.Fatalf("reserved leftover %d", reserved)
	}
	if used != 40 {
		t.Fatalf("used=%d want 40 from two mock replies", used)
	}
}

func TestParallelRequestsCloseToTheLimit(t *testing.T) {
	pool := liveDB(t)
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	estimate := reservationEstimate(body)
	user := seedLiveUser(t, pool, "claude", estimate)
	proxy := startProxy(t, pool, slowClaudeUpstream(350*time.Millisecond))

	var wg sync.WaitGroup
	codes := make([]int, 2)
	bodies := make([][]byte, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i], bodies[i], errs[i] = postClaude(proxy.URL, user.token, body)
		}(i)
	}
	wg.Wait()

	ok, refused := 0, 0
	for i := 0; i < 2; i++ {
		if errs[i] != nil {
			t.Fatalf("request %d: %v", i, errs[i])
		}
		switch codes[i] {
		case http.StatusOK:
			ok++
		case http.StatusTooManyRequests:
			refused++
			if !bytes.Contains(bodies[i], []byte("allowance")) {
				t.Fatalf("429 body was not clear: %s", bodies[i])
			}
		default:
			t.Fatalf("request %d unexpected status %d body %s", i, codes[i], bodies[i])
		}
	}
	if ok != 1 || refused != 1 {
		t.Fatalf("close to the limit: ok=%d refused=%d, want one of each", ok, refused)
	}

	used, reserved, limit := waitSettled(t, pool, user.userID, "claude")
	if reserved != 0 {
		t.Fatalf("reserved leftover %d", reserved)
	}
	if used > limit {
		overshoot := used - limit
		if overshoot > 20 {
			t.Fatalf("used %d exceeded limit %d by %d", used, limit, overshoot)
		}
	}
	if used != 20 {
		t.Fatalf("used=%d want 20 from the one request that ran", used)
	}
}
