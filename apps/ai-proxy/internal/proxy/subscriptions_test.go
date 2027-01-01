package proxy

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func encryptForTest(t *testing.T, plain string) (ct, iv, tag string) {
	t.Helper()
	key, err := proxyKEKBytes()
	if err != nil {
		t.Fatalf("proxyKEKBytes: %v", err)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		t.Fatalf("NewCipher: %v", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatalf("NewGCM: %v", err)
	}
	nonce := make([]byte, 12)
	if _, err := rand.Read(nonce); err != nil {
		t.Fatalf("rand.Read: %v", err)
	}
	sealed := gcm.Seal(nil, nonce, []byte(plain), nil)
	tagOffset := len(sealed) - 16
	return base64.StdEncoding.EncodeToString(sealed[:tagOffset]),
		base64.StdEncoding.EncodeToString(nonce),
		base64.StdEncoding.EncodeToString(sealed[tagOffset:])
}

func TestDecryptPooledCredentialRoundTrip(t *testing.T) {
	t.Setenv("DEVSPACE_PROXY_KEK", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
	ct, iv, tag := encryptForTest(t, "sk-ant-test-secret-9876")
	got, err := decryptPooledCredential(ct, iv, tag)
	if err != nil {
		t.Fatalf("decryptPooledCredential: %v", err)
	}
	if got != "sk-ant-test-secret-9876" {
		t.Fatalf("expected sk-ant-test-secret-9876, got %q", got)
	}
}

func TestPooledAccountRoutingCooldownAndTestEndpoint(t *testing.T) {
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://devspace:devspace@127.0.0.1:5432/devspace_test"
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		t.Skipf("no local postgres: %v", err)
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("local postgres unreachable: %v", err)
	}
	// Ensure migration 092 columns exist in test DB; skip if not migrated yet.
	var colExists bool
	_ = pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='pooled_accounts' AND column_name='credential_ciphertext')`).Scan(&colExists)
	if !colExists {
		t.Skip("pooled_accounts migration 092 not applied in devspace_test")
	}

	t.Setenv("DEVSPACE_PROXY_KEK", "test-phase16-kek-value")
	t.Setenv("GATEWAY_INTERNAL_SECRET", "test-internal-secret")

	var hitsA atomic.Int32
	var hitsB atomic.Int32
	var authSeenA atomic.Value
	var authSeenB atomic.Value

	mockA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hitsA.Add(1)
		authSeenA.Store(r.Header.Get("Authorization"))
		if r.URL.Path == "/v1/models" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":[{"id":"grok-3"}]}`))
			return
		}
		// Return 429 on chat completions to trigger cooldown failover
		w.Header().Set("Retry-After", "60")
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`{"error":"rate_limited"}`))
	}))
	defer mockA.Close()

	mockB := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hitsB.Add(1)
		authSeenB.Store(r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"chatcmpl-1","choices":[{"message":{"role":"assistant","content":"ok"}}],"usage":{"prompt_tokens":5,"completion_tokens":3}}`))
	}))
	defer mockB.Close()

	// Create isolated user + token + allowance + two pooled grok accounts
	uid := newID("usr")
	tid := newID("tok")
	rawTok := "dsp_phase16_test_" + newID("t")
	sum := sha256.Sum256([]byte(rawTok))
	tokHash := hex.EncodeToString(sum[:])
	accA := newID("sub")
	accB := newID("sub")

	_, err = pool.Exec(ctx, `INSERT INTO "user" (id, name, email, "emailVerified", role, disabled, "devboxEnabled", allowed_providers) VALUES ($1,'Phase16 User',$2,TRUE,'developer',FALSE,TRUE,ARRAY['grok'])`, uid, uid+"@test.invalid")
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	defer func() {
		_, _ = pool.Exec(ctx, `DELETE FROM pooled_accounts WHERE id IN ($1,$2)`, accA, accB)
		_, _ = pool.Exec(ctx, `DELETE FROM "user" WHERE id = $1`, uid)
	}()

	_, err = pool.Exec(ctx, `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'test',$3,$4)`, tid, uid, rawTok[:12], tokHash)
	if err != nil {
		t.Fatalf("insert token: %v", err)
	}
	_, err = pool.Exec(ctx, `INSERT INTO allowances (id, user_id, provider, meter_id, kind, label, limit_units) VALUES ($1,$2,'grok','monthly','monthly','grok monthly',100000)`, newID("alw"), uid)
	if err != nil {
		t.Fatalf("insert allowance: %v", err)
	}

	ctA, ivA, tagA := encryptForTest(t, "xai-key-alpha-1111")
	ctB, ivB, tagB := encryptForTest(t, "xai-key-beta-2222")
	_, err = pool.Exec(ctx, `
		INSERT INTO pooled_accounts (id, provider, label, status, auth_type, credential_ciphertext, credential_iv, credential_tag, credential_last4, upstream_url, weight, max_concurrency, enabled)
		VALUES
		  ($1,'grok','Grok A','active','api_key',$2,$3,$4,'1111',$5,1,4,TRUE),
		  ($6,'grok','Grok B','active','api_key',$7,$8,$9,'2222',$10,1,4,TRUE)
	`, accA, ctA, ivA, tagA, mockA.URL, accB, ctB, ivB, tagB, mockB.URL)
	if err != nil {
		t.Fatalf("insert pooled_accounts: %v", err)
	}

	srv := httptest.NewServer(New(pool, mockB.URL, "fallback-key"))
	defer srv.Close()

	// 1. Test /internal/test-account against accA
	testBody, _ := json.Marshal(map[string]string{"accountId": accA})
	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/internal/test-account", bytes.NewReader(testBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Secret", "test-internal-secret")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("test-account request: %v", err)
	}
	var testRes struct {
		OK         bool `json:"ok"`
		StatusCode int  `json:"statusCode"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&testRes)
	_ = resp.Body.Close()
	if !testRes.OK || testRes.StatusCode != 200 {
		t.Fatalf("expected test-account ok=true 200, got %+v", testRes)
	}
	if authSeenA.Load() != "Bearer xai-key-alpha-1111" {
		t.Fatalf("expected decrypted credential sent to mockA, got %v", authSeenA.Load())
	}

	// 2. Test allowed_providers: claude is NOT in user's allowed_providers ['grok'] -> 403
	reqBlocked, _ := http.NewRequest(http.MethodPost, srv.URL+"/anthropic/v1/messages", bytes.NewReader([]byte(`{"model":"claude-3-5-sonnet-latest","max_tokens":10,"messages":[{"role":"user","content":"hi"}]}`)))
	reqBlocked.Header.Set("Authorization", "Bearer "+rawTok)
	reqBlocked.Header.Set("Content-Type", "application/json")
	respBlocked, err := http.DefaultClient.Do(reqBlocked)
	if err != nil {
		t.Fatalf("blocked request: %v", err)
	}
	_ = respBlocked.Body.Close()
	if respBlocked.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 provider_not_allowed, got %d", respBlocked.StatusCode)
	}

	// 3. Send grok request -> hits accA (429 + cooldown), then next request automatically fails over to accB (200)!
	payload := []byte(`{"model":"grok-3","max_tokens":16,"messages":[{"role":"user","content":"hello"}]}`)
	req1, _ := http.NewRequest(http.MethodPost, srv.URL+"/grok/v1/chat/completions", bytes.NewReader(payload))
	req1.Header.Set("Authorization", "Bearer "+rawTok)
	req1.Header.Set("Content-Type", "application/json")
	resp1, err := http.DefaultClient.Do(req1)
	if err != nil {
		t.Fatalf("req1: %v", err)
	}
	_ = resp1.Body.Close()

	// Second request should succeed via mockB (even if req1 hit mockA with 429)
	req2, _ := http.NewRequest(http.MethodPost, srv.URL+"/grok/v1/chat/completions", bytes.NewReader(payload))
	req2.Header.Set("Authorization", "Bearer "+rawTok)
	req2.Header.Set("Content-Type", "application/json")
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatalf("req2: %v", err)
	}
	_ = resp2.Body.Close()
	if resp2.StatusCode != http.StatusOK {
		t.Fatalf("expected failover to mockB 200, got %d", resp2.StatusCode)
	}
	if authSeenB.Load() != "Bearer xai-key-beta-2222" {
		t.Fatalf("expected mockB to receive decrypted key B, got %v", authSeenB.Load())
	}

	// Verify cooldown was recorded on accA if it got hit with 429
	var cooldown *time.Time
	_ = pool.QueryRow(ctx, `SELECT cooldown_until FROM pooled_accounts WHERE id = $1`, accA).Scan(&cooldown)
	if resp1.StatusCode == http.StatusTooManyRequests && (cooldown == nil || !cooldown.After(time.Now())) {
		t.Fatalf("expected accA cooldown_until in the future after 429, got %v", cooldown)
	}
}
