package proxy

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	errAllAccountsCoolingDown = errors.New("all pooled accounts for this provider are cooling down")
	errAllAccountsBusy        = errors.New("all pooled accounts for this provider are at capacity")
)

type pooledAccount struct {
	ID             string
	Provider       string
	Label          string
	AuthType       string
	Credential     string
	UpstreamURL    *url.URL
	Weight         int
	MaxConcurrency int
	LastUsedAt     *time.Time
}

func proxyKEKBytes() ([]byte, error) {
	raw := strings.TrimSpace(os.Getenv("DEVSPACE_PROXY_KEK"))
	if raw == "" {
		raw = strings.TrimSpace(os.Getenv("CONNECTIONS_ENCRYPTION_KEY"))
	}
	if raw != "" {
		if len(raw) == 64 {
			if decoded, err := hex.DecodeString(raw); err == nil {
				return decoded, nil
			}
		}
		sum := sha256.Sum256([]byte(raw))
		return sum[:], nil
	}
	if strings.TrimSpace(os.Getenv("NODE_ENV")) == "production" {
		return nil, errors.New("DEVSPACE_PROXY_KEK must be set in production")
	}
	fallback := strings.TrimSpace(os.Getenv("BETTER_AUTH_SECRET"))
	if fallback == "" {
		fallback = "devspace-proxy-dev-kek"
	}
	sum := sha256.Sum256([]byte(fallback))
	return sum[:], nil
}

