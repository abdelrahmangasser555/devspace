package proxy

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	reservationTTL     = 10 * time.Minute
	defaultMaxOutput   = 8192
	maxOutputCap       = 128000
	bytesPerInputToken = 3
	maxRequestBody     = 32 << 20
	maxUnpackedBody    = 32 << 20
)

var unitsMetered atomic.Int64

var hopHeaders = []string{
	"Connection", "Keep-Alive", "Proxy-Authenticate", "Proxy-Authorization",
	"Te", "Trailers", "Transfer-Encoding", "Upgrade",
}

var secretHeaders = []string{
	"Authorization", "X-Api-Key", "Api-Key", "X-Upstream-Account",
	"X-Upstream-Email", "X-Cliproxy-Account", "Set-Cookie",
}

type Server struct {
	pool               *pgxpool.Pool
	upstream           *url.URL
	upstreamKey        string
	mux                *http.ServeMux
	requestTimeout     time.Duration
	maxInflight        int
	maxInflightPerUser int
	inflightMu         sync.Mutex
	inflightTotal      int
	inflightUser       map[string]int
	accountInflight    map[string]int
}

type identity struct {
	UserID    string
	TokenID   string
	CompanyID *string
	Client    string
	RequestID string
}

func New(pool *pgxpool.Pool, cliproxyURL, cliproxyKey string) http.Handler {
	u, err := url.Parse(cliproxyURL)
	if err != nil {
		panic(err)
	}
	s := &Server{
		pool:               pool,
		upstream:           u,
		upstreamKey:        cliproxyKey,
		mux:                http.NewServeMux(),
		requestTimeout:     envDuration("AI_PROXY_REQUEST_TIMEOUT", reservationTTL),
		maxInflight:        envInt("AI_PROXY_MAX_INFLIGHT", 64),
		maxInflightPerUser: envInt("AI_PROXY_MAX_INFLIGHT_PER_USER", 2),
		inflightUser:       map[string]int{},
		accountInflight:    map[string]int{},
	}
	s.mux.HandleFunc("/health", s.health)
	s.mux.HandleFunc("/ready", s.ready)
	s.mux.HandleFunc("/metrics", s.metrics)
	s.mux.HandleFunc("/v1/usage", s.usage)
	s.mux.HandleFunc("/internal/test-account", s.handleInternalTestAccount)
	s.mux.HandleFunc("/anthropic/", s.forward("claude", "/anthropic"))
	s.mux.HandleFunc("/codex/", s.forward("codex", "/codex"))
	s.mux.HandleFunc("/grok/", s.forward("grok", "/grok"))
	s.mux.HandleFunc("/openrouter/", s.openrouter)
	s.mux.HandleFunc("/anthropic", s.forward("claude", "/anthropic"))
	s.mux.HandleFunc("/codex", s.forward("codex", "/codex"))
	s.mux.HandleFunc("/grok", s.forward("grok", "/grok"))
	s.mux.HandleFunc("/openrouter", s.openrouter)
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.Header.Get("X-Request-Id"))
	if id == "" {
		id = newID("req")
	}
	w.Header().Set("X-Request-Id", id)
	r.Header.Set("X-Request-Id", id)
	s.mux.ServeHTTP(w, r)
}

func (s *Server) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "ai-proxy"})
}

func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.pool.Ping(ctx); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "service": "ai-proxy"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "ai-proxy"})
}

func (s *Server) metrics(w http.ResponseWriter, _ *http.Request) {
	s.inflightMu.Lock()
	inflight := s.inflightTotal
	s.inflightMu.Unlock()
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	_, _ = fmt.Fprintf(w, "# HELP devspace_ai_inflight In-flight AI proxy requests\n")
	_, _ = fmt.Fprintf(w, "# TYPE devspace_ai_inflight gauge\n")
	_, _ = fmt.Fprintf(w, "devspace_ai_inflight %d\n", inflight)
	_, _ = fmt.Fprintf(w, "# HELP devspace_ai_units_total Metered usage units\n")
	_, _ = fmt.Fprintf(w, "# TYPE devspace_ai_units_total counter\n")
	_, _ = fmt.Fprintf(w, "devspace_ai_units_total %d\n", unitsMetered.Load())
}

