package proxy

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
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
	t.Cleanup(func() {
		up.CloseClientConnections()
		up.Close()
	})
	proxy := httptest.NewServer(New(pool, up.URL, "test-cliproxy-key"))
	t.Cleanup(func() {
		proxy.CloseClientConnections()
		proxy.Close()
	})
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
	user := seedLiveUser(t, pool, "claude", 10_000_000)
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

func greedyClaudeUpstream(seenMax *int64) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var payload struct {
			MaxTokens *int64 `json:"max_tokens"`
		}
		_ = json.Unmarshal(body, &payload)
		out := int64(64000)
		if payload.MaxTokens != nil {
			out = *payload.MaxTokens
			if seenMax != nil {
				*seenMax = *payload.MaxTokens
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"id":"msg_greedy","type":"message","role":"assistant","content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":20,"output_tokens":%d}}`, out)
	})
}

func setUsed(t *testing.T, pool *pgxpool.Pool, userID, provider string, used int64) {
	t.Helper()
	_, err := pool.Exec(context.Background(), `UPDATE allowances SET used_units = $3 WHERE user_id = $1 AND provider = $2`, userID, provider, used)
	if err != nil {
		t.Fatal(err)
	}
}

func TestLeftoverUnitCannotSpendMaxTokens(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 100_000)
	setUsed(t, pool, user.userID, "claude", 99_999)
	proxy := startProxy(t, pool, greedyClaudeUpstream(nil))
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":64000,"messages":[{"role":"user","content":"hi"}]}`)
	code, out, err := postClaude(proxy.URL, user.token, body)
	if err != nil {
		t.Fatal(err)
	}
	used, reserved, limit := waitSettled(t, pool, user.userID, "claude")
	t.Logf("leftover unit: status=%d used=%d reserved=%d limit=%d body=%s", code, used, reserved, limit, out)
	if used > limit {
		t.Fatalf("1 unit left and max_tokens 64000 used %d, past limit %d", used, limit)
	}
	if code == http.StatusOK {
		t.Fatalf("request with 1 unit left should be refused, body %s", out)
	}
}

func TestNoMaxTokensCannotOvershootLimit(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 8215)
	proxy := startProxy(t, pool, greedyClaudeUpstream(nil))
	body := []byte(`{"model":"claude-mock","stream":false,"messages":[{"role":"user","content":"hi"}]}`)
	code, out, err := postClaude(proxy.URL, user.token, body)
	if err != nil {
		t.Fatal(err)
	}
	used, reserved, limit := waitSettled(t, pool, user.userID, "claude")
	t.Logf("no max_tokens: status=%d used=%d reserved=%d limit=%d body=%s", code, used, reserved, limit, out)
	if used > limit {
		t.Fatalf("limit 8215 with no max_tokens used %d, past limit %d", used, limit)
	}
}

func TestParallelRequestsCannotDoubleSpend(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 64_030)
	proxy := startProxy(t, pool, greedyClaudeUpstream(nil))
	body := []byte(`{"model":"claude-mock","stream":false,"messages":[{"role":"user","content":"hi"}]}`)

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
	}
	used, reserved, limit := waitSettled(t, pool, user.userID, "claude")
	t.Logf("parallel near limit: codes=%v used=%d reserved=%d limit=%d", codes, used, reserved, limit)
	if used > limit {
		t.Fatalf("two parallel requests used %d, past limit %d", used, limit)
	}
}