func decryptPooledCredential(ciphertextB64, ivB64, tagB64 string) (string, error) {
	key, err := proxyKEKBytes()
	if err != nil {
		return "", err
	}
	iv, err := base64.StdEncoding.DecodeString(ivB64)
	if err != nil {
		return "", fmt.Errorf("decode iv: %w", err)
	}
	tag, err := base64.StdEncoding.DecodeString(tagB64)
	if err != nil {
		return "", fmt.Errorf("decode tag: %w", err)
	}
	ct, err := base64.StdEncoding.DecodeString(ciphertextB64)
	if err != nil {
		return "", fmt.Errorf("decode ciphertext: %w", err)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	combined := make([]byte, 0, len(ct)+len(tag))
	combined = append(combined, ct...)
	combined = append(combined, tag...)
	plain, err := gcm.Open(nil, iv, combined, nil)
	if err != nil {
		return "", fmt.Errorf("decrypt credential: %w", err)
	}
	return string(plain), nil
}

func internalSecret() string {
	if s := strings.TrimSpace(os.Getenv("GATEWAY_INTERNAL_SECRET")); s != "" {
		return s
	}
	if strings.TrimSpace(os.Getenv("NODE_ENV")) == "production" {
		return ""
	}
	return "local-gateway-internal-secret"
}

func defaultProviderUpstream(provider string, fallback *url.URL) *url.URL {
	if fallback != nil {
		return fallback
	}
	raw := "https://api.x.ai"
	switch provider {
	case "claude":
		raw = "https://api.anthropic.com"
	case "codex":
		raw = "https://api.openai.com"
	}
	u, _ := url.Parse(raw)
	return u
}

func applyProviderAuthHeaders(req *http.Request, provider, authType, credential string) {
	req.Header.Del("Authorization")
	req.Header.Del("X-Api-Key")
	if provider == "claude" && authType == "api_key" {
		req.Header.Set("x-api-key", credential)
		if req.Header.Get("anthropic-version") == "" {
			req.Header.Set("anthropic-version", "2023-06-01")
		}
		return
	}
	req.Header.Set("Authorization", "Bearer "+credential)
}

func (s *Server) checkUserAllowedProvider(ctx context.Context, userID, provider string) (bool, error) {
	var allowed []string
	err := s.pool.QueryRow(ctx, `SELECT allowed_providers FROM "user" WHERE id = $1`, userID).Scan(&allowed)
	if err != nil {
		// If column does not exist in an older test DB, allow by default.
		if strings.Contains(err.Error(), "allowed_providers") {
			return true, nil
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		return false, err
	}
	if allowed == nil {
		return true, nil
	}
	for _, p := range allowed {
		if strings.EqualFold(strings.TrimSpace(p), provider) {
			return true, nil
		}
	}
	return false, nil
}

// pickPooledAccount selects an enabled, healthy pooled account for the provider using
// weighted least-loaded selection. Returns (nil, nil) if no pooled accounts are configured
// for the provider so the caller falls back to CLIPROXY_URL.
func (s *Server) pickPooledAccount(ctx context.Context, provider string) (*pooledAccount, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, provider, label, auth_type, credential_ciphertext, credential_iv, credential_tag,
		       upstream_url, weight, max_concurrency, cooldown_until, last_used_at
		FROM pooled_accounts
		WHERE provider = $1 AND enabled = TRUE AND credential_ciphertext IS NOT NULL
		ORDER BY created_at ASC
	`, provider)
	if err != nil {
		// Graceful fallback if migration 092 has not run in an isolated legacy test.
		if strings.Contains(err.Error(), "credential_ciphertext") || strings.Contains(err.Error(), "pooled_accounts") {
			return nil, nil
		}
		return nil, err
	}
	defer rows.Close()

	type candidate struct {
		id             string
		provider       string
		label          string
		authType       string
		ct, iv, tag    string
		upstreamRaw    *string
		weight         int
		maxConcurrency int
		cooldownUntil  *time.Time
		lastUsedAt     *time.Time
	}

	var all []candidate
	for rows.Next() {
		var c candidate
		if scanErr := rows.Scan(
			&c.id, &c.provider, &c.label, &c.authType, &c.ct, &c.iv, &c.tag,
			&c.upstreamRaw, &c.weight, &c.maxConcurrency, &c.cooldownUntil, &c.lastUsedAt,
		); scanErr != nil {
			return nil, scanErr
		}
		all = append(all, c)
	}
	if len(all) == 0 {
		return nil, nil
	}

	now := time.Now()
	s.inflightMu.Lock()
	var best *candidate
	bestScore := math.MaxFloat64
	coolingCount := 0
	busyCount := 0

	for i := range all {
		c := &all[i]
		if c.cooldownUntil != nil && c.cooldownUntil.After(now) {
			coolingCount++
			continue
		}
		inFlight := s.accountInflight[c.id]
		if c.maxConcurrency > 0 && inFlight >= c.maxConcurrency {
			busyCount++
			continue
		}
		w := c.weight
		if w <= 0 {
			w = 1
		}
		score := float64(inFlight) / float64(w)
		if best == nil || score < bestScore {
			best = c
			bestScore = score
		} else if score == bestScore {
			// Break ties by least-recently-used.
			if best.lastUsedAt != nil && (c.lastUsedAt == nil || c.lastUsedAt.Before(*best.lastUsedAt)) {
				best = c
			}
		}
	}
	if best != nil {
		s.accountInflight[best.id]++
	}
	s.inflightMu.Unlock()

	if best == nil {
		if coolingCount > 0 && busyCount == 0 {
			return nil, errAllAccountsCoolingDown
		}
		return nil, errAllAccountsBusy
	}

	plain, err := decryptPooledCredential(best.ct, best.iv, best.tag)
	if err != nil {
		s.releaseAccountInflight(best.id)
		return nil, err
	}
	target := defaultProviderUpstream(best.provider, s.upstream)
	if best.upstreamRaw != nil && strings.TrimSpace(*best.upstreamRaw) != "" {
		if parsed, parseErr := url.Parse(strings.TrimSpace(*best.upstreamRaw)); parseErr == nil {
			target = parsed
		}
	}
	return &pooledAccount{
		ID:             best.id,
		Provider:       best.provider,
		Label:          best.label,
		AuthType:       best.authType,
		Credential:     plain,
		UpstreamURL:    target,
		Weight:         best.weight,
		MaxConcurrency: best.maxConcurrency,
		LastUsedAt:     best.lastUsedAt,
	}, nil
}

func (s *Server) releaseAccountInflight(accountID string) {
	if accountID == "" {
		return
	}
	s.inflightMu.Lock()
	defer s.inflightMu.Unlock()
	if s.accountInflight[accountID] <= 1 {
		delete(s.accountInflight, accountID)
	} else {
		s.accountInflight[accountID]--
	}
}

func parseRetryAfter(header string) time.Duration {
	h := strings.TrimSpace(header)
	if h == "" {
		return 30 * time.Second
	}
	if secs, err := strconv.Atoi(h); err == nil && secs > 0 {
		d := time.Duration(secs) * time.Second
		if d > 10*time.Minute {
			return 10 * time.Minute
		}
		return d
	}
	if t, err := http.ParseTime(h); err == nil {
		d := time.Until(t)
		if d < time.Second {
			return time.Second
		}
		if d > 10*time.Minute {
			return 10 * time.Minute
		}
		return d
	}
	return 30 * time.Second
}

func (s *Server) recordAccountOutcome(ctx context.Context, accountID string, statusCode int, retryAfterHeader string, units int64, errMsg string) {
	if accountID == "" {
		return
	}
	isErr := statusCode >= 400 || errMsg != ""
	is429 := statusCode == http.StatusTooManyRequests
	var cooldown *time.Time
	if is429 {
		t := time.Now().Add(parseRetryAfter(retryAfterHeader))
		cooldown = &t
	}
	var errPtr *string
	if errMsg != "" {
		trimmed := errMsg
		if len(trimmed) > 240 {
			trimmed = trimmed[:240]
		}
		errPtr = &trimmed
	}
	errInc := 0
	if isErr {
		errInc = 1
	}
	rlInc := 0
	if is429 {
		rlInc = 1
	}
	_, _ = s.pool.Exec(ctx, `
		UPDATE pooled_accounts
		SET requests_total = requests_total + 1,
		    errors_total = errors_total + $2,
		    rate_limits_total = rate_limits_total + $3,
		    units_total = units_total + $4,
		    last_used_at = now(),
		    last_status_code = $5,
		    last_error = CASE WHEN $6::text IS NOT NULL THEN $6 ELSE CASE WHEN $2 = 0 THEN NULL ELSE last_error END END,
		    cooldown_until = COALESCE($7, cooldown_until),
		    updated_at = now()
		WHERE id = $1
	`, accountID, errInc, rlInc, units, statusCode, errPtr, cooldown)
}

func (s *Server) handleInternalTestAccount(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "POST required"})
		return
	}
	expected := internalSecret()
	provided := strings.TrimSpace(r.Header.Get("X-Internal-Secret"))
	if expected == "" || subtle.ConstantTimeCompare([]byte(expected), []byte(provided)) != 1 {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "unauthorized"})
		return
	}
	var body struct {
		AccountID string `json:"accountId"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil || strings.TrimSpace(body.AccountID) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "accountId is required"})
		return
	}

	var provider, authType, ct, iv, tag string
	var upstreamRaw *string
	err := s.pool.QueryRow(r.Context(), `
		SELECT provider, auth_type, credential_ciphertext, credential_iv, credential_tag, upstream_url
		FROM pooled_accounts WHERE id = $1
	`, body.AccountID).Scan(&provider, &authType, &ct, &iv, &tag, &upstreamRaw)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "account not found"})
		return
	}
	plain, err := decryptPooledCredential(ct, iv, tag)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "could not decrypt credential"})
		return
	}
	target := defaultProviderUpstream(provider, s.upstream)
	if upstreamRaw != nil && strings.TrimSpace(*upstreamRaw) != "" {
		if parsed, parseErr := url.Parse(strings.TrimSpace(*upstreamRaw)); parseErr == nil {
			target = parsed
		}
	}

	method := http.MethodGet
	reqPath := "/v1/models"
	var reqBody io.Reader
	if provider == "claude" {
		method = http.MethodPost
		reqPath = "/v1/messages"
		reqBody = bytes.NewReader([]byte(`{"model":"claude-3-5-haiku-latest","max_tokens":1,"messages":[{"role":"user","content":"ping"}]}`))
	}
	testURL := strings.TrimRight(target.String(), "/") + reqPath
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, testURL, reqBody)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	req.Header.Set("Content-Type", "application/json")
	applyProviderAuthHeaders(req, provider, authType, plain)

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "statusCode": 0, "error": err.Error()})
		return
	}
	defer resp.Body.Close()
	snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 200))
	ok := resp.StatusCode >= 200 && resp.StatusCode < 300
	errStr := ""
	if !ok {
		errStr = fmt.Sprintf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(snippet)))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":         ok,
		"statusCode": resp.StatusCode,
		"error":      errStr,
	})
}
