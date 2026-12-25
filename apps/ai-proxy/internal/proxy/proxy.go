package proxy

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const reserveEstimate int64 = 50

var hopHeaders = []string{
	"Connection", "Keep-Alive", "Proxy-Authenticate", "Proxy-Authorization",
	"Te", "Trailers", "Transfer-Encoding", "Upgrade",
}

var secretHeaders = []string{
	"Authorization", "X-Api-Key", "Api-Key", "X-Upstream-Account",
	"X-Upstream-Email", "X-Cliproxy-Account", "Set-Cookie",
}

type Server struct {
	pool        *pgxpool.Pool
	upstream    *url.URL
	upstreamKey string
	mux         *http.ServeMux
}

type identity struct {
	UserID    string
	TokenID   string
	CompanyID *string
}

func New(pool *pgxpool.Pool, cliproxyURL, cliproxyKey string) http.Handler {
	u, err := url.Parse(cliproxyURL)
	if err != nil {
		panic(err)
	}
	s := &Server{pool: pool, upstream: u, upstreamKey: cliproxyKey, mux: http.NewServeMux()}
	s.mux.HandleFunc("/health", s.health)
	s.mux.HandleFunc("/v1/usage", s.usage)
	s.mux.HandleFunc("/anthropic/", s.forward("claude", "/anthropic"))
	s.mux.HandleFunc("/codex/", s.forward("codex", "/codex"))
	s.mux.HandleFunc("/anthropic", s.forward("claude", "/anthropic"))
	s.mux.HandleFunc("/codex", s.forward("codex", "/codex"))
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mux.ServeHTTP(w, r)
}

func (s *Server) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "ai-proxy"})
}

func (s *Server) usage(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "GET required"})
		return
	}
	id, err := s.authenticate(r)
	if err != nil {
		writeAuthError(w, err)
		return
	}
	accounts, err := s.quotaAccounts(r.Context(), id.UserID)
	if err != nil {
		log.Printf("usage query failed: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Could not read usage."})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"version": 1, "accounts": accounts})
}

func (s *Server) forward(provider, prefix string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := s.authenticate(r)
		if err != nil {
			writeAuthError(w, err)
			return
		}
		reservationIDs, err := s.reserve(r.Context(), id, provider)
		if err != nil {
			if errors.Is(err, errAllowanceExhausted) {
				writeJSON(w, http.StatusTooManyRequests, map[string]any{
					"type": "error",
					"error": map[string]any{
						"type":    "allowance_exhausted",
						"message": "Your DevSpace allowance for this provider is used up.",
					},
				})
				return
			}
			if errors.Is(err, errNoAllowance) {
				writeJSON(w, http.StatusForbidden, map[string]any{
					"type": "error",
					"error": map[string]any{
						"type":    "allowance_missing",
						"message": "No DevSpace allowance is configured for this provider.",
					},
				})
				return
			}
			log.Printf("reserve failed: %v", err)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Could not check allowance."})
			return
		}

		released := false
		defer func() {
			if !released {
				_ = s.release(context.Background(), reservationIDs)
			}
		}()

		proxy := httputil.NewSingleHostReverseProxy(s.upstream)
		originalDirector := proxy.Director
		proxy.Director = func(req *http.Request) {
			originalDirector(req)
			req.URL.Path = strings.TrimPrefix(r.URL.Path, prefix)
			if req.URL.Path == "" {
				req.URL.Path = "/"
			}
			req.Host = s.upstream.Host
			req.Header.Del("Authorization")
			req.Header.Del("X-Api-Key")
			req.Header.Set("Authorization", "Bearer "+s.upstreamKey)
			req.Header.Set("X-Api-Key", s.upstreamKey)
		}
		proxy.FlushInterval = -1
		proxy.ErrorHandler = func(rw http.ResponseWriter, _ *http.Request, e error) {
			log.Printf("upstream error: %v", e)
			writeJSON(rw, http.StatusBadGateway, map[string]string{"error": "The AI upstream is unavailable."})
		}

		rec := &captureWriter{ResponseWriter: w, status: 200}
		proxy.ModifyResponse = func(resp *http.Response) error {
			for _, h := range hopHeaders {
				resp.Header.Del(h)
			}
			for _, h := range secretHeaders {
				resp.Header.Del(h)
			}
			resp.Header.Del("Www-Authenticate")
			return nil
		}

		ctx, cancel := context.WithCancel(r.Context())
		defer cancel()
		stopWatch := make(chan struct{})
		defer close(stopWatch)
		go func() {
			ticker := time.NewTicker(2 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-stopWatch:
					return
				case <-ticker.C:
					if !s.tokenStillAllowed(context.Background(), id.TokenID) {
						cancel()
						return
					}
				}
			}
		}()
		proxy.ServeHTTP(rec, r.WithContext(ctx))

		units, inTok, outTok := parseUsage(rec.body.Bytes(), provider)
		if units <= 0 {
			units = 1
		}
		status := "complete"
		if rec.status >= 400 {
			status = "error"
			units = 0
		}
		if err := s.settle(context.Background(), id, provider, reservationIDs, units, inTok, outTok, status); err != nil {
			log.Printf("settle failed: %v", err)
		}
		released = true
	}
}