func TestParallelInputOvershootStaysWithinLimit(t *testing.T) {
	pool := liveDB(t)
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	input := int64((len(body) + bytesPerInputToken - 1) / bytesPerInputToken)
	hold := input + 16
	user := seedLiveUser(t, pool, "claude", hold*2+5)
	reportedIn := input + 30
	var arrived sync.WaitGroup
	arrived.Add(2)
	release := make(chan struct{})
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		arrived.Done()
		select {
		case <-release:
		case <-time.After(3 * time.Second):
		}
		var payload struct {
			MaxTokens int64 `json:"max_tokens"`
		}
		_ = json.Unmarshal(raw, &payload)
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"usage":{"input_tokens":%d,"output_tokens":%d}}`, reportedIn, payload.MaxTokens)
	})
	proxy := startProxy(t, pool, upstream)
	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i], _, _ = postClaude(proxy.URL, user.token, body)
		}(i)
	}
	ready := make(chan struct{})
	go func() {
		arrived.Wait()
		close(ready)
	}()
	select {
	case <-ready:
	case <-time.After(3 * time.Second):
		close(release)
		t.Fatal("both requests did not reach the upstream")
	}
	close(release)
	wg.Wait()
	used, reserved, limit := waitSettled(t, pool, user.userID, "claude")
	t.Logf("parallel input overshoot: codes=%v estimate=%d reportedIn=%d limit=%d used=%d reserved=%d", codes, input, reportedIn, limit, used, reserved)
	if used > limit {
		t.Fatalf("parallel requests used %d after input exceeded the estimate, past limit %d", used, limit)
	}
}

func TestInputThatDoesNotFitIsRefused(t *testing.T) {
	pool := liveDB(t)
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	input := int64((len(body) + bytesPerInputToken - 1) / bytesPerInputToken)
	user := seedLiveUser(t, pool, "claude", input-1)
	proxy := startProxy(t, pool, greedyClaudeUpstream(nil))
	code, out, err := postClaude(proxy.URL, user.token, body)
	if err != nil {
		t.Fatal(err)
	}
	if code != http.StatusTooManyRequests || !bytes.Contains(out, []byte("allowance_exhausted")) {
		t.Fatalf("input that does not fit should be refused, status %d body %s", code, out)
	}
	used, reserved, _ := waitSettled(t, pool, user.userID, "claude")
	if used != 0 || reserved != 0 {
		t.Fatalf("refused input charged used=%d reserved=%d", used, reserved)
	}
}

func TestClaudeMaxTokensIsLoweredToRemaining(t *testing.T) {
	pool := liveDB(t)
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":64000,"messages":[{"role":"user","content":"hi"}]}`)
	input := int64((len(body) + bytesPerInputToken - 1) / bytesPerInputToken)
	remainOut := int64(40)
	user := seedLiveUser(t, pool, "claude", input+remainOut)
	var seen int64
	proxy := startProxy(t, pool, greedyClaudeUpstream(&seen))
	code, out, err := postClaude(proxy.URL, user.token, body)
	if err != nil {
		t.Fatal(err)
	}
	if code != http.StatusOK {
		t.Fatalf("status %d body %s", code, out)
	}
	if seen != remainOut {
		t.Fatalf("upstream max_tokens=%d want lowered to %d", seen, remainOut)
	}
	used, _, limit := waitSettled(t, pool, user.userID, "claude")
	if used > limit {
		t.Fatalf("used %d past limit %d", used, limit)
	}
}

func TestCodexStreamStopsWhenAllowanceIsReached(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "codex", 80)
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		flusher, _ := w.(http.Flusher)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("event: response.created\ndata: {\"type\":\"response.created\",\"response\":{\"id\":\"resp_cut\"}}\n\n"))
		if flusher != nil {
			flusher.Flush()
		}
		chunk := strings.Repeat("x", 400)
		for i := 0; i < 40; i++ {
			_, _ = fmt.Fprintf(w, "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":%q}\n\n", chunk)
			if flusher != nil {
				flusher.Flush()
			}
		}
		_, _ = w.Write([]byte("event: response.completed\ndata: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":10,\"output_tokens\":4000}}}\n\n"))
	})
	proxy := startProxy(t, pool, upstream)
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/codex/v1/responses", bytes.NewReader([]byte(`{"model":"codex-mock","stream":true,"input":"cut me"}`)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	used, reserved, limit := waitSettled(t, pool, user.userID, "codex")
	t.Logf("codex stream cut: status=%d used=%d reserved=%d limit=%d body=%s", resp.StatusCode, used, reserved, limit, out)
	if used > limit {
		t.Fatalf("Codex stream used %d past limit %d", used, limit)
	}
	if !bytes.Contains(out, []byte("allowance_exhausted")) {
		t.Fatalf("stream should end with allowance_exhausted, body %s", out)
	}
}