func (s *Server) openrouter(w http.ResponseWriter, r *http.Request) {
	if strings.TrimSpace(os.Getenv("AI_PROXY_OPENROUTER")) != "1" {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "Not found."})
		return
	}
	s.forward("openrouter", "/openrouter")(w, r)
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
		cleaned, ok := cleanProxyPath(r.URL.Path, r.URL.RawPath)
		upstreamPath, allowed := allowedProxyRoute(r.Method, cleaned, provider, prefix)
		if !ok || !allowed {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "Not found."})
			return
		}
		id, err := s.authenticate(r)
		if err != nil {
			writeAuthError(w, err)
			return
		}
		id.Client = clientOf(r)
		id.RequestID = strings.TrimSpace(r.Header.Get("X-Request-Id"))
		if ok, reason := s.acquireInflight(id.UserID); !ok {
			// Read and drop the body so the client can finish sending and
			// still receive the 429. Do not keep the bytes.
			_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, maxRequestBody+1))
			_ = r.Body.Close()
			typ := reason
			if typ == "" {
				typ = "in_flight_limit"
			}
			msg := "Too many requests are already in progress."
			if typ == "fair_share" {
				msg = "This user is over their fair share of the pooled subscription."
			}
			writeJSON(w, http.StatusTooManyRequests, map[string]any{
				"type": "error",
				"error": map[string]any{
					"type":    typ,
					"message": msg,
				},
			})
			return
		}
		defer s.releaseInflight(id.UserID)
		allowed, allowErr := s.checkUserAllowedProvider(r.Context(), id.UserID, provider)
		if allowErr != nil {
			log.Printf("allowed_providers check failed: %v", allowErr)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Could not verify provider access."})
			return
		}
		if !allowed {
			writeJSON(w, http.StatusForbidden, map[string]any{
				"type": "error",
				"error": map[string]any{
					"type":    "provider_not_allowed",
					"message": "Your account is not enabled for this AI provider.",
				},
			})
			return
		}
		pooledAcc, poolErr := s.pickPooledAccount(r.Context(), provider)
		if poolErr != nil {
			if errors.Is(poolErr, errAllAccountsCoolingDown) {
				w.Header().Set("Retry-After", "30")
				writeJSON(w, http.StatusTooManyRequests, map[string]any{
					"type": "error",
					"error": map[string]any{
						"type":    "provider_cooldown",
						"message": "All pooled subscription accounts for this provider are temporarily rate-limited.",
					},
				})
				return
			}
			if errors.Is(poolErr, errAllAccountsBusy) {
				writeJSON(w, http.StatusTooManyRequests, map[string]any{
					"type": "error",
					"error": map[string]any{
						"type":    "in_flight_limit",
						"message": "All pooled subscription accounts for this provider are currently at capacity.",
					},
				})
				return
			}
			log.Printf("pick pooled account failed: %v", poolErr)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Could not select upstream account."})
			return
		}
		pooledAccID := ""
		if pooledAcc != nil {
			pooledAccID = pooledAcc.ID
			defer s.releaseAccountInflight(pooledAcc.ID)
		}
		if r.ContentLength > maxRequestBody {
			writeTooLarge(w)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, maxRequestBody+1))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Could not read request."})
			return
		}
		_ = r.Body.Close()
		if len(body) > maxRequestBody {
			writeTooLarge(w)
			return
		}
		model := requestModel(body)
		if !modelAllowed(provider, model) {
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"type": "error",
				"error": map[string]any{
					"type":    "model_not_allowed",
					"message": "That model is not available on this provider.",
				},
			})
			return
		}
		remain, err := s.remainingUnits(r.Context(), id, provider)
		if err != nil {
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
			log.Printf("allowance read failed: %v", err)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Could not check allowance."})
			return
		}
		plan, err := planAllowance(provider, body, remain)
		if err != nil {
			writeAllowanceExhausted(w)
			return
		}
		body = plan.body
		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
		r.Header.Set("Content-Length", strconv.Itoa(len(body)))
		r.URL.Path = cleaned
		r.URL.RawPath = ""
		reservationIDs, err := s.reserve(r.Context(), id, provider, plan.hold)
		if err != nil {
			if errors.Is(err, errAllowanceExhausted) {
				writeAllowanceExhausted(w)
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
		settled := false
		rec := &captureWriter{ResponseWriter: w, status: 200, unpackHit: &unpackLimit{}}
		budget := &streamBudget{
			server:         s,
			reservationIDs: reservationIDs,
			reserved:       plan.hold,
			inputEst:       plan.input,
			streamCount:    plan.streamCount,
			limit:          remain,
		}
		rec.budget = budget
		budget.cut = func() {
			rec.cut = true
		}
		defer func() {
			if recovered := recover(); recovered != nil {
				if recovered != http.ErrAbortHandler {
					panic(recovered)
				}
			}
			if !settled {
				units, inTok, outTok, estimated := rec.charge(len(body), true)
				status := "interrupted"
				if rec.status >= 400 && !rec.cut {
					status = "error"
					units = 0
					estimated = false
				}
				if !rec.cut && units > budget.reserved {
					if err := s.growReservations(context.Background(), reservationIDs, units); err != nil {
						units = capCutCharge(units, budget.reserved)
					} else {
						budget.reserved = units
					}
				}
				if rec.cut {
					units, estimated = capCutCharge(units, budget.reserved), true
					status = "interrupted"
				}
				if rec.unpackHit != nil && rec.unpackHit.hit {
					status = "error"
					units = 0
					estimated = false
				}
				if err := s.settle(context.Background(), id, provider, reservationIDs, units, inTok, outTok, status, estimated); err != nil {
					log.Printf("settle failed: %v", err)
					if !released {
						_ = s.release(context.Background(), reservationIDs)
					}
				} else {
					released = true
				}
				settled = true
			}
			if !released {
				_ = s.release(context.Background(), reservationIDs)
			}
		}()

		targetUpstream := s.upstream
		if pooledAcc != nil && pooledAcc.UpstreamURL != nil {
			targetUpstream = pooledAcc.UpstreamURL
		}
		var upstreamRetryAfter string
		proxy := httputil.NewSingleHostReverseProxy(targetUpstream)
		proxy.Transport = &http.Transport{DisableCompression: true}
		originalDirector := proxy.Director
		proxy.Director = func(req *http.Request) {
			originalDirector(req)
			req.URL.Path = upstreamPath
			req.URL.RawPath = ""
			req.Host = targetUpstream.Host
			if pooledAcc != nil {
				applyProviderAuthHeaders(req, pooledAcc.Provider, pooledAcc.AuthType, pooledAcc.Credential)
			} else {
				req.Header.Del("Authorization")
				req.Header.Del("X-Api-Key")
				req.Header.Set("Authorization", "Bearer "+s.upstreamKey)
				req.Header.Set("X-Api-Key", s.upstreamKey)
			}
			req.Header.Del("Accept-Encoding")
		}
		proxy.FlushInterval = -1
		proxy.ErrorHandler = func(rw http.ResponseWriter, _ *http.Request, e error) {
			if rec.cut || rec.headerWritten || rec.wrote || errors.Is(e, errStreamCut) || errors.Is(e, context.Canceled) || errors.Is(e, context.DeadlineExceeded) {
				if !rec.headerWritten && !rec.wrote {
					writeJSON(rec.ResponseWriter, http.StatusBadGateway, map[string]string{"error": "The AI upstream is unavailable."})
					rec.headerWritten = true
					rec.wrote = true
					rec.status = http.StatusBadGateway
				}
				return
			}
			log.Printf("upstream error: %v", e)
			writeJSON(rec.ResponseWriter, http.StatusBadGateway, map[string]string{"error": "The AI upstream is unavailable."})
		}

		proxy.ModifyResponse = func(resp *http.Response) error {
			if resp.StatusCode == http.StatusTooManyRequests {
				upstreamRetryAfter = resp.Header.Get("Retry-After")
			}
			for _, h := range hopHeaders {
				resp.Header.Del(h)
			}
			for _, h := range secretHeaders {
				resp.Header.Del(h)
			}
			resp.Header.Del("Www-Authenticate")
			resp.Header.Del("Content-Length")
			resp.ContentLength = -1
			return decodeCompressedResponse(resp, rec.unpackHit)
		}

		ctx, cancel := context.WithTimeout(r.Context(), s.requestTimeout)
		budget.cancel = cancel
		defer cancel()
		stopWatch := make(chan struct{})
		defer close(stopWatch)
		go func() {
			ticker := time.NewTicker(2 * time.Second)
			defer ticker.Stop()
			deadline := time.Now().Add(s.requestTimeout)
			for {
				select {
				case <-stopWatch:
					return
				case <-ticker.C:
					if time.Now().After(deadline) {
						cancel()
						return
					}
					_ = s.refreshReservations(context.Background(), reservationIDs)
					if !s.tokenStillAllowed(context.Background(), id.TokenID) {
						cancel()
						return
					}
				}
			}
		}()
		proxy.ServeHTTP(rec, r.WithContext(ctx))

		units, inTok, outTok, estimated := rec.charge(len(body), rec.cut)
		status := "complete"
		if rec.unpackHit != nil && rec.unpackHit.hit && !rec.headerWritten && !rec.wrote {
			writeUnpackedTooLarge(w)
		}
		if (rec.unpackHit == nil || !rec.unpackHit.hit) && !rec.cut && units > budget.reserved {
			if err := s.growReservations(context.Background(), reservationIDs, units); err != nil {
				units, estimated = capCutCharge(units, budget.reserved), true
				status = "interrupted"
			} else {
				budget.reserved = units
			}
		}
		if rec.cut {
			status = "interrupted"
			units, estimated = capCutCharge(units, budget.reserved), true
			if !rec.headerWritten && !rec.wrote {
				writeAllowanceExhausted(w)
				status = "error"
				units = 0
				estimated = false
			}
		} else if rec.status >= 400 {
			status = "error"
			units = 0
			estimated = false
		}
		if rec.unpackHit != nil && rec.unpackHit.hit {
			status = "error"
			units = 0
			estimated = false
		}
		if pooledAccID != "" {
			outcomeErr := ""
			if rec.status >= 400 {
				outcomeErr = fmt.Sprintf("HTTP %d", rec.status)
			}
			s.recordAccountOutcome(context.Background(), pooledAccID, rec.status, upstreamRetryAfter, units, outcomeErr)
		}
		if err := s.settle(context.Background(), id, provider, reservationIDs, units, inTok, outTok, status, estimated); err != nil {
			log.Printf("settle failed: %v", err)
		} else {
			released = true
		}
		settled = true
	}
}

