---
name: security-audit
description: Audit a change or module for injection, authz gaps, secret leakage, path traversal, and unsafe defaults. Use when the user asks for a security review, threat model, or audit.
category: security
tags:
  - security
  - audit
---

# Security audit

Assume uploaded content, query parameters, and tokens are hostile. Permissions are enforced on the server.

## Steps

1. Scope the audit: which entrypoints accept user input (HTTP routes, MCP tools, file uploads, webhooks).
2. For each entrypoint, check authentication, authorisation, and that errors do not leak secrets or another user's data.
3. Check injection (SQL, command, header, template), path traversal and zip-slip, SSRF on user-supplied URLs, and oversized payloads.
4. Check secret handling: no raw tokens in the database or logs, no credentials in client bundles, redaction in audit rows.
5. Report findings as: severity, location, exploit sketch (no working exploit code), and fix. Skip theoretical issues with no reachable path.

## Done when

- Every reachable finding has a severity and a fix.
- Issues with no path from untrusted input are listed as residual risk, not blockers.