func TestSmallStreamWithLateUsageFitsAllowance(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "codex", 40)
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		flusher, _ := w.(http.Flusher)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("event: response.created\ndata: {\"type\":\"response.created\",\"response\":{\"id\":\"resp_mock\"}}\n\n"))
		if flusher != nil {
			flusher.Flush()
		}
		time.Sleep(30 * time.Millisecond)
		_, _ = w.Write([]byte("event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"Mock Codex says hello from DevSpace.\"}\n\n"))
		if flusher != nil {
			flusher.Flush()
		}
		time.Sleep(30 * time.Millisecond)
		_, _ = w.Write([]byte("event: response.completed\ndata: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":10,\"output_tokens\":9}}}\n\n"))
	})
	proxy := startProxy(t, pool, upstream)
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/codex/v1/responses", bytes.NewReader([]byte(`{"model":"codex-mock","stream":true,"input":"hi"}`)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !bytes.Contains(out, []byte("Mock Codex")) {
		t.Fatalf("small Codex stream should fit a 40 unit allowance, status %d body %s", resp.StatusCode, out)
	}
	used, _, limit := waitSettled(t, pool, user.userID, "codex")
	if used != 19 || used > limit {
		t.Fatalf("used=%d limit=%d, want 19", used, limit)
	}
}

func TestHungUpstreamReleasesReservation(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000)
	started := make(chan struct{})
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		close(started)
		<-r.Context().Done()
	})
	t.Setenv("AI_PROXY_REQUEST_TIMEOUT", "2s")
	proxy := startProxy(t, pool, upstream)
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	done := make(chan struct{})
	go func() {
		client := &http.Client{Timeout: 8 * time.Second}
		req, err := http.NewRequest(http.MethodPost, proxy.URL+"/anthropic/v1/messages", bytes.NewReader(body))
		if err == nil {
			req.Header.Set("Authorization", "Bearer "+user.token)
			req.Header.Set("Content-Type", "application/json")
			resp, err := client.Do(req)
			if err == nil {
				_, _ = io.Copy(io.Discard, resp.Body)
				_ = resp.Body.Close()
			}
		}
		close(done)
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream did not hang")
	}
	_, reserved, _ := allowanceState(t, pool, user.userID, "claude")
	if reserved == 0 {
		t.Fatal("hung request should hold a reservation while it is open")
	}
	select {
	case <-done:
	case <-time.After(6 * time.Second):
		t.Fatal("hung upstream kept the request open")
	}
	_, reserved, _ = waitSettled(t, pool, user.userID, "claude")
	if reserved != 0 {
		t.Fatalf("hung upstream held reservation %d", reserved)
	}
}

func gzipBomb(unpacked int) []byte {
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	chunk := bytes.Repeat([]byte("a"), 1<<20)
	written := 0
	for written < unpacked {
		n := len(chunk)
		if written+n > unpacked {
			n = unpacked - written
		}
		_, _ = gz.Write(chunk[:n])
		written += n
	}
	_ = gz.Close()
	return buf.Bytes()
}

func TestGzipBombIsCappedAndNotCharged(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000_000)
	bomb := gzipBomb(512 << 20)
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Encoding", "gzip")
		_, _ = w.Write(bomb)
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
	received := 0
	buf := make([]byte, 32<<10)
	for {
		n, readErr := resp.Body.Read(buf)
		received += n
		if received > 64<<20 {
			_ = resp.Body.Close()
			t.Fatalf("unpacked reply grew past 64 MB while reading, got at least %d bytes", received)
		}
		if readErr != nil {
			break
		}
	}
	_ = resp.Body.Close()
	used, _, _ := waitSettled(t, pool, user.userID, "claude")
	t.Logf("gzip bomb: compressed=%d received=%d status=%d used=%d", len(bomb), received, resp.StatusCode, used)
	if used > 1000 {
		t.Fatalf("abusive unpacked reply charged %d units", used)
	}
}