type captureWriter struct {
	http.ResponseWriter
	status        int
	wrote         bool
	received      int
	scanner       usageScanner
	budget        *streamBudget
	cut           bool
	headerWritten bool
	unpackHit     *unpackLimit
	mu            sync.Mutex
}

type unpackLimit struct {
	hit bool
}

func (c *captureWriter) WriteHeader(status int) {
	if c.cut {
		return
	}
	c.status = status
	c.headerWritten = true
	c.ResponseWriter.WriteHeader(status)
}

func (c *captureWriter) Write(p []byte) (int, error) {
	c.mu.Lock()
	if c.cut {
		c.mu.Unlock()
		return len(p), nil
	}
	c.received += len(p)
	_, _ = c.scanner.Write(p)
	units, _, _ := c.scanner.Usage()
	over := c.budget != nil && c.budget.wouldExceed(units, c.scanner.OutputTextBytes(), c.received)
	if over {
		c.cut = true
		headersSent := c.headerWritten || c.wrote
		cancel := c.budget.cancel
		c.mu.Unlock()
		c.writeAllowanceCut(headersSent)
		if cancel != nil {
			cancel()
		}
		return len(p), nil
	}
	c.wrote = true
	c.mu.Unlock()
	if f, ok := c.ResponseWriter.(http.Flusher); ok {
		n, err := c.ResponseWriter.Write(p)
		f.Flush()
		return n, err
	}
	return c.ResponseWriter.Write(p)
}

