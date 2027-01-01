const SECRET = /(?:dsh_|dsp_|sk-ant-|sk-or-|sk-|xai-)[A-Za-z0-9_-]+/g;
const BEARER = /Bearer\s+\S+/gi;
const TICKET_JSON = /("(?:ticket|token|secret|authorization)"\s*:\s*")[^"]+"/gi;

export function redactLauncherSecrets(text: string): string {
  return text
    .replace(SECRET, (match) => (match.startsWith("dsh_") ? "dsh_[redacted]" : "dsp_[redacted]"))
    .replace(BEARER, "Bearer [redacted]")
    .replace(TICKET_JSON, '$1[redacted]"');
}

export function containsLauncherSecret(text: string): boolean {
  return /(?:dsh_|dsp_)[A-Za-z0-9_-]{8,}/.test(text);
}