func TestInflightLimitRejectsExtraRequests(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000)
	started := make(chan struct{}, 4)
	release := make(chan struct{})
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started <- struct{}{}
		<-release
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"msg_live","type":"message","role":"assistant","content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":12,"output_tokens":8}}`))
	})
	t.Setenv("AI_PROXY_MAX_INFLIGHT_PER_USER", "2")
	t.Setenv("AI_PROXY_MAX_INFLIGHT", "8")
	proxy := startProxy(t, pool, upstream)
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)

	var wg sync.WaitGroup
	codes := make([]int, 3)
	bodies := make([][]byte, 3)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i], bodies[i], _ = postClaude(proxy.URL, user.token, body)
		}(i)
	}
	for i := 0; i < 2; i++ {
		select {
		case <-started:
		case <-time.After(2 * time.Second):
			close(release)
			t.Fatal("held requests did not start")
		}
	}
	thirdDone := make(chan struct{})
	go func() {
		defer close(thirdDone)
		client := &http.Client{Timeout: 2 * time.Second}
		req, err := http.NewRequest(http.MethodPost, proxy.URL+"/anthropic/v1/messages", bytes.NewReader(body))
		if err != nil {
			codes[2] = 0
			return
		}
		req.Header.Set("Authorization", "Bearer "+user.token)
		req.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(req)
		if err != nil {
			codes[2] = 0
			bodies[2] = []byte(err.Error())
			return
		}
		bodies[2], _ = io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		codes[2] = resp.StatusCode
	}()
	select {
	case <-thirdDone:
	case <-time.After(3 * time.Second):
		close(release)
		wg.Wait()
		t.Fatal("third in-flight request was not rejected quickly")
	}
	close(release)
	wg.Wait()
	if codes[2] != http.StatusTooManyRequests && codes[2] != http.StatusServiceUnavailable {
		t.Fatalf("third in-flight request status %d body %s, want 429 or 503", codes[2], bodies[2])
	}
	if !bytes.Contains(bodies[2], []byte("in_flight")) && !bytes.Contains(bodies[2], []byte("busy")) && !bytes.Contains(bytes.ToLower(bodies[2]), []byte("too many")) {
		t.Fatalf("in-flight rejection was not clear: %s", bodies[2])
	}
}

func TestInflightLimitReturnsClearErrorForLargeBody(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "claude", 1_000_000)
	started := make(chan struct{})
	release := make(chan struct{})
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		close(started)
		<-release
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"usage":{"input_tokens":12,"output_tokens":8}}`))
	})
	t.Setenv("AI_PROXY_MAX_INFLIGHT_PER_USER", "1")
	t.Setenv("AI_PROXY_MAX_INFLIGHT", "8")
	proxy := startProxy(t, pool, upstream)
	held := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _, _ = postClaude(proxy.URL, user.token, held)
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		close(release)
		t.Fatal("held request did not start")
	}
	large := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"` + strings.Repeat("x", 8<<20) + `"}]}`)
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/anthropic/v1/messages", bytes.NewReader(large))
	if err != nil {
		close(release)
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		close(release)
		t.Fatalf("large rejected request failed before a response: %v", err)
	}
	out, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	close(release)
	<-done
	if resp.StatusCode != http.StatusTooManyRequests || !bytes.Contains(out, []byte("in_flight_limit")) {
		t.Fatalf("large extra request status %d body %s", resp.StatusCode, out)
	}
}

func TestTotalInflightLimitRejectsExtraRequests(t *testing.T) {
	pool := liveDB(t)
	first := seedLiveUser(t, pool, "claude", 1_000_000)
	second := seedLiveUser(t, pool, "claude", 1_000_000)
	started := make(chan struct{})
	release := make(chan struct{})
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"msg_live","type":"message","role":"assistant","content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":12,"output_tokens":8}}`))
	})
	t.Setenv("AI_PROXY_MAX_INFLIGHT_PER_USER", "8")
	t.Setenv("AI_PROXY_MAX_INFLIGHT", "1")
	proxy := startProxy(t, pool, upstream)
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _, _ = postClaude(proxy.URL, first.token, body)
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		close(release)
		t.Fatal("held request did not start")
	}
	client := &http.Client{Timeout: 2 * time.Second}
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/anthropic/v1/messages", bytes.NewReader(body))
	if err != nil {
		close(release)
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+second.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		close(release)
		<-done
		t.Fatalf("second user was not rejected quickly: %v", err)
	}
	out, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	close(release)
	<-done
	if resp.StatusCode != http.StatusTooManyRequests && resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("total in-flight status %d body %s, want 429 or 503", resp.StatusCode, out)
	}
	if !bytes.Contains(out, []byte("in_flight")) && !bytes.Contains(bytes.ToLower(out), []byte("too many")) {
		t.Fatalf("total in-flight rejection was not clear: %s", out)
	}
}