func (c *captureWriter) writeAllowanceCut(headersSent bool) {
	if !headersSent {
		c.status = http.StatusTooManyRequests
		writeAllowanceExhausted(c.ResponseWriter)
		c.wrote = true
		c.headerWritten = true
		return
	}
	payload := []byte("event: error\ndata: {\"type\":\"error\",\"error\":{\"type\":\"allowance_exhausted\",\"message\":\"Your DevSpace allowance for this provider is used up.\"}}\n\n")
	_, _ = c.ResponseWriter.Write(payload)
	if f, ok := c.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (c *captureWriter) usage() (int64, int64, int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.scanner.Usage()
}

func (c *captureWriter) charge(requestBytes int, interrupted bool) (int64, int64, int64, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	units, inTok, outTok := c.scanner.Usage()
	if !interrupted && c.scanner.final && units > 0 {
		return units, inTok, outTok, false
	}
	inTok = max64(inTok, estimateTokens(requestBytes, bytesPerInputToken))
	outTok = max64(outTok, estimateTokens(c.received, 4))
	units = inTok + outTok
	if units < 1 && (c.wrote || requestBytes > 0) {
		units = 1
	}
	return units, inTok, outTok, true
}

func estimateTokens(n, per int) int64 {
	if n <= 0 || per <= 0 {
		return 0
	}
	return int64((n + per - 1) / per)
}

func max64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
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
	errStreamCut          = errors.New("allowance exhausted during stream")
	errUnpackedTooLarge   = errors.New("unpacked response too large")
)

type allowancePlan struct {
	body        []byte
	input       int64
	hold        int64
	streamCount bool
}

type streamBudget struct {
	server         *Server
	reservationIDs []string
	reserved       int64
	inputEst       int64
	streamCount    bool
	limit          int64
	cancel         context.CancelFunc
	cut            func()
}

func (b *streamBudget) wouldExceed(units int64, textBytes, received int) bool {
	if b == nil {
		return false
	}
	need := units
	if units == 0 {
		// Until the provider reports usage, count generated text. SSE framing
		// is much larger than the token count, so it is used only when the
		// reply has no extractable text yet.
		out := estimateTokens(textBytes, 4)
		if textBytes == 0 {
			out = estimateTokens(received, 4)
		}
		need = b.inputEst + out
	}
	if need <= b.reserved {
		return false
	}
	if err := b.server.growReservations(context.Background(), b.reservationIDs, need); err != nil {
		return true
	}
	b.reserved = need
	return false
}

func capCutCharge(units, reserved int64) int64 {
	if reserved < 1 {
		reserved = 1
	}
	if units > reserved {
		return reserved
	}
	if units < 1 {
		return 1
	}
	return units
}

func writeAllowanceExhausted(w http.ResponseWriter) {
	writeJSON(w, http.StatusTooManyRequests, map[string]any{
		"type": "error",
		"error": map[string]any{
			"type":    "allowance_exhausted",
			"message": "Your DevSpace allowance for this provider is used up.",
		},
	})
}

