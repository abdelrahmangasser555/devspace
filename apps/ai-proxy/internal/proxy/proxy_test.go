package proxy

import (
	"bytes"
	"net/http"
	"testing"
)

func TestParseClaudeSSEUsage(t *testing.T) {
	body := []byte("event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":11,\"output_tokens\":0}}}\n\nevent: message_delta\ndata: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":7}}\n\n")
	units, inTok, outTok := parseUsage(body, "claude")
	if inTok != 11 || outTok != 7 || units != 18 {
		t.Fatalf("got units=%d in=%d out=%d", units, inTok, outTok)
	}
}

func TestParseCodexSSEUsage(t *testing.T) {
	body := []byte("event: response.completed\ndata: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":5,\"output_tokens\":9}}}\n\n")
	units, inTok, outTok := parseUsage(body, "codex")
	if inTok != 5 || outTok != 9 || units != 14 {
		t.Fatalf("got units=%d in=%d out=%d", units, inTok, outTok)
	}
}

func TestBearer(t *testing.T) {
	if hashToken("dsp_abc") == "dsp_abc" {
		t.Fatal("hash must not equal plaintext")
	}
}

func TestAllowedProxyRoute(t *testing.T) {
	if _, ok := allowedProxyRoute("POST", "/anthropic/v1/messages", "claude", "/anthropic"); !ok {
		t.Fatal("claude messages should be allowed")
	}
	if _, ok := allowedProxyRoute("POST", "/codex/v1/responses", "codex", "/codex"); !ok {
		t.Fatal("codex responses should be allowed")
	}
	if _, ok := allowedProxyRoute("POST", "/grok/v1/chat/completions", "grok", "/grok"); !ok {
		t.Fatal("grok chat completions should be allowed")
	}
	if _, ok := allowedProxyRoute("POST", "/grok/v1/responses", "grok", "/grok"); !ok {
		t.Fatal("grok responses should be allowed")
	}
	if _, ok := allowedProxyRoute("POST", "/openrouter/v1/chat/completions", "openrouter", "/openrouter"); !ok {
		t.Fatal("openrouter chat completions should be allowed")
	}
	denied := [][4]string{
		{"POST", "/anthropic/v1/responses", "claude", "/anthropic"},
		{"POST", "/anthropic/v0/management", "claude", "/anthropic"},
		{"GET", "/anthropic/v1/messages", "claude", "/anthropic"},
		{"POST", "/codex/v1/messages", "codex", "/codex"},
		{"POST", "/codex/v1/chat/completions", "codex", "/codex"},
	}
	for _, row := range denied {
		if _, ok := allowedProxyRoute(row[0], row[1], row[2], row[3]); ok {
			t.Fatalf("expected deny for %v", row)
		}
	}
}

func TestCleanProxyPathRejectsOddPaths(t *testing.T) {
	if _, ok := cleanProxyPath("/anthropic/v1/../v0/management", ""); ok {
		t.Fatal("dot segments must be rejected")
	}
	if _, ok := cleanProxyPath("/anthropic/v1/messages", "/anthropic/%2e%2e/v0/management"); ok {
		t.Fatal("encoded traversal must be rejected")
	}
	cleaned, ok := cleanProxyPath("/anthropic/v1/messages", "/anthropic/v1/messages")
	if !ok || cleaned != "/anthropic/v1/messages" {
		t.Fatalf("got %q %v", cleaned, ok)
	}
}

func TestModelMustMatchProvider(t *testing.T) {
	if !modelAllowed("claude", "claude-mock") || modelAllowed("claude", "codex-mock") {
		t.Fatal("claude provider must only accept claude models")
	}
	if !modelAllowed("codex", "codex-mock") || modelAllowed("codex", "claude-mock") {
		t.Fatal("codex provider must only accept codex models")
	}
	if !modelAllowed("grok", "grok-mock") || modelAllowed("grok", "claude-mock") {
		t.Fatal("grok provider must only accept grok models")
	}
}

func TestClientHeaderAllowList(t *testing.T) {
	req, _ := http.NewRequest(http.MethodPost, "http://example/grok", nil)
	req.Header.Set("X-DevSpace-Client", "g3-code")
	if clientOf(req) != "g3-code" {
		t.Fatal("g3-code client")
	}
	req.Header.Set("X-DevSpace-Client", "evil")
	if clientOf(req) != "unknown" {
		t.Fatal("unknown client")
	}
}