type captureWriter struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
	mu     sync.Mutex
}

func (c *captureWriter) WriteHeader(status int) {
	c.status = status
	c.ResponseWriter.WriteHeader(status)
}

func (c *captureWriter) Write(p []byte) (int, error) {
	c.mu.Lock()
	if c.body.Len() < 2_000_000 {
		_, _ = c.body.Write(p)
	}
	c.mu.Unlock()
	if f, ok := c.ResponseWriter.(http.Flusher); ok {
		n, err := c.ResponseWriter.Write(p)
		f.Flush()
		return n, err
	}
	return c.ResponseWriter.Write(p)
}

func (c *captureWriter) Flush() {
	if f, ok := c.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

var (
	errUnauthorized       = errors.New("unauthorized")
	errRevoked            = errors.New("revoked")
	errDisabled           = errors.New("disabled")
	errAllowanceExhausted = errors.New("allowance exhausted")
	errNoAllowance        = errors.New("no allowance")
)

func (s *Server) authenticate(r *http.Request) (*identity, error) {
	raw := bearer(r)
	if raw == "" {
		return nil, errUnauthorized
	}
	sum := sha256.Sum256([]byte(raw))
	hash := hex.EncodeToString(sum[:])
	var id identity
	var revoked *time.Time
	var disabled bool
	var devboxEnabled bool
	var twoFactorEnforced bool
	var twoFactorEnabled bool
	err := s.pool.QueryRow(r.Context(), `
		SELECT t.id, t.user_id, t.revoked_at, u.disabled, u."devboxEnabled",
		       u."twoFactorEnforced", u."twoFactorEnabled", u."companyId"
		FROM devspace_tokens t
		JOIN "user" u ON u.id = t.user_id
		WHERE t.token_hash = $1
	`, hash).Scan(&id.TokenID, &id.UserID, &revoked, &disabled, &devboxEnabled, &twoFactorEnforced, &twoFactorEnabled, &id.CompanyID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errUnauthorized
	}
	if err != nil {
		return nil, err
	}
	if revoked != nil {
		return nil, errRevoked
	}
	if disabled || !devboxEnabled || (twoFactorEnforced && !twoFactorEnabled) {
		return nil, errDisabled
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE devspace_tokens SET last_used_at = now() WHERE id = $1`, id.TokenID)
	return &id, nil
}

func (s *Server) tokenStillAllowed(ctx context.Context, tokenID string) bool {
	var revoked *time.Time
	var disabled, devboxEnabled, twoFactorEnforced, twoFactorEnabled bool
	err := s.pool.QueryRow(ctx, `
		SELECT t.revoked_at, u.disabled, u."devboxEnabled", u."twoFactorEnforced", u."twoFactorEnabled"
		FROM devspace_tokens t
		JOIN "user" u ON u.id = t.user_id
		WHERE t.id = $1
	`, tokenID).Scan(&revoked, &disabled, &devboxEnabled, &twoFactorEnforced, &twoFactorEnabled)
	if err != nil {
		return false
	}
	return revoked == nil && !disabled && devboxEnabled && !(twoFactorEnforced && !twoFactorEnabled)
}

func (s *Server) reserve(ctx context.Context, id *identity, provider string) ([]string, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	_, _ = tx.Exec(ctx, `
		UPDATE allowances a
		SET reserved_units = GREATEST(0, reserved_units - COALESCE((
			SELECT SUM(units) FROM allowance_reservations r
			WHERE r.allowance_id = a.id AND r.expires_at < now()
		), 0))
		WHERE a.user_id = $1 AND a.provider = $2
	`, id.UserID, provider)
	_, _ = tx.Exec(ctx, `DELETE FROM allowance_reservations WHERE expires_at < now()`)

	rows, err := tx.Query(ctx, `
		SELECT id, limit_units, used_units, reserved_units
		FROM allowances
		WHERE user_id = $1 AND provider = $2
		FOR UPDATE
	`, id.UserID, provider)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type meter struct {
		id                         string
		limit, used, reserved int64
	}
	var meters []meter
	for rows.Next() {
		var m meter
		if err := rows.Scan(&m.id, &m.limit, &m.used, &m.reserved); err != nil {
			return nil, err
		}
		meters = append(meters, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(meters) == 0 {
		return nil, errNoAllowance
	}
	for _, m := range meters {
		if m.used+m.reserved >= m.limit {
			return nil, errAllowanceExhausted
		}
	}

	var ids []string
	expires := time.Now().Add(10 * time.Minute)
	for _, m := range meters {
		rid := newID("rsv")
		if _, err := tx.Exec(ctx, `
			INSERT INTO allowance_reservations (id, allowance_id, user_id, units, expires_at)
			VALUES ($1,$2,$3,$4,$5)
		`, rid, m.id, id.UserID, reserveEstimate, expires); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE allowances SET reserved_units = reserved_units + $2, updated_at = now() WHERE id = $1
		`, m.id, reserveEstimate); err != nil {
			return nil, err
		}
		ids = append(ids, rid)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return ids, nil
}

func (s *Server) release(ctx context.Context, reservationIDs []string) error {
	if len(reservationIDs) == 0 {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	for _, rid := range reservationIDs {
		var allowanceID string
		var units int64
		err := tx.QueryRow(ctx, `SELECT allowance_id, units FROM allowance_reservations WHERE id = $1`, rid).Scan(&allowanceID, &units)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return err
		}
		_, _ = tx.Exec(ctx, `UPDATE allowances SET reserved_units = GREATEST(0, reserved_units - $2) WHERE id = $1`, allowanceID, units)
		_, _ = tx.Exec(ctx, `DELETE FROM allowance_reservations WHERE id = $1`, rid)
	}
	return tx.Commit(ctx)
}

func (s *Server) settle(ctx context.Context, id *identity, provider string, reservationIDs []string, units, inTok, outTok int64, status string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	for _, rid := range reservationIDs {
		var allowanceID string
		var reserved int64
		err := tx.QueryRow(ctx, `SELECT allowance_id, units FROM allowance_reservations WHERE id = $1 FOR UPDATE`, rid).Scan(&allowanceID, &reserved)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			UPDATE allowances
			SET reserved_units = GREATEST(0, reserved_units - $2),
			    used_units = used_units + $3,
			    updated_at = now()
			WHERE id = $1
		`, allowanceID, reserved, units)
		if err != nil {
			return err
		}
		_, _ = tx.Exec(ctx, `DELETE FROM allowance_reservations WHERE id = $1`, rid)
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO usage_records (id, user_id, company_id, token_id, provider, units, input_tokens, output_tokens, request_id, status)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
	`, newID("use"), id.UserID, id.CompanyID, id.TokenID, provider, units, inTok, outTok, newID("req"), status)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

type quotaWindow struct {
	ID          string  `json:"id"`
	Kind        string  `json:"kind"`
	Label       string  `json:"label"`
	UsedPercent float64 `json:"usedPercent"`
	ResetsAt    *string `json:"resetsAt,omitempty"`
}

type quotaAccount struct {
	ID                 string        `json:"id"`
	Label              string        `json:"label"`
	ProviderInstanceID string        `json:"providerInstanceId,omitempty"`
	Windows            []quotaWindow `json:"windows"`
}

func (s *Server) quotaAccounts(ctx context.Context, userID string) ([]quotaAccount, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT provider, meter_id, kind, label, limit_units, used_units, resets_at
		FROM allowances WHERE user_id = $1
		ORDER BY provider, meter_id
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byProvider := map[string]*quotaAccount{}
	order := []string{}
	for rows.Next() {
		var provider, meterID, kind, label string
		var limit, used int64
		var resets *time.Time
		if err := rows.Scan(&provider, &meterID, &kind, &label, &limit, &used, &resets); err != nil {
			return nil, err
		}
		acc, ok := byProvider[provider]
		if !ok {
			acc = &quotaAccount{
				ID:                 provider,
				Label:              displayProvider(provider),
				ProviderInstanceID: "devspace-" + provider,
				Windows:            []quotaWindow{},
			}
			byProvider[provider] = acc
			order = append(order, provider)
		}
		pct := 100.0
		if limit > 0 {
			pct = float64(used) / float64(limit) * 100
			if pct > 100 {
				pct = 100
			}
		}
		w := quotaWindow{ID: meterID, Kind: kind, Label: label, UsedPercent: round1(pct)}
		if resets != nil {
			iso := resets.UTC().Format(time.RFC3339)
			w.ResetsAt = &iso
		}
		acc.Windows = append(acc.Windows, w)
	}
	out := make([]quotaAccount, 0, len(order))
	for _, p := range order {
		out = append(out, *byProvider[p])
	}
	return out, rows.Err()
}

func parseUsage(body []byte, provider string) (units, inTok, outTok int64) {
	text := string(body)
	// JSON body
	var generic map[string]any
	if json.Unmarshal(body, &generic) == nil {
		inTok, outTok = usageFromMap(generic)
	}
	// SSE chunks
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if payload == "" || payload == "[DONE]" {
			continue
		}
		var chunk map[string]any
		if json.Unmarshal([]byte(payload), &chunk) != nil {
			continue
		}
		i, o := usageFromMap(chunk)
		if i > inTok {
			inTok = i
		}
		if o > outTok {
			outTok = o
		}
	}
	units = inTok + outTok
	if units == 0 && provider != "" {
		units = 0
	}
	return units, inTok, outTok
}

func usageFromMap(m map[string]any) (int64, int64) {
	if u, ok := m["usage"].(map[string]any); ok {
		return num(u["input_tokens"]) + num(u["prompt_tokens"]), num(u["output_tokens"]) + num(u["completion_tokens"])
	}
	if resp, ok := m["response"].(map[string]any); ok {
		return usageFromMap(resp)
	}
	if msg, ok := m["message"].(map[string]any); ok {
		return usageFromMap(msg)
	}
	return 0, 0
}

func num(v any) int64 {
	switch n := v.(type) {
	case float64:
		return int64(n)
	case json.Number:
		i, _ := n.Int64()
		return i
	default:
		return 0
	}
}

func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if strings.HasPrefix(strings.ToLower(h), "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	if k := r.Header.Get("X-Api-Key"); k != "" {
		return k
	}
	return ""
}

func writeAuthError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errRevoked):
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"type":  "error",
			"error": map[string]any{"type": "token_revoked", "message": "This DevSpace token has been revoked."},
		})
	case errors.Is(err, errDisabled):
		writeJSON(w, http.StatusForbidden, map[string]any{
			"type":  "error",
			"error": map[string]any{"type": "account_disabled", "message": "This account is disabled."},
		})
	default:
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"type":  "error",
			"error": map[string]any{"type": "invalid_token", "message": "A valid DevSpace token is required."},
		})
	}
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func displayProvider(p string) string {
	switch p {
	case "claude":
		return "Claude"
	case "codex":
		return "Codex"
	default:
		return p
	}
}

func round1(v float64) float64 {
	return float64(int(v*10+0.5)) / 10
}

func newID(prefix string) string {
	var b [12]byte
	_, _ = rand.Read(b[:])
	return prefix + "_" + hex.EncodeToString(b[:])
}

// silence unused import if io is needed later
var _ = io.Discard