func envInt(name string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

func (s *Server) acquireInflight(userID string) (bool, string) {
	s.inflightMu.Lock()
	defer s.inflightMu.Unlock()
	if s.inflightTotal >= s.maxInflight {
		return false, "in_flight_limit"
	}
	if s.inflightUser[userID] >= s.maxInflightPerUser {
		others := false
		for uid, n := range s.inflightUser {
			if uid != userID && n > 0 {
				others = true
				break
			}
		}
		if others && strings.TrimSpace(os.Getenv("AI_PROXY_FAIR_SHARE")) != "0" {
			return false, "fair_share"
		}
		return false, "in_flight_limit"
	}
	s.inflightTotal++
	s.inflightUser[userID]++
	return true, ""
}

func (s *Server) releaseInflight(userID string) {
	s.inflightMu.Lock()
	defer s.inflightMu.Unlock()
	if s.inflightTotal > 0 {
		s.inflightTotal--
	}
	if s.inflightUser[userID] > 1 {
		s.inflightUser[userID]--
	} else {
		delete(s.inflightUser, userID)
	}
}

func envDuration(name string, fallback time.Duration) time.Duration {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback
	}
	parsed, err := time.ParseDuration(raw)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

func inputEstimate(body []byte) int64 {
	input := int64((len(body) + bytesPerInputToken - 1) / bytesPerInputToken)
	if input < 1 {
		return 1
	}
	return input
}

func planAllowance(provider string, body []byte, remain int64) (allowancePlan, error) {
	input := inputEstimate(body)
	if input > remain {
		return allowancePlan{}, errAllowanceExhausted
	}
	rewritten, outputCap, streamCount, err := applyProviderOutputLimit(provider, body, remain-input)
	if err != nil {
		return allowancePlan{}, err
	}
	hold := input
	if !streamCount {
		hold = input + outputCap
	}
	if hold < 1 {
		hold = 1
	}
	return allowancePlan{body: rewritten, input: input, hold: hold, streamCount: streamCount}, nil
}

func applyProviderOutputLimit(provider string, body []byte, remainAfterInput int64) ([]byte, int64, bool, error) {
	var payload map[string]json.RawMessage
	if json.Unmarshal(body, &payload) != nil {
		return body, 0, true, nil
	}
	switch provider {
	case "claude":
		raw, ok := payload["max_tokens"]
		if !ok {
			// Claude Messages requires max_tokens, but a client may omit it.
			// Do not invent the field; count output as the reply streams.
			return body, 0, true, nil
		}
		requested := jsonInt(raw)
		if requested < 1 {
			requested = 1
		}
		if requested > maxOutputCap {
			requested = maxOutputCap
		}
		if remainAfterInput < 1 {
			return nil, 0, false, errAllowanceExhausted
		}
		cap := requested
		if cap > remainAfterInput {
			cap = remainAfterInput
		}
		if cap == requested && requested == jsonInt(raw) {
			return body, cap, false, nil
		}
		out, err := rewriteJSONField(payload, "max_tokens", cap)
		if err != nil {
			return body, cap, false, nil
		}
		return out, cap, false, nil
	case "codex":
		raw, ok := payload["max_output_tokens"]
		if !ok {
			// Codex CLI does not send max_output_tokens, and the ChatGPT
			// Codex backend rejects that field. Count output while streaming.
			return body, 0, true, nil
		}
		requested := jsonInt(raw)
		if requested < 1 {
			requested = 1
		}
		if requested > maxOutputCap {
			requested = maxOutputCap
		}
		// Public Responses API accepts max_output_tokens with minimum 16.
		if remainAfterInput < 16 {
			delete(payload, "max_output_tokens")
			out, err := json.Marshal(payload)
			if err != nil {
				return body, 0, true, nil
			}
			return out, 0, true, nil
		}
		cap := requested
		if cap > remainAfterInput {
			cap = remainAfterInput
		}
		if cap < 16 {
			cap = 16
		}
		if cap == jsonInt(raw) {
			return body, cap, false, nil
		}
		out, err := rewriteJSONField(payload, "max_output_tokens", cap)
		if err != nil {
			return body, cap, false, nil
		}
		return out, cap, false, nil
	case "grok", "openrouter":
		raw, ok := payload["max_tokens"]
		if !ok {
			return body, 0, true, nil
		}
		requested := jsonInt(raw)
		if requested < 1 {
			requested = 1
		}
		if requested > maxOutputCap {
			requested = maxOutputCap
		}
		if remainAfterInput < 1 {
			return nil, 0, false, errAllowanceExhausted
		}
		cap := requested
		if cap > remainAfterInput {
			cap = remainAfterInput
		}
		if cap == requested && requested == jsonInt(raw) {
			return body, cap, false, nil
		}
		out, err := rewriteJSONField(payload, "max_tokens", cap)
		if err != nil {
			return body, cap, false, nil
		}
		return out, cap, false, nil
	default:
		return body, 0, true, nil
	}
}

func rewriteJSONField(payload map[string]json.RawMessage, field string, value int64) ([]byte, error) {
	payload[field] = json.RawMessage(strconv.FormatInt(value, 10))
	return json.Marshal(payload)
}

func jsonInt(v any) int64 {
	switch n := v.(type) {
	case float64:
		return int64(n)
	case json.Number:
		i, _ := n.Int64()
		return i
	case json.RawMessage:
		var parsed json.Number
		if json.Unmarshal(n, &parsed) != nil {
			return 0
		}
		i, _ := parsed.Int64()
		return i
	case int64:
		return n
	case int:
		return int64(n)
	default:
		return 0
	}
}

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
		UPDATE devspace_tokens t
		SET last_used_at = now()
		FROM "user" u
		WHERE t.token_hash = $1 AND u.id = t.user_id
		RETURNING t.id, t.user_id, t.revoked_at, u.disabled, u."devboxEnabled",
		          u."twoFactorEnforced", u."twoFactorEnabled", u."companyId"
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
	id.Client = "unknown"
	return &id, nil
}