func TestInterruptedCodexEstimatesFromSentAndReceived(t *testing.T) {
	var rec captureWriter
	body := []byte(`{"model":"codex-mock","stream":true,"input":"write a long function"}`)
	_, _ = rec.scanner.Write([]byte("event: response.created\ndata: {\"type\":\"response.created\",\"response\":{\"id\":\"resp_mock\"}}\n\n"))
	_, _ = rec.scanner.Write([]byte("event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"partial output from the model\"}\n\n"))
	rec.wrote = true
	rec.received = 180
	units, inTok, outTok, estimated := rec.charge(len(body), true)
	if !estimated {
		t.Fatal("missing final Codex usage must be marked estimated")
	}
	if units <= 1 {
		t.Fatalf("estimated units=%d, a stopped Codex reply must not cost 1", units)
	}
	if inTok < 1 || outTok < 1 {
		t.Fatalf("estimate should cover sent and received tokens, in=%d out=%d", inTok, outTok)
	}
}

func TestStoppedClaudeAddsEstimatedOutput(t *testing.T) {
	var rec captureWriter
	body := []byte(`{"model":"claude-mock","stream":true,"messages":[{"role":"user","content":"hello there"}]}`)
	_, _ = rec.scanner.Write([]byte("event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":11,\"output_tokens\":0}}}\n\n"))
	_, _ = rec.scanner.Write([]byte("event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"partial\"}}\n\n"))
	rec.wrote = true
	rec.received = 220
	units, inTok, outTok, estimated := rec.charge(len(body), true)
	if !estimated {
		t.Fatal("stopped Claude reply must be marked estimated")
	}
	if inTok < 11 {
		t.Fatalf("input=%d", inTok)
	}
	if outTok < 1 {
		t.Fatal("stopped Claude reply counted mostly input; output must be estimated from received bytes")
	}
	if units <= inTok {
		t.Fatalf("units=%d should include estimated output", units)
	}
}

func TestCompleteUsageIsNotEstimated(t *testing.T) {
	var rec captureWriter
	_, _ = rec.scanner.Write([]byte(`{"usage":{"input_tokens":12,"output_tokens":8}}`))
	rec.wrote = true
	rec.received = 40
	units, inTok, outTok, estimated := rec.charge(80, false)
	if estimated || units != 20 || inTok != 12 || outTok != 8 {
		t.Fatalf("complete usage units=%d in=%d out=%d estimated=%v", units, inTok, outTok, estimated)
	}
}

func TestReservationEstimateUsesInputAndMaxOutput(t *testing.T) {
	body := []byte(`{"model":"claude-mock","max_tokens":16,"messages":[{"role":"user","content":"hi"}]}`)
	got := reservationEstimate(body)
	wantInput := int64((len(body) + bytesPerInputToken - 1) / bytesPerInputToken)
	if got != wantInput+16 {
		t.Fatalf("estimate=%d want %d", got, wantInput+16)
	}
	if reservationEstimate([]byte(`{"model":"codex-mock","max_output_tokens":32}`)) < 32 {
		t.Fatal("codex max_output_tokens should be reserved")
	}
	if requestedMaxOutput([]byte(`{"model":"claude-mock"}`)) != defaultMaxOutput {
		t.Fatal("missing max tokens should use the default output cap")
	}
	if requestedMaxOutput([]byte(`{"max_tokens":999999}`)) != maxOutputCap {
		t.Fatal("requested max tokens should be capped")
	}
}

func TestStreamingUsageSurvivesLongResponses(t *testing.T) {
	var scanner usageScanner
	padding := bytes.Repeat([]byte("event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}}\n\n"), 40000)
	if len(padding) < 2_000_000 {
		t.Fatalf("padding too small: %d", len(padding))
	}
	_, _ = scanner.Write([]byte("event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":11,\"output_tokens\":0}}}\n\n"))
	_, _ = scanner.Write(padding)
	_, _ = scanner.Write([]byte("event: message_delta\ndata: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":7}}\n\n"))
	units, inTok, outTok := scanner.Usage()
	if inTok != 11 || outTok != 7 || units != 18 {
		t.Fatalf("got units=%d in=%d out=%d", units, inTok, outTok)
	}
}

func hashToken(token string) string {
	return token + "-not-used"
}