func grokUpstream() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" && r.URL.Path != "/v1/responses" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"chat_live","object":"chat.completion","choices":[{"message":{"role":"assistant","content":"ok"}}],"usage":{"prompt_tokens":10,"completion_tokens":9}}`))
	})
}

func TestGrokRequestMetersExactUsage(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "grok", 1_000_000)
	proxy := startProxy(t, pool, grokUpstream())
	body := []byte(`{"model":"grok-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/grok/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-DevSpace-Client", "g3-code")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status %d body %s", resp.StatusCode, out)
	}
	used, reserved, _ := waitSettled(t, pool, user.userID, "grok")
	if reserved != 0 || used != 19 {
		t.Fatalf("grok used=%d reserved=%d body=%s", used, reserved, out)
	}
	var client string
	err = pool.QueryRow(context.Background(), `SELECT client FROM usage_records WHERE user_id = $1 AND provider = 'grok' ORDER BY created_at DESC LIMIT 1`, user.userID).Scan(&client)
	if err != nil || client != "g3-code" {
		t.Fatalf("client=%s err=%v", client, err)
	}
}

func TestOpenRouterOffIs404(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "openrouter", 1_000)
	t.Setenv("AI_PROXY_OPENROUTER", "")
	proxy := startProxy(t, pool, grokUpstream())
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/openrouter/v1/chat/completions", bytes.NewReader([]byte(`{"model":"grok-mock"}`)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status %d", resp.StatusCode)
	}
}

func TestOpenRouterOnMeters(t *testing.T) {
	pool := liveDB(t)
	user := seedLiveUser(t, pool, "openrouter", 1_000_000)
	t.Setenv("AI_PROXY_OPENROUTER", "1")
	proxy := startProxy(t, pool, grokUpstream())
	body := []byte(`{"model":"grok-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	req, err := http.NewRequest(http.MethodPost, proxy.URL+"/openrouter/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+user.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status %d body %s", resp.StatusCode, out)
	}
	used, reserved, _ := waitSettled(t, pool, user.userID, "openrouter")
	if reserved != 0 || used != 19 {
		t.Fatalf("openrouter used=%d reserved=%d", used, reserved)
	}
}

func TestReadyAndMetrics(t *testing.T) {
	pool := liveDB(t)
	proxy := startProxy(t, pool, grokUpstream())
	resp, err := http.Get(proxy.URL + "/ready")
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("ready %d", resp.StatusCode)
	}
	_ = resp.Body.Close()
	metrics, err := http.Get(proxy.URL + "/metrics")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(metrics.Body)
	_ = metrics.Body.Close()
	if !bytes.Contains(body, []byte("devspace_ai_inflight")) {
		t.Fatalf("metrics %s", body)
	}
}

func TestFairShareOtherUserSucceedsWhileFlood(t *testing.T) {
	pool := liveDB(t)
	a := seedLiveUser(t, pool, "claude", 1_000_000)
	b := seedLiveUser(t, pool, "claude", 1_000_000)
	t.Setenv("AI_PROXY_MAX_INFLIGHT_PER_USER", "2")
	t.Setenv("AI_PROXY_MAX_INFLIGHT", "64")
	proxy := startProxy(t, pool, slowClaudeUpstream(50*time.Millisecond))
	body := []byte(`{"model":"claude-mock","stream":false,"max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	var wg sync.WaitGroup
	for i := 0; i < 40; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, _ = postClaude(proxy.URL, a.token, body)
		}()
	}
	times := make([]time.Duration, 0, 8)
	for i := 0; i < 8; i++ {
		start := time.Now()
		code, _, err := postClaude(proxy.URL, b.token, body)
		elapsed := time.Since(start)
		if err != nil || code != http.StatusOK {
			t.Fatalf("user B status %d err %v", code, err)
		}
		times = append(times, elapsed)
	}
	wg.Wait()
	sortDurations(times)
	p95 := times[(len(times)*95)/100]
	if p95 > 200*time.Millisecond {
		t.Fatalf("user B p95 %s", p95)
	}
}

func sortDurations(values []time.Duration) {
	for i := 1; i < len(values); i++ {
		for j := i; j > 0 && values[j] < values[j-1]; j-- {
			values[j], values[j-1] = values[j-1], values[j]
		}
	}
}