func clientOf(r *http.Request) string {
	raw := strings.ToLower(strings.TrimSpace(r.Header.Get("X-DevSpace-Client")))
	switch raw {
	case "g3-code", "openbot", "claude-code", "codex", "grok-build":
		return raw
	default:
		return "unknown"
	}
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

func reservationEstimate(body []byte) int64 {
	input := int64((len(body) + bytesPerInputToken - 1) / bytesPerInputToken)
	if input < 1 {
		input = 1
	}
	return input + requestedMaxOutput(body)
}

func requestedMaxOutput(body []byte) int64 {
	var payload struct {
		MaxTokens       *int64 `json:"max_tokens"`
		MaxOutputTokens *int64 `json:"max_output_tokens"`
	}
	_ = json.Unmarshal(body, &payload)
	var n int64
	switch {
	case payload.MaxTokens != nil:
		n = *payload.MaxTokens
	case payload.MaxOutputTokens != nil:
		n = *payload.MaxOutputTokens
	default:
		n = defaultMaxOutput
	}
	if n < 1 {
		n = 1
	}
	if n > maxOutputCap {
		n = maxOutputCap
	}
	return n
}

func (s *Server) remainingUnits(ctx context.Context, id *identity, provider string) (int64, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT limit_units, used_units, reserved_units
		FROM allowances
		WHERE user_id = $1 AND provider = $2
	`, id.UserID, provider)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	var remain int64 = -1
	found := false
	for rows.Next() {
		var limit, used, reserved int64
		if err := rows.Scan(&limit, &used, &reserved); err != nil {
			return 0, err
		}
		found = true
		left := limit - used - reserved
		if remain < 0 || left < remain {
			remain = left
		}
	}
	if err := rows.Err(); err != nil {
		return 0, err
	}
	if !found {
		return 0, errNoAllowance
	}
	if remain < 0 {
		remain = 0
	}
	return remain, nil
}

func (s *Server) growReservations(ctx context.Context, reservationIDs []string, want int64) error {
	if len(reservationIDs) == 0 || want < 1 {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	for _, rid := range reservationIDs {
		var allowanceID string
		var held int64
		err := tx.QueryRow(ctx, `SELECT allowance_id, units FROM allowance_reservations WHERE id = $1 FOR UPDATE`, rid).Scan(&allowanceID, &held)
		if err != nil {
			return err
		}
		if want <= held {
			continue
		}
		var limit, used, reserved int64
		if err := tx.QueryRow(ctx, `SELECT limit_units, used_units, reserved_units FROM allowances WHERE id = $1 FOR UPDATE`, allowanceID).Scan(&limit, &used, &reserved); err != nil {
			return err
		}
		extra := want - held
		if used+reserved+extra > limit {
			return errAllowanceExhausted
		}
		if _, err := tx.Exec(ctx, `UPDATE allowance_reservations SET units = $2 WHERE id = $1`, rid, want); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE allowances SET reserved_units = reserved_units + $2, updated_at = now() WHERE id = $1`, allowanceID, extra); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Server) reserve(ctx context.Context, id *identity, provider string, estimate int64) ([]string, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	_, _ = tx.Exec(ctx, `
		WITH expired AS (
			DELETE FROM allowance_reservations
			WHERE user_id = $1 AND expires_at < now()
			RETURNING allowance_id, units
		)
		UPDATE allowances a
		SET reserved_units = GREATEST(0, reserved_units - COALESCE((
			SELECT SUM(units) FROM expired WHERE allowance_id = a.id
		), 0))
		WHERE a.user_id = $1 AND a.provider = $2
	`, id.UserID, provider)

	rows, err := tx.Query(ctx, `
		SELECT id, limit_units, used_units, reserved_units
		FROM allowances
		WHERE user_id = $1 AND provider = $2
		FOR UPDATE
	`, id.UserID, provider)
	if err != nil {
		return nil, err
	}

	type meter struct {
		id                    string
		limit, used, reserved int64
	}
	var meters []meter
	for rows.Next() {
		var m meter
		if err := rows.Scan(&m.id, &m.limit, &m.used, &m.reserved); err != nil {
			rows.Close()
			return nil, err
		}
		meters = append(meters, m)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	if len(meters) == 0 {
		return nil, errNoAllowance
	}
	if estimate < 1 {
		estimate = 1
	}
	for _, m := range meters {
		if m.used+m.reserved+estimate > m.limit {
			return nil, errAllowanceExhausted
		}
	}

	var ids []string
	expires := time.Now().Add(reservationTTL)
	for _, m := range meters {
		remain := m.limit - m.used - m.reserved
		if remain < estimate {
			return nil, errAllowanceExhausted
		}
		hold := estimate
		rid := newID("rsv")
		if _, err := tx.Exec(ctx, `
			INSERT INTO allowance_reservations (id, allowance_id, user_id, units, expires_at)
			VALUES ($1,$2,$3,$4,$5)
		`, rid, m.id, id.UserID, hold, expires); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE allowances SET reserved_units = reserved_units + $2, updated_at = now() WHERE id = $1
		`, m.id, hold); err != nil {
			return nil, err
		}
		ids = append(ids, rid)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return ids, nil
}

func (s *Server) refreshReservations(ctx context.Context, reservationIDs []string) error {
	if len(reservationIDs) == 0 {
		return nil
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE allowance_reservations
		SET expires_at = now() + interval '10 minutes'
		WHERE id = ANY($1)
	`, reservationIDs)
	return err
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

func (s *Server) settle(ctx context.Context, id *identity, provider string, reservationIDs []string, units, inTok, outTok int64, status string, estimated bool) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	found := 0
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
		found++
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
	if found == 0 && len(reservationIDs) > 0 {
		_, err = tx.Exec(ctx, `
			UPDATE allowances
			SET used_units = used_units + $3, updated_at = now()
			WHERE user_id = $1 AND provider = $2
		`, id.UserID, provider, units)
		if err != nil {
			return err
		}
	}

	reqID := id.RequestID
	if reqID == "" {
		reqID = newID("req")
	}
	client := id.Client
	if client == "" {
		client = "unknown"
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO usage_records (id, user_id, company_id, token_id, provider, units, input_tokens, output_tokens, request_id, status, estimated, client)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
	`, newID("use"), id.UserID, id.CompanyID, id.TokenID, provider, units, inTok, outTok, reqID, status, estimated, client)
	if err != nil {
		return err
	}
	if units > 0 {
		unitsMetered.Add(units)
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
	var scanner usageScanner
	_, _ = scanner.Write(body)
	units, inTok, outTok = scanner.Usage()
	if units == 0 && provider != "" {
		units = 0
	}
	return units, inTok, outTok
}

type usageScanner struct {
	pending   []byte
	jsonBuf   []byte
	asJSON    bool
	started   bool
	final     bool
	inTok     int64
	outTok    int64
	textBytes int
}

func (s *usageScanner) Write(p []byte) (int, error) {
	if !s.started {
		s.started = true
		trimmed := bytes.TrimSpace(p)
		s.asJSON = len(trimmed) > 0 && (trimmed[0] == '{' || trimmed[0] == '[')
	}
	if s.asJSON {
		if len(s.jsonBuf) < 8<<20 {
			remain := (8 << 20) - len(s.jsonBuf)
			if len(p) > remain {
				s.jsonBuf = append(s.jsonBuf, p[:remain]...)
			} else {
				s.jsonBuf = append(s.jsonBuf, p...)
			}
		}
		return len(p), nil
	}
	s.pending = append(s.pending, p...)
	for {
		i := bytes.IndexByte(s.pending, '\n')
		if i < 0 {
			break
		}
		s.consumeLine(s.pending[:i])
		s.pending = s.pending[i+1:]
	}
	if len(s.pending) > 1<<20 {
		s.pending = s.pending[len(s.pending)-(1<<20):]
	}
	return len(p), nil
}

func (s *usageScanner) consumeLine(line []byte) {
	text := strings.TrimSpace(string(line))
	if !strings.HasPrefix(text, "data:") {
		return
	}
	payload := strings.TrimSpace(strings.TrimPrefix(text, "data:"))
	if payload == "" || payload == "[DONE]" {
		return
	}
	var chunk map[string]any
	if json.Unmarshal([]byte(payload), &chunk) != nil {
		return
	}
	i, o := usageFromMap(chunk)
	if i > s.inTok {
		s.inTok = i
	}
	if o > s.outTok {
		s.outTok = o
	}
	typ, _ := chunk["type"].(string)
	if (typ == "message_delta" || typ == "response.completed") && (i > 0 || o > 0 || s.inTok > 0 || s.outTok > 0) {
		s.final = true
	}
	s.textBytes += outputTextLen(chunk)
}

func outputTextLen(chunk map[string]any) int {
	if delta, ok := chunk["delta"].(string); ok {
		return len(delta)
	}
	if delta, ok := chunk["delta"].(map[string]any); ok {
		if text, ok := delta["text"].(string); ok {
			return len(text)
		}
	}
	choices, _ := chunk["choices"].([]any)
	n := 0
	for _, choice := range choices {
		item, _ := choice.(map[string]any)
		delta, _ := item["delta"].(map[string]any)
		if text, ok := delta["content"].(string); ok {
			n += len(text)
		}
	}
	return n
}

func (s *usageScanner) OutputTextBytes() int {
	return s.textBytes
}

func (s *usageScanner) Usage() (int64, int64, int64) {
	if s.asJSON {
		var generic map[string]any
		if json.Unmarshal(s.jsonBuf, &generic) == nil {
			inTok, outTok := usageFromMap(generic)
			if inTok > s.inTok {
				s.inTok = inTok
			}
			if outTok > s.outTok {
				s.outTok = outTok
			}
			if inTok > 0 || outTok > 0 {
				s.final = true
			}
		}
	} else if len(s.pending) > 0 {
		s.consumeLine(s.pending)
		s.pending = nil
	}
	return s.inTok + s.outTok, s.inTok, s.outTok
}

func cleanProxyPath(rawPath, escapedPath string) (string, bool) {
	pathValue := rawPath
	if escapedPath != "" {
		decoded, err := url.PathUnescape(escapedPath)
		if err != nil {
			return "", false
		}
		pathValue = decoded
	}
	if pathValue == "" || strings.Contains(pathValue, "\\") || strings.Contains(pathValue, "\x00") || strings.Contains(pathValue, "..") {
		return "", false
	}
	cleaned := path.Clean("/" + strings.TrimPrefix(pathValue, "/"))
	if cleaned != pathValue && cleaned+"/" != pathValue {
		return "", false
	}
	return cleaned, true
}

func allowedProxyRoute(method, cleaned, provider, prefix string) (string, bool) {
	if method != http.MethodPost {
		return "", false
	}
	switch {
	case provider == "claude" && cleaned == prefix+"/v1/messages":
		return "/v1/messages", true
	case provider == "codex" && cleaned == prefix+"/v1/responses":
		return "/v1/responses", true
	case provider == "grok" && cleaned == prefix+"/v1/chat/completions":
		return "/v1/chat/completions", true
	case provider == "grok" && cleaned == prefix+"/v1/responses":
		return "/v1/responses", true
	case provider == "openrouter" && cleaned == prefix+"/v1/chat/completions":
		return "/v1/chat/completions", true
	default:
		return "", false
	}
}

func requestModel(body []byte) string {
	var payload struct {
		Model string `json:"model"`
	}
	if json.Unmarshal(body, &payload) != nil {
		return ""
	}
	return payload.Model
}

func modelAllowed(provider, model string) bool {
	name := strings.ToLower(strings.TrimSpace(model))
	if name == "" {
		return false
	}
	if provider == "claude" {
		return strings.HasPrefix(name, "claude")
	}
	if provider == "grok" {
		return strings.HasPrefix(name, "grok")
	}
	if provider == "openrouter" {
		return strings.HasPrefix(name, "grok") || strings.HasPrefix(name, "openrouter")
	}
	return strings.HasPrefix(name, "codex") ||
		strings.HasPrefix(name, "gpt-") ||
		strings.HasPrefix(name, "o1") ||
		strings.HasPrefix(name, "o3") ||
		strings.HasPrefix(name, "o4") ||
		strings.HasPrefix(name, "chatgpt")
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

type decodedBody struct {
	io.Reader
	closers []io.Closer
}

func (d *decodedBody) Close() error {
	var err error
	for _, closer := range d.closers {
		if closeErr := closer.Close(); closeErr != nil && err == nil {
			err = closeErr
		}
	}
	return err
}

func decodeCompressedResponse(resp *http.Response, limit *unpackLimit) error {
	encoding := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Encoding")))
	if encoding == "" || encoding == "identity" {
		return nil
	}
	var reader io.Reader
	var extra io.Closer
	switch encoding {
	case "gzip":
		zr, err := gzip.NewReader(resp.Body)
		if err != nil {
			return err
		}
		reader = zr
		extra = zr
	case "deflate":
		fr := flate.NewReader(resp.Body)
		reader = fr
		extra = fr
	default:
		return nil
	}
	resp.Body = &decodedBody{Reader: &cappedReader{r: reader, limit: maxUnpackedBody, hit: limit}, closers: []io.Closer{extra, resp.Body}}
	resp.Header.Del("Content-Encoding")
	resp.Header.Del("Content-Length")
	resp.ContentLength = -1
	resp.Uncompressed = true
	return nil
}

type cappedReader struct {
	r     io.Reader
	read  int64
	limit int64
	hit   *unpackLimit
}

func (c *cappedReader) Read(p []byte) (int, error) {
	if c.read >= c.limit {
		if c.hit != nil {
			c.hit.hit = true
		}
		return 0, errUnpackedTooLarge
	}
	remain := c.limit - c.read
	if int64(len(p)) > remain {
		p = p[:remain]
	}
	n, err := c.r.Read(p)
	c.read += int64(n)
	if err == nil && c.read >= c.limit {
		var one [1]byte
		m, peekErr := c.r.Read(one[:])
		if m > 0 {
			if c.hit != nil {
				c.hit.hit = true
			}
			return n, errUnpackedTooLarge
		}
		if peekErr != nil && peekErr != io.EOF {
			return n, peekErr
		}
	}
	return n, err
}

func writeUnpackedTooLarge(w http.ResponseWriter) {
	writeJSON(w, http.StatusBadGateway, map[string]any{
		"type": "error",
		"error": map[string]any{
			"type":    "response_too_large",
			"message": "The upstream reply unpacked past 32 MB.",
		},
	})
}

func writeTooLarge(w http.ResponseWriter) {
	writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{
		"type": "error",
		"error": map[string]any{
			"type":    "request_too_large",
			"message": "The request body is larger than 32 MB.",
		},
	})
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
	case "grok":
		return "Grok Build"
	case "openrouter":
		return "OpenRouter"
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
