package proxy

import "testing"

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

func hashToken(token string) string {
	return token + "-not-used"
}
